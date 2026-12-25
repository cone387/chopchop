import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TaskListResult, TaskRecord } from '@chopchop/shared'
import { installBrowserGlobals } from './testEnv'
import { ChopChopClient, OfflineError, isOfflineError, type FailedMutation } from './client'
import { buildLocalTaskFromCreate, readOfflineQueue, readSnapshot, updateSnapshot } from './offlineCache'

const SERVER = 'https://srv.test'
const USER = { id: 'u1', name: 'User' }

type Handler = (init: RequestInit & { url: string }) => Response | Promise<Response> | 'offline'

function json(body: unknown, status = 200): Response {
  return new Response(body === undefined ? '' : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function task(id: string, patch: Partial<TaskRecord> = {}): TaskRecord {
  return { ...buildLocalTaskFromCreate(id, { title: `task ${id}` }, 1000), ...patch }
}

/** Fake server: routes are matched as "METHOD /path". Unmatched routes throw so tests fail loudly. */
function installFetch(routes: Record<string, Handler>) {
  const calls: string[] = []
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace(SERVER, '')
    const key = `${(init.method ?? 'GET').toUpperCase()} ${path.split('?')[0]}`
    calls.push(key)
    const handler = routes[key]
    if (!handler) throw new Error(`Unexpected request ${key}`)
    const res = await handler({ ...init, url })
    if (res === 'offline') throw new TypeError('Failed to fetch')
    return res
  })
  vi.stubGlobal('fetch', fetchMock)
  return { calls, fetchMock }
}

async function signedInClient(): Promise<ChopChopClient> {
  const client = new ChopChopClient()
  client.configure({ serverUrl: SERVER, token: 'cc_token' })
  installFetch({ 'GET /auth/me': () => json({ authenticated: true, user: USER, oidcConfigured: true, devAuthBypass: false }) })
  await client.getMe()
  return client
}

const scope = `${SERVER}#${USER.id}`

beforeEach(() => {
  installBrowserGlobals()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('request handling', () => {
  it('maps fetch failures to OfflineError and flips network state', async () => {
    const client = await signedInClient()
    installFetch({ 'GET /api/reminders': () => 'offline' })
    await expect(client.listPersistentReminders()).rejects.toBeInstanceOf(OfflineError)
    expect(client.getNetworkState().offline).toBe(true)
  })

  it('times out hanging requests instead of spinning forever', async () => {
    vi.useFakeTimers()
    const client = await signedInClient()
    installFetch({
      'GET /api/reminders': init => new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
      })
    })
    const pending = client.listPersistentReminders()
    const assertion = expect(pending).rejects.toThrow(/超时/)
    await vi.advanceTimersByTimeAsync(15_001)
    await assertion
  })

  it('broadcasts session expiry once on 401 but not for auth endpoints', async () => {
    const client = await signedInClient()
    const onUnauthorized = vi.fn()
    client.onUnauthorized(onUnauthorized)
    installFetch({
      'GET /api/reminders': () => json({ error: '未登录或登录已过期。' }, 401),
      'POST /auth/exchange': () => json({ error: 'bad code' }, 401)
    })
    await expect(client.listPersistentReminders()).rejects.toThrow('未登录或登录已过期。')
    await expect(client.listPersistentReminders()).rejects.toThrow()
    await expect(client.exchangeCode('x')).rejects.toThrow('bad code')
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
  })

  it('falls back to the cached account when the server is down (5xx) at boot', async () => {
    await signedInClient()
    const client = new ChopChopClient()
    client.configure({ serverUrl: SERVER, token: 'cc_token' })
    installFetch({ 'GET /auth/me': () => json({ error: 'Bad gateway' }, 502) })
    const me = await client.getMe()
    expect(me.user?.id).toBe('u1')
  })

  it('keeps offline data separate per account', async () => {
    const client = await signedInClient()
    updateSnapshot(scope, { list: { open: [task('mine')], done: [] } as unknown as TaskListResult })
    installFetch({ 'POST /auth/exchange': () => json({ token: 'cc_other', user: { id: 'u2' } }) })
    await client.exchangeCode('code')
    expect(readSnapshot(`${SERVER}#u2`)?.list).toBeUndefined()
    expect(readSnapshot(scope)?.list?.open[0].id).toBe('mine')
  })
})

