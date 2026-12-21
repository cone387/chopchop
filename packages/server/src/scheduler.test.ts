/**
 * 调度器端到端：重复任务生成 + 提醒认领 + 持续提醒推送（服务端，真实 SQL：PGlite）。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { at, createStores, fakeHub, fakePush, newUserId, MINUTE } from './test/pgHarness.js'
import { startServerScheduler } from './scheduler.js'
import type { PostgresTaskStore } from './db/task-store.js'
import type { PostgresReminderStore } from './db/reminder-store.js'

let taskStore: PostgresTaskStore
let reminderStore: PostgresReminderStore
let close: () => Promise<void>

beforeAll(async () => {
  const s = await createStores(5)
  taskStore = s.taskStore
  reminderStore = s.reminderStore
  close = s.close
})
afterAll(async () => { await close() })

function scheduler() {
  const { hub, events } = fakeHub()
  const { push, alerts } = fakePush()
  const handle = startServerScheduler({ taskStore, reminderStore, hub, push, intervalMs: 3_600_000 })
  return {
    events, alerts,
    async tick(now: number) {
      try { await handle.tick(now) } finally { handle.stop() }
    }
  }
}

describe('调度器', () => {
  it('到点生成重复任务下一期，并广播 tasks:changed', async () => {
    const u = newUserId()
    await taskStore.create(u, { title: 'tick', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    const s = scheduler()
    await s.tick(at(2026, 12, 22, 0, 1))
    expect(s.events.some(e => e.userId === u && e.event.type === 'tasks:changed')).toBe(true)
    expect((await taskStore.list(u)).open).toHaveLength(2)
  })
  it('只有“已完成的序列头”的用户也会被扫描到', async () => {
    const u = newUserId()
    const t = await taskStore.create(u, { title: 'only', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    await taskStore.complete(u, t.id, at(2026, 12, 21, 18, 5))
    expect(await taskStore.listActiveUsers()).toContain(u)
    await scheduler().tick(at(2026, 12, 22, 0, 1))
    expect((await taskStore.list(u)).open).toHaveLength(1)
  })
  it('提醒到点：生成持续提醒、广播、推送', async () => {
    const u = newUserId()
    const due = at(2026, 12, 21, 18)
    await taskStore.create(u, { title: '交房租', dueAt: due, reminderTimes: [due] })
    const s = scheduler()
    await s.tick(due + 1000)
    const active = await reminderStore.listActive(u)
    expect(active).toHaveLength(1)
    expect(active[0]).toMatchObject({ title: '交房租', status: 'pending', intervalMinutes: 5, notifyCount: 1 })
    expect(s.events.some(e => e.userId === u && e.event.type === 'reminders:alert')).toBe(true)
    expect(s.alerts.some(a => a.title === '交房租')).toBe(true)
  })
  it('同一轮超过 3 条提醒：合并为一条汇总推送', async () => {
    const u = newUserId()
    const due = at(2026, 12, 21, 18)
    for (let i = 0; i < 5; i++) await taskStore.create(u, { title: `t${i}`, dueAt: due, reminderTimes: [due] })
    const s = scheduler()
    await s.tick(due + 1000)
    const mine = s.events.filter(e => e.userId === u && e.event.type === 'reminders:alert')
    expect(mine).toHaveLength(1)
    expect(s.alerts.filter(a => a.title.includes('5 条'))).toHaveLength(1)
  })
  it('重复任务：补生成的历史期提醒在同一轮集中到期时也会被合并', async () => {
    const u = newUserId()
    await taskStore.create(u, { title: '离线', dueAt: at(2026, 12, 15, 9), recurrence: 'daily', reminderTimes: [at(2026, 12, 15, 9)] })
    const s = scheduler()
    await s.tick(at(2026, 12, 21, 10))
    expect((await taskStore.list(u)).open).toHaveLength(7)
    expect(s.events.filter(e => e.userId === u && e.event.type === 'reminders:alert')).toHaveLength(1)
  })
})

describe('持续提醒', () => {
  async function pending(u: string, due: number) {
    await taskStore.create(u, { title: 'nag', dueAt: due, reminderTimes: [due] })
    await reminderStore.createFromClaimed(u, await taskStore.claimDueReminders(u, due), due)
  }
  it('按间隔重复催办', async () => {
    const u = newUserId()
    const due = at(2026, 12, 21, 18)
    await pending(u, due)
    expect(await reminderStore.claimDueNotifications(u, due)).toHaveLength(1)
    expect(await reminderStore.claimDueNotifications(u, due + 4 * MINUTE)).toHaveLength(0)
    expect(await reminderStore.claimDueNotifications(u, due + 5 * MINUTE)).toHaveLength(1)
  })
  it('稍后提醒 / 调整间隔 / 知道了', async () => {
    const u = newUserId()
    const due = at(2026, 12, 21, 18)
    await pending(u, due)
    await reminderStore.claimDueNotifications(u, due)
    let [r] = await reminderStore.listActive(u)
    r = await reminderStore.act(u, r.id, { action: 'snooze', minutes: 30, revision: r.revision }, due + MINUTE)
    expect(r.status).toBe('snoozed')
    expect(await reminderStore.claimDueNotifications(u, due + 20 * MINUTE)).toHaveLength(0)
    expect(await reminderStore.claimDueNotifications(u, due + 31 * MINUTE)).toHaveLength(1)
    ;[r] = await reminderStore.listActive(u)
    r = await reminderStore.act(u, r.id, { action: 'interval', minutes: 60, revision: r.revision }, due + 32 * MINUTE)
    expect(r.intervalMinutes).toBe(60)
    await expect(reminderStore.act(u, r.id, { action: 'ack', revision: r.revision - 1 })).rejects.toThrow('其他端')
    r = await reminderStore.act(u, r.id, { action: 'ack', revision: r.revision })
    expect(r.status).toBe('acked')
    expect(await reminderStore.listActive(u)).toHaveLength(0)
  })
  it('完成任务 / 完成子项会结束对应的持续提醒', async () => {
    const u = newUserId()
    const due = at(2026, 12, 21, 18)
    const t = await taskStore.create(u, { title: 'x', dueAt: due, reminderTimes: [due], checklist: [{ id: 'a', title: 'A', done: false, dueAt: due, reminders: [{ at: due, firedAt: null }] }] })
    await reminderStore.createFromClaimed(u, await taskStore.claimDueReminders(u, due), due)
    expect(await reminderStore.listActive(u)).toHaveLength(2)
    expect(await reminderStore.resolveForChecklistItem(u, t.id, 'a')).toBe(true)
    expect(await reminderStore.resolveForTask(u, t.id, 'done')).toBe(true)
    expect(await reminderStore.listActive(u)).toHaveLength(0)
  })
})
