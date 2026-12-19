import type {
  AuthUser,
  DashboardRange,
  PersistentReminder,
  PersistentReminderActionInput,
  ServerWsEvent,
  TaskBackupPreview,
  TaskCreateInput,
  TaskGroup,
  TaskListOptions,
  TaskListResult,
  TaskProject,
  TaskRecord,
  TaskSelectField,
  TaskSelectFieldInput,
  TaskSelectFieldUpdateInput,
  TasksAPI,
  TasksReminderEvent,
  TaskUISettings,
  TaskUpdateInput,
  TaskView,
  TaskViewInput,
  UserCloudSettings
} from '@chopchop/shared'
import {
  applyQueueToListResult,
  buildLocalTaskFromCreate,
  clearSnapshot,
  enqueueOfflineMutation,
  isNetworkError,
  readOfflineQueue,
  readSnapshot,
  updateSnapshot,
  writeOfflineQueue,
  type NetworkState,
  type OfflineMutation
} from './offlineCache'

export type { NetworkState }

export interface ChopChopClientState {
  serverUrl: string
  token: string | null
}

type ChangedListener = () => void
type ReminderEventListener = (payload: TasksReminderEvent) => void
type OpenPanelListener = (taskId?: string) => void
type PersistentReminderListener = (reminders: PersistentReminder[], activeCount: number) => void
type WsStatusListener = (connected: boolean) => void
type NetworkStateListener = (state: NetworkState) => void

export class ChopChopClient {
  private serverUrl = 'https://chop.cone387.top'
  private token: string | null = null
  private ws: WebSocket | null = null
  private hasConnectedOnce = false
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private disposed = false
  private flushing = false
  private networkState: NetworkState = {
    offline: typeof navigator !== 'undefined' ? navigator.onLine === false : false,
    pendingCount: 0,
    syncing: false,
    lastSyncedAt: null
  }