describe('offline mutations', () => {
  it('creates tasks offline with a temp id and queues them', async () => {
    const client = await signedInClient()
    const api = client.createTasksAPI()
    installFetch({ 'POST /api/tasks': () => 'offline' })
    const created = await api.create({ title: 'Offline task' })
    expect(created.id.startsWith('offline:')).toBe(true)
    expect(readOfflineQueue(scope)).toHaveLength(1)
    expect(client.getNetworkState().pendingCount).toBe(1)
  })

  it('refuses to edit an uncached task offline instead of returning a blank task', async () => {
    const client = await signedInClient()
    const api = client.createTasksAPI()
    installFetch({ 'PATCH /api/tasks/unknown': () => 'offline' })
    await expect(api.update('unknown', { title: 'x' })).rejects.toSatisfy(isOfflineError)
    expect(readOfflineQueue(scope)).toHaveLength(0)
  })

  it('edits and deletes cached tasks offline', async () => {
    const client = await signedInClient()
    const api = client.createTasksAPI()
    updateSnapshot(scope, { list: { open: [task('t1'), task('t2')], done: [] } as unknown as TaskListResult })
    installFetch({
      'PATCH /api/tasks/t1': () => 'offline',
      'DELETE /api/tasks/t2': () => 'offline',
      'POST /api/tasks/list': () => 'offline'
    })
    const updated = await api.update('t1', { title: 'Edited' })
    expect(updated.title).toBe('Edited')
    await api.remove('t2')
    const listed = await api.list()
    expect(listed.open.map(t => t.id)).toEqual(['t1'])
    expect(listed.open[0].title).toBe('Edited')
  })
})

