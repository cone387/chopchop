import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ServerWsEvent } from '@chopchop/shared'
import { createStores, fakePush, newUserId, at } from './test/pgHarness.js'
import { createChopChopApp, type ChopChopAppContext } from './app.js'
import { loadConfig } from './config.js'

let ctx: ChopChopAppContext
let closeDb: () => Promise<void>

beforeAll(async () => {
  const stores = await createStores(5)
  closeDb = stores.close
  const config = loadConfig({
    APP_ORIGIN: 'https://chop.example.com',
    DEV_AUTH_BYPASS: 'false',
    RATE_LIMIT_PER_MINUTE: '0'
  })
  ctx = await createChopChopApp({
    config,
    pool: stores.pool,
    push: fakePush().push,
    enableScheduler: false
  })
  await ctx.app.ready()
})

afterAll(async () => {
  await ctx.app.close()
  await closeDb()
})

function attachCaptureSocket(userId: string) {
  const received: ServerWsEvent[] = []
  const detach = ctx.hub.add(userId, {
    OPEN: 1,
    readyState: 1,
    send: (raw: string) => {
      received.push(JSON.parse(raw) as ServerWsEvent)
    },
    close: () => {}
  })
  return { received, detach }
}

describe('persistent reminder realtime broadcasts on task mutations', () => {
  it('broadcasts reminders:changed with activeCount=0 when POST /api/tasks/:id/complete completes a task with active reminder', async () => {
    const userId = newUserId()
    const token = await ctx.auth.issueDeviceToken({ id: userId, name: 'Tester' }, 'Desktop')
    const due = at(2026, 12, 25, 17, 0)
    const task = await ctx.taskStore.create(userId, {
      title: 'simmer出一个版本',
      dueAt: due,
      reminderTimes: [due]
    })
    await ctx.reminderStore.createFromClaimed(userId, await ctx.taskStore.claimDueReminders(userId, due + 1000), due + 1000)
    expect(await ctx.reminderStore.listPendingAlertCount(userId, due + 1000)).toBe(1)

    const { received, detach } = attachCaptureSocket(userId)
    try {
      const res = await ctx.app.inject({
        method: 'POST',
        url: `/api/tasks/${encodeURIComponent(task.id)}/complete`,
        headers: { authorization: `Bearer ${token}` }
      })
      expect(res.statusCode).toBe(200)
      const body = res.json() as { completed: { id: string; status: string } }
      expect(body.completed.id).toBe(task.id)
      expect(body.completed.status).toBe('done')

      const remEvents = received.filter(e => e.type === 'reminders:changed')
      expect(remEvents).toHaveLength(1)
      expect(remEvents[0]).toMatchObject({
        type: 'reminders:changed',
        activeCount: 0,
        reminders: []
      })
      expect(await ctx.reminderStore.listActive(userId)).toHaveLength(0)
    } finally {
      detach()
    }
  })

  it('obsoletes active reminders and broadcasts reminders:changed when PATCH /api/tasks/:id converts task to idea or completes checklist item', async () => {
    const userId = newUserId()
    const token = await ctx.auth.issueDeviceToken({ id: userId, name: 'Tester' }, 'Desktop')
    const due = at(2026, 12, 25, 17, 0)

    const tIdea = await ctx.taskStore.create(userId, {
      title: '可能要做的想法',
      dueAt: due,
      reminderTimes: [due]
    })
    const tChecklist = await ctx.taskStore.create(userId, {
      title: '带子项提醒的任务',
      dueAt: due,
      checklist: [{ id: 'c1', title: '子项一', done: false, dueAt: due, reminders: [{ at: due, firedAt: null }] }]
    })
    await ctx.reminderStore.createFromClaimed(userId, await ctx.taskStore.claimDueReminders(userId, due + 1000), due + 1000)
    expect(await ctx.reminderStore.listActive(userId)).toHaveLength(2)

    const { received, detach } = attachCaptureSocket(userId)
    try {
      const res1 = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/tasks/${encodeURIComponent(tIdea.id)}`,
        headers: { authorization: `Bearer ${token}` },
        payload: { kind: 'idea' }
      })
      expect(res1.statusCode).toBe(200)
      expect(await ctx.reminderStore.listActive(userId)).toHaveLength(1)

      const res2 = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/tasks/${encodeURIComponent(tChecklist.id)}`,
        headers: { authorization: `Bearer ${token}` },
        payload: {
          checklist: [{ id: 'c1', title: '子项一', done: true, dueAt: due, reminders: [{ at: due, firedAt: due + 1000 }] }]
        }
      })
      expect(res2.statusCode).toBe(200)
      expect(await ctx.reminderStore.listActive(userId)).toHaveLength(0)

      const remEvents = received.filter(e => e.type === 'reminders:changed')
      expect(remEvents).toHaveLength(2)
      expect(remEvents[1]).toMatchObject({ type: 'reminders:changed', activeCount: 0, reminders: [] })
    } finally {
      detach()
    }
  })

  it('broadcasts reminders:changed when POST /api/backup/restore clears reminders', async () => {
    const userId = newUserId()
    const token = await ctx.auth.issueDeviceToken({ id: userId, name: 'Tester' }, 'Desktop')
    const due = at(2026, 12, 25, 17, 0)
    await ctx.taskStore.create(userId, { title: 'before restore', dueAt: due, reminderTimes: [due] })
    await ctx.reminderStore.createFromClaimed(userId, await ctx.taskStore.claimDueReminders(userId, due + 1000), due + 1000)
    expect(await ctx.reminderStore.listActive(userId)).toHaveLength(1)

    const { received, detach } = attachCaptureSocket(userId)
    try {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/backup/restore',
        headers: { authorization: `Bearer ${token}` },
        payload: {
          format: 'chopchop-tasks',
          version: 1,
          schemaVersion: 14,
          createdAt: due,
          settings: { preferences: '{}', layoutOrder: '{}', selection: 'today' },
          tables: {
            task_groups: [],
            task_projects: [],
            task_fields: [],
            task_views: [],
            tasks: [],
            task_trash: []
          }
        }
      })
      expect(res.statusCode).toBe(200)
      const remEvents = received.filter(e => e.type === 'reminders:changed')
      expect(remEvents).toHaveLength(1)
      expect(remEvents[0]).toMatchObject({ type: 'reminders:changed', activeCount: 0, reminders: [] })
    } finally {
      detach()
    }
  })
})