  private readonly changedListeners = new Set<ChangedListener>()
  private readonly reminderListeners = new Set<ReminderEventListener>()
  private readonly openPanelListeners = new Set<OpenPanelListener>()
  private readonly persistentReminderListeners = new Set<PersistentReminderListener>()
  private readonly alertListeners = new Set<(reminder: PersistentReminder) => void>()
  private readonly wsStatusListeners = new Set<WsStatusListener>()
  private readonly reconnectListeners = new Set<() => void>()
  private readonly networkListeners = new Set<NetworkStateListener>()
  private readonly pendingBackups = new Map<string, string>()

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('offline', () => {
        this.setNetworkState({ offline: true })
      })
      window.addEventListener('online', () => {
        this.setNetworkState({ offline: false })
        void this.flushOfflineQueue().then(() => {
          for (const fn of this.changedListeners) fn()
          for (const fn of this.reconnectListeners) fn()
        })
      })
    }
  }

  private setNetworkState(patch: Partial<NetworkState>) {
    this.networkState = { ...this.networkState, ...patch }
    for (const fn of this.networkListeners) fn(this.networkState)
  }

  getNetworkState(): NetworkState {
    return this.networkState
  }

  onNetworkState(listener: NetworkStateListener): () => void {
    this.networkListeners.add(listener)
    listener(this.networkState)
    return () => this.networkListeners.delete(listener)
  }

  configure(state: ChopChopClientState) {
    this.serverUrl = state.serverUrl.replace(/\/+$/, '')
    this.token = state.token
    const snap = readSnapshot(this.serverUrl)
    const queue = readOfflineQueue(this.serverUrl)
    this.setNetworkState({
      pendingCount: queue.length,
      lastSyncedAt: snap?.updatedAt ?? null
    })
  }

  getServerUrl(): string {
    return this.serverUrl
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers: Record<string, string> = {
      ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {})
    }
    let res: Response
    try {
      res = await fetch(`${this.serverUrl}${path}`, {
        ...init,
        credentials: 'include',
        headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) }
      })
    } catch (err) {
      if (isNetworkError(err)) {
        this.setNetworkState({ offline: true })
        throw new Error('当前处于离线状态，无法连接到服务器。')
      }
      throw err
    }
    if (this.networkState.offline) {
      this.setNetworkState({ offline: false })
    }
    if (!res.ok) {
      let msg = `请求失败 (${res.status})`
      try {
        const data = (await res.json()) as { error?: string }
        if (data?.error) msg = data.error
      } catch { /* ignore */ }
      throw new Error(msg)
    }
    if (res.status === 204) return undefined as T
    return res.json() as Promise<T>
  }

  async flushOfflineQueue(): Promise<boolean> {
    if (this.flushing) return false
    const queue = readOfflineQueue(this.serverUrl)
    if (!queue.length) {
      this.setNetworkState({ pendingCount: 0, syncing: false })
      return false
    }
    this.flushing = true
    this.setNetworkState({ syncing: true })
    const remaining: OfflineMutation[] = []
    const idMap = new Map<string, string>()
    let syncedAny = false
    try {
      for (let i = 0; i < queue.length; i++) {
        const item = queue[i]
        try {
          if (item.kind === 'create') {
            const created = await this.request<TaskRecord>('/api/tasks', {
              method: 'POST',
              body: JSON.stringify(item.input)
            })
            idMap.set(item.tempId, created.id)
          } else {
            const realId = idMap.get(item.taskId) ?? item.taskId
            if (realId.startsWith('offline:')) {
              remaining.push(item)
              continue
            }
            if (item.kind === 'update') {
              await this.request(`/api/tasks/${encodeURIComponent(realId)}`, {
                method: 'PATCH',
                body: JSON.stringify(item.patch)
              })
            } else if (item.kind === 'complete') {
              await this.request(`/api/tasks/${encodeURIComponent(realId)}/complete`, { method: 'POST' })
            } else if (item.kind === 'reopen') {
              await this.request(`/api/tasks/${encodeURIComponent(realId)}/reopen`, { method: 'POST' })
            } else if (item.kind === 'checklist') {
              await this.request(`/api/tasks/${encodeURIComponent(realId)}/checklist/${encodeURIComponent(item.itemId)}`, {
                method: 'POST',
                body: JSON.stringify({ done: item.done })
              })
            }
          }
          syncedAny = true
        } catch (err) {
          if (isNetworkError(err) || (err instanceof Error && err.message.includes('离线'))) {
            remaining.push(...queue.slice(i))
            break
          }
          // Drop non-network 4xx errors so one stale item doesn't block the queue forever
        }
      }
      writeOfflineQueue(this.serverUrl, remaining)
      this.setNetworkState({
        pendingCount: remaining.length,
        syncing: false,
        ...(syncedAny ? { lastSyncedAt: Date.now() } : {})
      })
      return syncedAny
    } finally {
      this.flushing = false
      this.setNetworkState({ syncing: false })
    }
  }

  // ---- Auth ----

  async getMe(): Promise<{ authenticated: boolean; user: AuthUser | null; oidcConfigured: boolean; devAuthBypass: boolean }> {
    try {
      const res = await this.request<{ authenticated: boolean; user: AuthUser | null; oidcConfigured: boolean; devAuthBypass: boolean }>('/auth/me')
      if (res.authenticated && res.user) {
        updateSnapshot(this.serverUrl, { user: res.user })
      }
      return res
    } catch (err) {
      if (isNetworkError(err) || (err instanceof Error && err.message.includes('离线'))) {
        const snap = readSnapshot(this.serverUrl)
        const canOfflineResume = Boolean(snap?.user) && (!window.chopchopDesktop || Boolean(this.token))
        if (canOfflineResume && snap?.user) {
          this.setNetworkState({ offline: true })
          return { authenticated: true, user: snap.user, oidcConfigured: true, devAuthBypass: false }
        }
      }
      throw err
    }
  }

  async exchangeCode(code: string, deviceName = 'ChopChop Desktop'): Promise<{ token: string; user: AuthUser }> {
    return this.request('/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({ code, deviceName })
    })
  }

  async logout(): Promise<void> {
    try {
      await this.request('/auth/logout', { method: 'POST' })
    } catch {
      // ignore network error during logout
    } finally {
      clearSnapshot(this.serverUrl)
      this.disconnectWs()
      this.token = null
      this.setNetworkState({ pendingCount: 0, syncing: false, lastSyncedAt: null })
    }
  }

  // ---- Persistent Reminders ----

  async listPersistentReminders(): Promise<{ reminders: PersistentReminder[]; activeCount: number }> {
    return this.request('/api/reminders')
  }

  async listReminderHistory(limit = 60): Promise<{ reminders: PersistentReminder[] }> {
    return this.request(`/api/reminders/history?limit=${encodeURIComponent(String(limit))}`)
  }

  async actOnReminder(id: string, input: PersistentReminderActionInput): Promise<PersistentReminder> {
    return this.request(`/api/reminders/${encodeURIComponent(id)}/act`, {
      method: 'POST',
      body: JSON.stringify(input)
    })
  }

  async ackAllReminders(): Promise<{ count: number }> {
    return this.request('/api/reminders/ack-all', { method: 'POST' })
  }

  async getCloudSettings(): Promise<UserCloudSettings> {
    return this.request('/api/settings')
  }

  async updateCloudSettings(patch: Partial<UserCloudSettings>): Promise<UserCloudSettings> {
    return this.request('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch)
    })
  }

  onPersistentReminders(listener: PersistentReminderListener): () => void {
    this.persistentReminderListeners.add(listener)
    return () => this.persistentReminderListeners.delete(listener)
  }

  onReminderAlert(listener: (reminder: PersistentReminder) => void): () => void {
    this.alertListeners.add(listener)
    return () => this.alertListeners.delete(listener)
  }

  onReconnected(listener: () => void): () => void {
    this.reconnectListeners.add(listener)
    return () => this.reconnectListeners.delete(listener)
  }

  onWsStatus(listener: WsStatusListener): () => void {
    this.wsStatusListeners.add(listener)
    return () => this.wsStatusListeners.delete(listener)
  }

  emitOpenPanel(taskId?: string) {
    for (const fn of this.openPanelListeners) fn(taskId)
  }

  // ---- WebSocket ----

  connectWs() {
    this.disposed = false
    this.openWs()
  }

  disconnectWs() {
    this.disposed = true
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.ws) {
      this.ws.close()
      this.ws = null
    }
    for (const fn of this.wsStatusListeners) fn(false)
  }

  private openWs() {
    if (this.disposed) return
    if (this.ws) {
      this.ws.close()
      this.ws = null
    }
    const wsBase = this.serverUrl.replace(/^http/, 'ws')
    const url = this.token
      ? `${wsBase}/ws?token=${encodeURIComponent(this.token)}`
      : `${wsBase}/ws`

    const ws = new WebSocket(url)
    this.ws = ws

    ws.onopen = () => {
      const isReconnect = this.hasConnectedOnce
      this.hasConnectedOnce = true
      for (const fn of this.wsStatusListeners) fn(true)
      if (isReconnect) {
        this.setNetworkState({ offline: false })
        void this.flushOfflineQueue().finally(() => {
          for (const fn of this.changedListeners) fn()
          for (const fn of this.reconnectListeners) fn()
        })
      } else {
        this.setNetworkState({ offline: false })
        void this.flushOfflineQueue().then(synced => {
          if (synced) {
            for (const fn of this.changedListeners) fn()
          }
        })
      }
    }

    ws.onmessage = event => {
      try {
        const msg = JSON.parse(String(event.data)) as ServerWsEvent
        if (msg.type === 'tasks:changed') {
          for (const fn of this.changedListeners) fn()
        } else if (msg.type === 'reminders:changed') {
          window.chopchopDesktop?.setActiveReminderCount(msg.activeCount)
          for (const fn of this.persistentReminderListeners) fn(msg.reminders, msg.activeCount)
        } else if (msg.type === 'reminders:alert') {
          window.chopchopDesktop?.setActiveReminderCount(msg.activeCount)
          const body = msg.reminder.subtitle
            ? `${msg.reminder.title} · ${msg.reminder.subtitle}`
            : msg.reminder.title
          window.chopchopDesktop?.notifyReminder({
            title: msg.reminder.notifyCount > 1
              ? `ChopChop 持续提醒（第 ${msg.reminder.notifyCount} 次）`
              : 'ChopChop 任务提醒',
            body,
            taskId: msg.reminder.taskId
          })
          for (const fn of this.alertListeners) fn(msg.reminder)
          for (const fn of this.reminderListeners) {
            fn({
              task: {
                id: msg.reminder.taskId,
                title: msg.reminder.title,
                dueAt: msg.reminder.dueAt,
                priority: msg.reminder.priority
              }
            })
          }
        } else if (msg.type === 'connected') {
          window.chopchopDesktop?.setActiveReminderCount(msg.activeReminderCount)
        }
      } catch {
        // ignore malformed frames
      }
    }

    ws.onclose = () => {
      for (const fn of this.wsStatusListeners) fn(false)
      if (!this.disposed) {
        this.reconnectTimer = setTimeout(() => this.openWs(), 4000)
      }
    }

    ws.onerror = () => {
      ws.close()
    }
  }

  // ---- TasksAPI adapter for migrated ChouYu Tasks UI ----

  createTasksAPI(): TasksAPI {
    return {
      list: async (options?: TaskListOptions): Promise<TaskListResult> => {
        try {
          const res = await this.request<TaskListResult>('/api/tasks/list', { method: 'POST', body: JSON.stringify(options ?? {}) })
          const isUnfiltered = !options?.doneQuery && !options?.donePriorities?.length && !options?.doneProjectIds?.length
          if (isUnfiltered) {
            updateSnapshot(this.serverUrl, { list: res })
            this.setNetworkState({ lastSyncedAt: Date.now() })
          }
          const queue = readOfflineQueue(this.serverUrl)
          return queue.length ? applyQueueToListResult(res, queue) : res
        } catch (err) {
          if (isNetworkError(err) || (err instanceof Error && err.message.includes('离线'))) {
            const snap = readSnapshot(this.serverUrl)
            if (snap?.list) {
              return applyQueueToListResult(snap.list, readOfflineQueue(this.serverUrl))
            }
          }
          throw err
        }
      },
      todayCount: async () => (await this.request<{ count: number }>('/api/tasks/today-count')).count,
      statistics: (range: DashboardRange) => this.request(`/api/tasks/statistics?range=${range}`),
      get: async (id: string) => {
        try {
          return await this.request<TaskRecord | null>(`/api/tasks/${encodeURIComponent(id)}`)
        } catch (err) {
          if (isNetworkError(err) || (err instanceof Error && err.message.includes('离线'))) {
            const snap = readSnapshot(this.serverUrl)
            if (snap?.list) {
              const merged = applyQueueToListResult(snap.list, readOfflineQueue(this.serverUrl))
              return merged.open.find(t => t.id === id) ?? merged.done.find(t => t.id === id) ?? null
            }
          }
          throw err
        }
      },
      onChanged: (callback: () => void) => {
        this.changedListeners.add(callback)
        return () => this.changedListeners.delete(callback)
      },
      create: async (input: TaskCreateInput): Promise<TaskRecord> => {
        try {
          return await this.request<TaskRecord>('/api/tasks', { method: 'POST', body: JSON.stringify(input) })
        } catch (err) {
          if (isNetworkError(err) || (err instanceof Error && err.message.includes('离线'))) {
            const tempId = `offline:${crypto.randomUUID()}`
            const now = Date.now()
            const q = enqueueOfflineMutation(this.serverUrl, {
              id: crypto.randomUUID(),
              kind: 'create',
              tempId,
              input,
              createdAt: now
            })
            this.setNetworkState({ offline: true, pendingCount: q.length })
            return buildLocalTaskFromCreate(tempId, input, now)
          }
          throw err
        }
      },
      update: async (id: string, patch: TaskUpdateInput): Promise<TaskRecord> => {
        try {
          return await this.request<TaskRecord>(`/api/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) })
        } catch (err) {
          if (isNetworkError(err) || (err instanceof Error && err.message.includes('离线'))) {
            const now = Date.now()
            const q = enqueueOfflineMutation(this.serverUrl, {
              id: crypto.randomUUID(),
              kind: 'update',
              taskId: id,
              patch,
              createdAt: now
            })
            this.setNetworkState({ offline: true, pendingCount: q.length })
            const snap = readSnapshot(this.serverUrl)
            const merged = snap?.list ? applyQueueToListResult(snap.list, q) : null
            const updated = merged?.open.find(t => t.id === id) ?? merged?.done.find(t => t.id === id)
            if (updated) return updated
            return buildLocalTaskFromCreate(id, { title: patch.title ?? '' }, now)
          }
          throw err
        }
      },
      setChecklistItemDone: async (id: string, itemId: string, done: boolean): Promise<TaskRecord> => {
        try {
          return await this.request<TaskRecord>(`/api/tasks/${encodeURIComponent(id)}/checklist/${encodeURIComponent(itemId)}`, { method: 'POST', body: JSON.stringify({ done }) })
        } catch (err) {
          if (isNetworkError(err) || (err instanceof Error && err.message.includes('离线'))) {
            const now = Date.now()
            const q = enqueueOfflineMutation(this.serverUrl, {
              id: crypto.randomUUID(),
              kind: 'checklist',
              taskId: id,
              itemId,
              done,
              createdAt: now
            })
            this.setNetworkState({ offline: true, pendingCount: q.length })
            const snap = readSnapshot(this.serverUrl)
            const merged = snap?.list ? applyQueueToListResult(snap.list, q) : null
            const updated = merged?.open.find(t => t.id === id) ?? merged?.done.find(t => t.id === id)
            if (updated) return updated
            return buildLocalTaskFromCreate(id, { title: '' }, now)
          }
          throw err
        }
      },
      complete: async (id: string): Promise<TaskRecord> => {
        try {
          return await this.request<TaskRecord>(`/api/tasks/${encodeURIComponent(id)}/complete`, { method: 'POST' })
        } catch (err) {
          if (isNetworkError(err) || (err instanceof Error && err.message.includes('离线'))) {
            const now = Date.now()
            const q = enqueueOfflineMutation(this.serverUrl, {
              id: crypto.randomUUID(),
              kind: 'complete',
              taskId: id,
              createdAt: now
            })
            this.setNetworkState({ offline: true, pendingCount: q.length })
            const snap = readSnapshot(this.serverUrl)
            const merged = snap?.list ? applyQueueToListResult(snap.list, q) : null
            const updated = merged?.done.find(t => t.id === id)
            if (updated) return updated
            return { ...buildLocalTaskFromCreate(id, { title: '' }, now), status: 'done', completedAt: now }
          }
          throw err
        }
      },
      reopen: async (id: string): Promise<TaskRecord> => {
        try {
          return await this.request<TaskRecord>(`/api/tasks/${encodeURIComponent(id)}/reopen`, { method: 'POST' })
        } catch (err) {
          if (isNetworkError(err) || (err instanceof Error && err.message.includes('离线'))) {
            const now = Date.now()
            const q = enqueueOfflineMutation(this.serverUrl, {
              id: crypto.randomUUID(),
              kind: 'reopen',
              taskId: id,
              createdAt: now
            })
            this.setNetworkState({ offline: true, pendingCount: q.length })
            const snap = readSnapshot(this.serverUrl)
            const merged = snap?.list ? applyQueueToListResult(snap.list, q) : null
            const updated = merged?.open.find(t => t.id === id)
            if (updated) return updated
            return buildLocalTaskFromCreate(id, { title: '' }, now)
          }
          throw err
        }
      },
      remove: (id: string) => this.request(`/api/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
      completeOverdue: async (seriesId: string, ids: string[]) => {
        await this.request('/api/tasks/overdue/complete', { method: 'POST', body: JSON.stringify({ seriesId, ids }) })
      },
      deleteOverdue: async (seriesId: string, ids: string[]) => {
        await this.request('/api/tasks/overdue/delete', { method: 'POST', body: JSON.stringify({ seriesId, ids }) })
      },

      projects: async (): Promise<TaskProject[]> => {
        try {
          const res = await this.request<TaskProject[]>('/api/projects')
          updateSnapshot(this.serverUrl, { projects: res })
          return res
        } catch (err) {
          if (isNetworkError(err) || (err instanceof Error && err.message.includes('离线'))) {
            const snap = readSnapshot(this.serverUrl)
            if (snap?.projects) return snap.projects
          }
          throw err
        }
      },
      createProject: (name: string, groupId?: string | null) =>
        this.request('/api/projects', { method: 'POST', body: JSON.stringify({ name, groupId }) }),
      renameProject: (id: string, name: string) =>
        this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
      moveProject: (id: string, groupId: string | null) =>
        this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ groupId }) }),
      favoriteProject: (id: string, favorite: boolean) =>
        this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ isFavorite: favorite }) }),
      setProjectExcludeFromUnplanned: (id: string, exclude: boolean) =>
        this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ excludeFromUnplanned: exclude }) }),
      setProjectAppearance: (id: string, appearance: { icon?: string | null; color?: string | null }) =>
        this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(appearance) }),
      archiveProject: (id: string, archived: boolean) =>
        this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ archived }) }),
      deleteProject: (id: string) => this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' }),

      groups: async (): Promise<TaskGroup[]> => {
        try {
          const res = await this.request<TaskGroup[]>('/api/groups')
          updateSnapshot(this.serverUrl, { groups: res })
          return res
        } catch (err) {
          if (isNetworkError(err) || (err instanceof Error && err.message.includes('离线'))) {
            const snap = readSnapshot(this.serverUrl)
            if (snap?.groups) return snap.groups
          }
          throw err
        }
      },
      createGroup: (name: string) => this.request('/api/groups', { method: 'POST', body: JSON.stringify({ name }) }),
      renameGroup: (id: string, name: string) =>
        this.request(`/api/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
      setGroupAppearance: (id: string, appearance: { icon?: string | null; color?: string | null }) =>
        this.request(`/api/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(appearance) }),
      deleteGroup: (id: string) => this.request(`/api/groups/${encodeURIComponent(id)}`, { method: 'DELETE' }),

      views: async (): Promise<TaskView[]> => {
        try {
          const res = await this.request<TaskView[]>('/api/views')
          updateSnapshot(this.serverUrl, { views: res })
          return res
        } catch (err) {
          if (isNetworkError(err) || (err instanceof Error && err.message.includes('离线'))) {
            const snap = readSnapshot(this.serverUrl)
            if (snap?.views) return snap.views
          }
          throw err
        }
      },
      createView: (input: TaskViewInput) => this.request('/api/views', { method: 'POST', body: JSON.stringify(input) }),
      updateView: (id: string, patch: Partial<TaskViewInput>) =>
        this.request(`/api/views/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
      deleteView: (id: string) => this.request(`/api/views/${encodeURIComponent(id)}`, { method: 'DELETE' }),

      fields: async (): Promise<TaskSelectField[]> => {
        try {
          const res = await this.request<TaskSelectField[]>('/api/fields')
          updateSnapshot(this.serverUrl, { fields: res })
          return res
        } catch (err) {
          if (isNetworkError(err) || (err instanceof Error && err.message.includes('离线'))) {
            const snap = readSnapshot(this.serverUrl)
            if (snap?.fields) return snap.fields
          }
          throw err
        }
      },
      createField: (input: TaskSelectFieldInput) => this.request('/api/fields', { method: 'POST', body: JSON.stringify(input) }),
      updateField: (id: string, patch: TaskSelectFieldUpdateInput) =>
        this.request(`/api/fields/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
      deleteField: (id: string) => this.request(`/api/fields/${encodeURIComponent(id)}`, { method: 'DELETE' }),

      trash: () => this.request('/api/trash'),
      restoreTrash: (id: string) => this.request(`/api/trash/${encodeURIComponent(id)}/restore`, { method: 'POST' }),
      purgeTrash: (id: string) => this.request(`/api/trash/${encodeURIComponent(id)}`, { method: 'DELETE' }),

      exportBackup: async (settings: TaskUISettings) => {
        const backup = await this.request<Record<string, unknown>>('/api/backup/export', {
          method: 'POST',
          body: JSON.stringify(settings)
        })
        const json = JSON.stringify(backup, null, 2)
        if (window.chopchopDesktop) {
          const savedPath = await window.chopchopDesktop.saveBackupFile(json)
          return Boolean(savedPath)
        }
        const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `chopchop-backup-${new Date().toISOString().slice(0, 10)}.json`
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
        return true
      },

      selectBackup: async (): Promise<TaskBackupPreview | null> => {
        let raw: string | null = null
        if (window.chopchopDesktop) {
          raw = await window.chopchopDesktop.openBackupFile()
        } else {
          raw = await new Promise<string | null>(resolve => {
            const input = document.createElement('input')
            input.type = 'file'
            input.accept = '.json,application/json'
            input.onchange = () => {
              const file = input.files?.[0]
              if (!file) { resolve(null); return }
              const reader = new FileReader()
              reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
              reader.onerror = () => resolve(null)
              reader.readAsText(file, 'utf8')
            }
            input.click()
          })
        }
        if (!raw) return null
        const parsed = JSON.parse(raw) as {
          format?: string
          createdAt?: number
          tables?: { tasks?: unknown[]; task_projects?: unknown[]; task_trash?: unknown[] }
        }
        if (parsed.format !== 'chouyu-tasks' || !parsed.tables) {
          throw new Error('请选择有效的 ChouYu / ChopChop 任务备份 JSON 文件。')
        }
        const token = crypto.randomUUID()
        this.pendingBackups.set(token, raw)
        return {
          token,
          createdAt: parsed.createdAt ?? Date.now(),
          taskCount: parsed.tables.tasks?.length ?? 0,
          projectCount: parsed.tables.task_projects?.length ?? 0,
          trashCount: parsed.tables.task_trash?.length ?? 0
        }
      },

      restoreBackup: async (token: string, _settings: TaskUISettings) => {
        const raw = this.pendingBackups.get(token)
        if (!raw) throw new Error('备份预览已失效，请重新选择备份文件。')
        this.pendingBackups.delete(token)
        const res = await this.request<{ settings: TaskUISettings }>('/api/backup/restore', {
          method: 'POST',
          body: raw
        })
        return { settings: res.settings, safetyBackupPath: '' }
      },

      ready: () => { /* no-op in remote mode */ },
      onTasksReminder: (callback: (payload: TasksReminderEvent) => void) => {
        this.reminderListeners.add(callback)
        return () => this.reminderListeners.delete(callback)
      },
      onOpenTasksPanel: (callback: (taskId?: string) => void) => {
        this.openPanelListeners.add(callback)
        return () => this.openPanelListeners.delete(callback)
      },
      onTasksStoreRebuilt: () => () => {}
    }
  }
}

export const chopchopClient = new ChopChopClient()

export function installElectronTasksShim() {
  window.electronAPI = {
    tasks: chopchopClient.createTasksAPI()
  }
}