describe('flushOfflineQueue', () => {
  async function queueOffline(client: ChopChopClient, run: (api: ReturnType<ChopChopClient['createTasksAPI']>) => Promise<unknown>) {
    const api = client.createTasksAPI()
    installFetch({
      'POST /api/tasks': () => 'offline',
      'PATCH /api/tasks/t1': () => 'offline',
      'POST /api/tasks/t1/complete': () => 'offline',
      'DELETE /api/tasks/t1': () => 'offline'
    })
    await run(api)
    return api
  }

  it('keeps everything queued on server errors (5xx) – nothing is dropped', async () => {
    const client = await signedInClient()
    updateSnapshot(scope, { list: { open: [task('t1')], done: [] } as unknown as TaskListResult })
    await queueOffline(client, api => api.update('t1', { title: 'A' }))
    installFetch({ 'GET /api/tasks/t1': () => json({ error: 'boom' }, 500) })
    await client.flushOfflineQueue()
    expect(readOfflineQueue(scope)).toHaveLength(1)
    expect(client.getFailedMutations()).toHaveLength(0)
  })

  it('moves permanently rejected edits to a visible failed list', async () => {
    const client = await signedInClient()
    updateSnapshot(scope, { list: { open: [task('t1')], done: [] } as unknown as TaskListResult })
    await queueOffline(client, api => api.update('t1', { title: 'A' }))
    const failedEvents: FailedMutation[][] = []
    client.onSyncFailed(f => failedEvents.push(f))
    installFetch({ 'GET /api/tasks/t1': () => json(null) }) // deleted on another device
    await client.flushOfflineQueue()
    expect(readOfflineQueue(scope)).toHaveLength(0)
    const failed = client.getFailedMutations()
    expect(failed).toHaveLength(1)
    expect(failed[0].reason).toMatch(/删除/)
    expect(failed[0].title).toBe('A')
    expect(failedEvents).toHaveLength(1)
    expect(client.getNetworkState().failedCount).toBe(1)
  })

  it('syncs creates first and rewrites dependent mutations to the real id', async () => {
    const client = await signedInClient()
    const api = client.createTasksAPI()
    installFetch({ 'POST /api/tasks': () => 'offline' })
    const created = await api.create({ title: 'New' })
    await api.complete(created.id)
    expect(readOfflineQueue(scope)).toHaveLength(2)

    const { calls } = installFetch({
      'POST /api/tasks': () => json(task('real-1')),
      'GET /api/tasks/real-1': () => json(task('real-1')),
      'POST /api/tasks/real-1/complete': () => json(task('real-1', { status: 'done' }))
    })
    const synced = await client.flushOfflineQueue()
    expect(synced).toBe(true)
    expect(calls).toEqual(['POST /api/tasks', 'GET /api/tasks/real-1', 'POST /api/tasks/real-1/complete'])
    expect(readOfflineQueue(scope)).toHaveLength(0)
  })

  it('is idempotent for completes that already happened elsewhere', async () => {
    const client = await signedInClient()
    updateSnapshot(scope, { list: { open: [task('t1')], done: [] } as unknown as TaskListResult })
    await queueOffline(client, api => api.complete('t1'))
    const { calls } = installFetch({ 'GET /api/tasks/t1': () => json(task('t1', { status: 'done' })) })
    await client.flushOfflineQueue()
    expect(calls).toEqual(['GET /api/tasks/t1'])
    expect(readOfflineQueue(scope)).toHaveLength(0)
  })

  it('stops on 401, keeps the queue and reports session expiry', async () => {
    const client = await signedInClient()
    updateSnapshot(scope, { list: { open: [task('t1')], done: [] } as unknown as TaskListResult })
    await queueOffline(client, api => api.update('t1', { title: 'A' }))
    const onUnauthorized = vi.fn()
    client.onUnauthorized(onUnauthorized)
    installFetch({ 'GET /api/tasks/t1': () => json({ error: 'expired' }, 401) })
    await client.flushOfflineQueue()
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
    expect(readOfflineQueue(scope)).toHaveLength(1)
  })

  it('keeps edits made while a sync is running', async () => {
    const client = await signedInClient()
    updateSnapshot(scope, { list: { open: [task('t1'), task('t2')], done: [] } as unknown as TaskListResult })
    const api = await queueOffline(client, a => a.update('t1', { title: 'A' }))
    let releaseGet!: () => void
    installFetch({
      'GET /api/tasks/t1': () => new Promise<Response>(resolve => { releaseGet = () => resolve(json(task('t1'))) }),
      'PATCH /api/tasks/t1': () => json(task('t1', { title: 'A' })),
      'PATCH /api/tasks/t2': () => 'offline',
      'GET /api/tasks/t2': () => 'offline'
    })
    const flushing = client.flushOfflineQueue()
    await vi.waitFor(() => expect(releaseGet).toBeTypeOf('function'))
    // User edits another task offline while the first item is in flight
    await api.update('t2', { title: 'B' })
    releaseGet()
    await flushing
    const remaining = readOfflineQueue(scope)
    expect(remaining).toHaveLength(1)
    expect(remaining[0]).toMatchObject({ kind: 'update', taskId: 't2' })
  })

  it('drops dependents of a rejected create into the failed list too', async () => {
    const client = await signedInClient()
    const api = client.createTasksAPI()
    installFetch({ 'POST /api/tasks': () => 'offline' })
    const created = await api.create({ title: 'Bad' })
    await api.update(created.id, { title: 'Bad 2' })
    installFetch({ 'POST /api/tasks': () => json({ error: '标题不能为空' }, 400) })
    await client.flushOfflineQueue()
    expect(readOfflineQueue(scope)).toHaveLength(0)
    expect(client.getFailedMutations().map(f => f.mutation.kind)).toEqual(['create', 'update'])
  })
})

describe('backup restore', () => {
  it('saves a safety backup before replacing data', async () => {
    const client = await signedInClient()
    const api = client.createTasksAPI()
    const order: string[] = []
    const saveSafetyBackup = vi.fn(async (content: string) => {
      order.push('safety')
      expect(JSON.parse(content).format).toBe('chouyu-tasks')
      return 'C:/backups/safety.json'
    })
    ;(window as unknown as Record<string, unknown>).chopchopDesktop = {
      openBackupFile: async () => JSON.stringify({ format: 'chouyu-tasks', tables: { tasks: [] } }),
      saveSafetyBackup
    }
    installFetch({
      'POST /api/backup/export': () => { order.push('export'); return json({ format: 'chouyu-tasks', tables: {} }) },
      'POST /api/backup/restore': () => { order.push('restore'); return json({ settings: { preferences: '{}', layoutOrder: '{}', selection: 'today' } }) }
    })
    const preview = await api.selectBackup()
    const result = await api.restoreBackup(preview!.token, { preferences: '{}', layoutOrder: '{}', selection: 'today' })
    expect(order).toEqual(['export', 'safety', 'restore'])
    expect(result.safetyBackupPath).toBe('C:/backups/safety.json')
    delete (window as unknown as Record<string, unknown>).chopchopDesktop
  })

  it('aborts the restore if the safety backup cannot be written', async () => {
    const client = await signedInClient()
    const api = client.createTasksAPI()
    ;(window as unknown as Record<string, unknown>).chopchopDesktop = {
      openBackupFile: async () => JSON.stringify({ format: 'chouyu-tasks', tables: { tasks: [] } }),
      saveSafetyBackup: async () => { throw new Error('disk full') }
    }
    const { calls } = installFetch({ 'POST /api/backup/export': () => json({ format: 'chouyu-tasks' }) })
    const preview = await api.selectBackup()
    await expect(api.restoreBackup(preview!.token, { preferences: '{}', layoutOrder: '{}', selection: 'today' })).rejects.toThrow(/已取消恢复.*disk full/)
    expect(calls).not.toContain('POST /api/backup/restore')
    delete (window as unknown as Record<string, unknown>).chopchopDesktop
  })
})

describe('guest mode, offline reminder fallback, and account deletion', () => {
  it('supports guest mode CRUD and non-destructive migration to cloud', async () => {
    const client = new ChopChopClient()
    client.configure({ serverUrl: SERVER, token: null })
    const guestUser = client.enterGuestMode()
    expect(guestUser.id).toBe('local-guest')
    expect(client.isGuestMode()).toBe(true)

    const api = client.createTasksAPI()
    const proj = await api.createProject('本地项目')
    await api.create({ title: '本地试用任务', projectId: proj.id })
    expect(client.hasGuestDataToMigrate()).toBe(true)

    client.exitGuestMode(false)
    const { calls } = installFetch({
      'POST /api/projects': () => json({ id: 'cloud-p1', name: '本地项目', createdAt: 1 }),
      'GET /api/projects': () => json([{ id: 'cloud-default', name: '默认清单', isDefault: true, createdAt: 1 }]),
      'POST /api/tasks': () => json(task('cloud-t1', { title: '本地试用任务' }))
    })
    const migrated = await client.migrateGuestDataToCloud()
    expect(migrated).toEqual({ importedTasks: 1, importedProjects: 1 })
    expect(calls).toEqual(['POST /api/projects', 'GET /api/projects', 'POST /api/tasks'])
    expect(client.hasGuestDataToMigrate()).toBe(false)
  })

  it('triggers local offline reminder notifications when offline', async () => {
    const client = await signedInClient()
    const notified: unknown[] = []
    ;(window as unknown as Record<string, unknown>).chopchopDesktop = {
      setActiveReminderCount: vi.fn(),
      notifyReminder: (payload: unknown) => notified.push(payload)
    }
    const due = 1_700_000_000_000
    updateSnapshot(scope, {
      list: {
        open: [task('t-rem', { title: '离线交房租', dueAt: due, reminders: [{ at: due, firedAt: null }] })],
        done: []
      } as unknown as TaskListResult
    })
    // Flip client offline via failed request
    installFetch({ 'GET /api/reminders': () => 'offline' })
    await expect(client.listPersistentReminders()).rejects.toBeInstanceOf(OfflineError)
    client.connectWs()
    client.tickLocalReminderFallback(due + 1000)
    expect(notified).toHaveLength(1)
    expect(notified[0]).toMatchObject({ body: '离线交房租', taskId: 't-rem' })

    // Once offline reminders exist, listPersistentReminders returns them instead of throwing
    const active = await client.listPersistentReminders()
    expect(active.reminders).toHaveLength(1)

    // Completing the task offline immediately resolves the local reminder and clears tray badge count
    const observedReminders: Array<{ count: number; activeCount: number }> = []
    client.onPersistentReminders((list, activeCount) => observedReminders.push({ count: list.length, activeCount }))
    installFetch({
      'POST /api/tasks/t-rem/complete': () => 'offline',
      'GET /api/reminders': () => 'offline'
    })
    const api = client.createTasksAPI()
    await api.complete('t-rem')
    expect(observedReminders).toEqual([{ count: 0, activeCount: 0 }])
    expect((window as unknown as { chopchopDesktop: { setActiveReminderCount: ReturnType<typeof vi.fn> } }).chopchopDesktop.setActiveReminderCount).toHaveBeenLastCalledWith(0)

    client.disconnectWs()
    delete (window as unknown as Record<string, unknown>).chopchopDesktop
  })

  it('calls DELETE /api/account with confirm and clears local cache', async () => {
    const client = await signedInClient()
    updateSnapshot(scope, { list: { open: [task('t1')], done: [] } as unknown as TaskListResult })
    const { calls } = installFetch({
      'DELETE /api/account': init => {
        expect(JSON.parse(String(init.body))).toEqual({ confirm: 'DELETE' })
        return json({ ok: true })
      }
    })
    await client.deleteAccount()
    expect(calls).toEqual(['DELETE /api/account'])
    expect(client.hasToken()).toBe(false)
    expect(readSnapshot(scope)).toBeNull()
  })

  it('uses desktop client payload and credentials=omit for headless auth in Electron', async () => {
    ;(window as unknown as Record<string, unknown>).chopchopDesktop = {
      setActiveReminderCount: vi.fn()
    }
    try {
      const client = new ChopChopClient()
      client.configure({ serverUrl: SERVER, token: null })
      const seenCredentials: Array<RequestCredentials | undefined> = []
      const seenBodies: Array<Record<string, unknown>> = []
      installFetch({
        'POST /auth/password-login': init => {
          seenCredentials.push(init.credentials)
          seenBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>)
          return json({ token: 'cc_desktop_tok', user: USER })
        },
        'POST /auth/otp-login/send': init => {
          seenCredentials.push(init.credentials)
          seenBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>)
          return json({ ok: true, otpToken: 'otp-1', cooldownSeconds: 60 })
        },
        'POST /auth/otp-login/verify': init => {
          seenCredentials.push(init.credentials)
          seenBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>)
          return json({ token: 'cc_otp_tok', user: USER })
        }
      })

      const pwRes = await client.loginWithPassword('u@example.com', 'secret123')
      expect('token' in pwRes && pwRes.token).toBe('cc_desktop_tok')
      expect(client.hasToken()).toBe(true)

      const otpSend = await client.sendLoginOtp('u@example.com')
      expect(otpSend.otpToken).toBe('otp-1')
      const otpVerify = await client.verifyLoginOtp('otp-1', '123456')
      expect(otpVerify.token).toBe('cc_otp_tok')

      expect(seenCredentials).toEqual(['omit', 'omit', 'omit'])
      expect(seenBodies[0]).toMatchObject({ email: 'u@example.com', client: 'desktop', deviceName: 'ChopChop Desktop' })
      expect(seenBodies[2]).toMatchObject({ otpToken: 'otp-1', code: '123456', client: 'desktop', deviceName: 'ChopChop Desktop' })
    } finally {
      delete (window as unknown as Record<string, unknown>).chopchopDesktop
    }
  })
})
