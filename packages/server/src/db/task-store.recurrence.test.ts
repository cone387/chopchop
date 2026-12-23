/**
 * 重复任务序列生命周期（服务端，真实 SQL：PGlite）。
 *
 * 术语：
 * - 序列头：序列里最新、尚未“交棒”（recurrence_generated_at 为空）的一期，下一期由它生成。
 * - 严格模式（basis=scheduled）：下一期在其当天 0 点（或更早的开始/提醒时间）由调度器生成，与是否完成无关；
 *   错过的每一期都单独生成一条（客户端折叠成 ×n）。
 * - 相对模式（basis=completed）：完成时立即生成下一期。
 *
 * `it.fails('[已知缺陷] …')` 记录尚未修复的问题：修复后会变红，届时改为普通 it。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { TaskCreateInput, TaskRecord, TaskRepeatRule } from '@chopchop/shared'
import { DAY, HOUR, MINUTE, at, createStores, fmt, newUserId } from '../test/pgHarness.js'
import type { PostgresTaskStore } from './task-store.js'

let store: PostgresTaskStore
let close: () => Promise<void>

beforeAll(async () => {
  const s = await createStores()
  store = s.taskStore
  close = s.close
})
afterAll(async () => { await close() })

const custom = (r: Partial<TaskRepeatRule> & Pick<TaskRepeatRule, 'frequency'>): Pick<TaskCreateInput, 'recurrence' | 'repeatRule'> =>
  ({ recurrence: 'custom', repeatRule: { interval: 1, basis: 'scheduled', ...r } })

async function openTasks(userId: string): Promise<TaskRecord[]> {
  return (await store.list(userId)).open.sort((a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0))
}
async function openDues(userId: string): Promise<string[]> {
  return (await openTasks(userId)).map(t => fmt(t.dueAt))
}
async function allTasks(userId: string): Promise<TaskRecord[]> {
  const r = await store.list(userId, { includeDone: true, doneLimit: 2000 })
  return [...r.open, ...r.done].sort((a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0))
}
/** Runs the scheduler pass once per local midnight (+1 min) from `from` to `to` inclusive. */
async function midnights(userId: string, from: [number, number, number], to: [number, number, number]) {
  const end = at(...to, 0, 1)
  for (let t = at(...from, 0, 1); t <= end; t += DAY) await store.generateScheduledOccurrences(userId, t)
}
const todays = async (userId: string, prefix: string) => (await openTasks(userId)).filter(t => fmt(t.dueAt).startsWith(prefix))

// ---------------------------------------------------------------------------------------------------------------
describe('创建重复任务', () => {
  it('分配序列 ID、序号 1、锚点为首期截止时间', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'r', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    expect(t.recurrenceSeriesId).toBeTruthy()
    expect(t.recurrenceIndex).toBe(1)
    expect(t.recurrenceAnchorAt).toBe(at(2026, 12, 21, 18))
  })
  it('非重复任务没有序列 ID', async () => {
    const t = await store.create(newUserId(), { title: 'x', dueAt: at(2026, 12, 21) })
    expect(t.recurrenceSeriesId).toBeUndefined()
  })
  it('创建：重复任务校验拒绝非法规则', async () => {
    const u = newUserId()
    await expect(store.create(u, { title: 'a', recurrence: 'weekly' })).rejects.toThrow('截止时间')
    await expect(store.create(u, { title: 'a', dueAt: at(2026, 12, 21), recurrence: 'custom' })).rejects.toThrow('自定义')
    await expect(store.create(u, { title: 'a', dueAt: at(2026, 12, 21), ...custom({ frequency: 'daily', interval: 0 }) })).rejects.toThrow()
    await expect(store.create(u, { title: 'a', dueAt: at(2026, 12, 21), recurrence: 'hourly' as never })).rejects.toThrow()
  })
})

// ---------------------------------------------------------------------------------------------------------------
describe('严格模式 · 生成时机', () => {
  it('当天 0 点生成下一期；之前不生成；重复调用幂等', async () => {
    const u = newUserId()
    await store.create(u, { title: 'd', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' }, at(2026, 12, 21, 10))
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 21, 23, 59))).toBe(false)
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 22, 0, 0))).toBe(true)
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 22, 0, 1))).toBe(false)
    expect(await openDues(u)).toEqual(['2026-12-21 18:00', '2026-12-22 18:00'])
  })
  it('提醒早于当天（提前 1 天）：在提醒时间生成，保证提醒能触发', async () => {
    const u = newUserId()
    const due = at(2026, 12, 21, 18)
    await store.create(u, { title: 'w', dueAt: due, recurrence: 'weekly', reminderTimes: [due - DAY] })
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 27, 17, 59))).toBe(false)
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 27, 18))).toBe(true)
  })
  it('开始时间早于当天：在开始时间生成', async () => {
    const u = newUserId()
    const due = at(2026, 12, 21, 18)
    await store.create(u, { title: 's', dueAt: due, startAt: due - 2 * DAY, recurrence: 'weekly' })
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 26, 17))).toBe(false)
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 26, 18))).toBe(true)
  })
  it('子项提醒早于当天：在子项提醒时间生成', async () => {
    const u = newUserId()
    const due = at(2026, 12, 21, 18)
    await store.create(u, { title: 'c', dueAt: due, recurrence: 'weekly', checklist: [{ id: 'a', title: 'A', done: false, dueAt: due, reminders: [{ at: due - 3 * DAY, firedAt: null }] }] })
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 25, 18))).toBe(true)
  })
  it('每小时 / 每 30 分钟：到点生成；长时间离线时快进跳过中间期，不刷屏', async () => {
    const u = newUserId()
    await store.create(u, { title: '喝水', dueAt: at(2026, 12, 21, 9, 0), ...custom({ frequency: 'hourly', interval: 1 }) })
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 21, 9, 59))).toBe(false)
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 21, 10, 0))).toBe(true)
    expect(await openDues(u)).toEqual(['2026-12-21 09:00', '2026-12-21 10:00'])
    // 离线 5 小时回来（15:20），只补当前这一期 15:00，不生成 11/12/13/14 四条堆积
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 21, 15, 20))).toBe(true)
    expect(await openDues(u)).toEqual(['2026-12-21 09:00', '2026-12-21 10:00', '2026-12-21 15:00'])
  })
})

describe('严格模式 · 下一期的内容', () => {
  it('复制标题/备注/优先级/清单/自定义字段/来源；平移开始时间、提醒、子项日期；重置子项与提醒状态', async () => {
    const u = newUserId()
    const p = await store.createProject(u, 'P')
    const due = at(2026, 12, 21, 18)
    const t = await store.create(u, {
      title: '周报', note: 'n', priority: 'high', projectId: p.id, startAt: due - HOUR, dueAt: due,
      recurrence: 'daily', reminderTimes: [due - 10 * MINUTE, due],
      customFields: { f: 'o' }, source: { kind: 'chat', id: 'c1', label: 'L' },
      checklist: [{ id: 'a', title: 'A', done: false, dueAt: due, reminders: [{ at: due - MINUTE, firedAt: null }] }]
    })
    await store.setChecklistItemDone(u, t.id, 'a', true)
    await store.claimDueReminders(u, due + 1)
    await store.generateScheduledOccurrences(u, at(2026, 12, 22, 0, 1))
    const next = (await openTasks(u)).find(x => x.id !== t.id)!
    expect(next).toMatchObject({
      title: '周报', note: 'n', priority: 'high', projectId: p.id, recurrence: 'daily', status: 'open',
      recurrenceSeriesId: t.recurrenceSeriesId, recurrenceIndex: 2, recurrenceAnchorAt: due,
      customFields: { f: 'o' }, source: { kind: 'chat', id: 'c1', label: 'L' }, completedAt: null
    })
    expect(fmt(next.startAt)).toBe('2026-12-22 17:00')
    expect(fmt(next.dueAt)).toBe('2026-12-22 18:00')
    expect(next.reminders).toEqual([{ at: due + DAY - 10 * MINUTE, firedAt: null }, { at: due + DAY, firedAt: null }])
    expect(next.checklist).toEqual([{ id: 'a', title: 'A', done: false, dueAt: due + DAY, reminders: [{ at: due + DAY - MINUTE, firedAt: null }] }])
  })
  it('自定义规则随序列传递', async () => {
    const u = newUserId()
    await store.create(u, { title: 'm', dueAt: at(2027, 1, 29, 9), ...custom({ frequency: 'monthly', monthlyMode: 'weekday', nthWeekday: { ordinal: -1, weekday: 5 } }) })
    await store.generateScheduledOccurrences(u, at(2027, 3, 26, 1))
    expect(await openDues(u)).toEqual(['2027-01-29 09:00', '2027-02-26 09:00', '2027-03-26 09:00'])
  })
})

// ---------------------------------------------------------------------------------------------------------------
describe('严格模式 · 完成与序列延续（回归：完成序列头后序列不再中断）', () => {
  it('每天按时完成，连续 7 天不断档', async () => {
    const u = newUserId()
    await store.create(u, { title: '打卡', dueAt: at(2026, 12, 21, 18), recurrence: 'daily', reminderTimes: [at(2026, 12, 21, 17, 50)] }, at(2026, 12, 21, 10))
    for (let d = 21; d <= 27; d++) {
      await store.generateScheduledOccurrences(u, at(2026, 12, d, 0, 1))
      const today = await todays(u, `2026-12-${d}`)
      expect(today, `12-${d} 应有且仅有一期`).toHaveLength(1)
      await store.complete(u, today[0].id, at(2026, 12, d, 18, 5))
    }
    await store.generateScheduledOccurrences(u, at(2026, 12, 28, 0, 1))
    const open = await openTasks(u)
    expect(open.map(t => [fmt(t.dueAt), t.recurrenceIndex])).toEqual([['2026-12-28 18:00', 8]])
    expect(open[0].reminders).toEqual([{ at: at(2026, 12, 28, 17, 50), firedAt: null }])
  })
  it('提前完成不会提前生成：下一期仍在其当天出现', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'w', dueAt: at(2026, 12, 21, 18), recurrence: 'weekly' })
    await store.complete(u, t.id, at(2026, 12, 20, 12))
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 27, 23))).toBe(false)
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 28, 0, 1))).toBe(true)
    expect(await openDues(u)).toEqual(['2026-12-28 18:00'])
  })
  it('完成后多日未打开：错过的每期各一条（×n），已完成的不受影响', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'd', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    await store.complete(u, t.id, at(2026, 12, 21, 18, 5))
    await store.generateScheduledOccurrences(u, at(2026, 12, 25, 10))
    expect(await openDues(u)).toEqual(['2026-12-22 18:00', '2026-12-23 18:00', '2026-12-24 18:00', '2026-12-25 18:00'])
    expect((await store.get(u, t.id))?.status).toBe('done')
  })
  it('完成任意中间一期不影响序列（序列头仍在）', async () => {
    const u = newUserId()
    await store.create(u, { title: 'd', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    await midnights(u, [2026, 12, 22], [2026, 12, 23])
    await store.complete(u, (await todays(u, '2026-12-22'))[0].id, at(2026, 12, 23, 9))
    await midnights(u, [2026, 12, 24], [2026, 12, 24])
    expect(await openDues(u)).toEqual(['2026-12-21 18:00', '2026-12-23 18:00', '2026-12-24 18:00'])
  })
  it('完成 → 撤销 → 再完成：不重复生成', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'r', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    await store.complete(u, t.id, at(2026, 12, 21, 18, 5))
    await store.reopen(u, t.id, at(2026, 12, 21, 18, 6))
    await store.complete(u, t.id, at(2026, 12, 21, 18, 7))
    await midnights(u, [2026, 12, 22], [2026, 12, 22])
    await store.generateScheduledOccurrences(u, at(2026, 12, 22, 0, 2))
    expect(await openDues(u)).toEqual(['2026-12-22 18:00'])
  })
  it('下一期生成后再撤销完成旧的一期：两期并存（各自独立）', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'r', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    await store.complete(u, t.id, at(2026, 12, 21, 18, 5))
    await midnights(u, [2026, 12, 22], [2026, 12, 22])
    await store.reopen(u, t.id, at(2026, 12, 22, 9))
    await midnights(u, [2026, 12, 23], [2026, 12, 23])
    expect(await openDues(u)).toEqual(['2026-12-21 18:00', '2026-12-22 18:00', '2026-12-23 18:00'])
  })
  it('重复完成已完成的任务：不产生额外的一期', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'r', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    await store.complete(u, t.id, at(2026, 12, 21, 18, 5))
    await store.complete(u, t.id, at(2026, 12, 21, 18, 6))
    await midnights(u, [2026, 12, 22], [2026, 12, 22])
    expect(await openDues(u)).toEqual(['2026-12-22 18:00'])
  })
})

// ---------------------------------------------------------------------------------------------------------------
describe('严格模式 · 结束条件', () => {
  it('共 3 次：无论是否完成，总共 3 期', async () => {
    for (const completeEach of [false, true]) {
      const u = newUserId()
      await store.create(u, { title: 'x3', dueAt: at(2026, 12, 21, 18), ...custom({ frequency: 'daily', count: 3 }) })
      for (let d = 21; d <= 28; d++) {
        await store.generateScheduledOccurrences(u, at(2026, 12, d, 0, 1))
        if (completeEach) for (const t of await todays(u, `2026-12-${d}`)) await store.complete(u, t.id, at(2026, 12, d, 19))
      }
      const all = await allTasks(u)
      expect(all.map(t => t.recurrenceIndex), `completeEach=${completeEach}`).toEqual([1, 2, 3])
    }
  })
  it('截止日期（含当天）', async () => {
    const u = newUserId()
    await store.create(u, { title: 'until', dueAt: at(2026, 12, 21, 18), ...custom({ frequency: 'daily', until: at(2026, 12, 23, 23, 59) }) })
    await store.generateScheduledOccurrences(u, at(2026, 12, 31))
    expect(await openDues(u)).toEqual(['2026-12-21 18:00', '2026-12-22 18:00', '2026-12-23 18:00'])
  })
  it('艾宾浩斯：7 期后结束', async () => {
    const u = newUserId()
    await store.create(u, { title: 'eb', dueAt: at(2027, 1, 1, 21), recurrence: 'ebbinghaus' })
    await store.generateScheduledOccurrences(u, at(2027, 3, 1))
    expect((await openDues(u)).map(s => s.slice(0, 10))).toEqual(['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-05', '2027-01-08', '2027-01-16', '2027-01-31'])
  })
  it('自选日期：用完即结束', async () => {
    const u = newUserId()
    await store.create(u, { title: 'dates', dueAt: at(2027, 1, 1, 9), ...custom({ frequency: 'dates', selectedDates: ['2027-01-05', '2027-02-01'] }) })
    await store.generateScheduledOccurrences(u, at(2027, 6, 1))
    expect(await openDues(u)).toEqual(['2027-01-01 09:00', '2027-01-05 09:00', '2027-02-01 09:00'])
  })
  it('次数用完后序列头已完成：不再生成、不报错', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'c1', dueAt: at(2026, 12, 21, 18), ...custom({ frequency: 'daily', count: 1 }) })
    await store.complete(u, t.id, at(2026, 12, 21, 18, 5))
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 30))).toBe(false)
  })
})

describe('严格模式 · 离线补生成', () => {
  it('20 天未打开：补齐 20 期（每期一条），历史提醒在补生成后一次性到期', async () => {
    const u = newUserId()
    await store.create(u, { title: '离线', dueAt: at(2026, 12, 1, 18), recurrence: 'daily', reminderTimes: [at(2026, 12, 1, 18)] })
    await store.claimDueReminders(u, at(2026, 12, 1, 18, 1))
    await store.generateScheduledOccurrences(u, at(2026, 12, 21, 10))
    const open = await openTasks(u)
    expect(open).toHaveLength(21)
    expect(fmt(open.at(-1)!.dueAt)).toBe('2026-12-21 18:00')
    expect(await store.claimDueReminders(u, at(2026, 12, 21, 10))).toHaveLength(19)
  })
  it('单轮最多补 30 期，下一轮继续', async () => {
    const u = newUserId()
    await store.create(u, { title: 'cap', dueAt: at(2026, 11, 1, 9), recurrence: 'daily' })
    await store.generateScheduledOccurrences(u, at(2026, 12, 21, 10))
    expect(await openTasks(u)).toHaveLength(31)
    await store.generateScheduledOccurrences(u, at(2026, 12, 21, 10, 1))
    expect(await openTasks(u)).toHaveLength(51)
  })
})

// ---------------------------------------------------------------------------------------------------------------
describe('严格模式 · 编辑与删除', () => {
  it('修改序列头规则（每天 → 每周）：之后按新规则生成', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'e', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    await store.update(u, t.id, { recurrence: 'weekly' })
    await midnights(u, [2026, 12, 22], [2026, 12, 28])
    expect(await openDues(u)).toEqual(['2026-12-21 18:00', '2026-12-28 18:00'])
  })
  it('修改截止时间：重置锚点（每月 31 号改为 15 号）', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'm', dueAt: at(2027, 1, 31, 9), recurrence: 'monthly' })
    await store.update(u, t.id, { dueAt: at(2027, 1, 15, 9) })
    await store.generateScheduledOccurrences(u, at(2027, 2, 15, 1))
    expect(await openDues(u)).toEqual(['2027-01-15 09:00', '2027-02-15 09:00'])
  })
  it('preserveAnchor=true：只改这一次时间，后续仍按原锚点生成', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'm', dueAt: at(2027, 1, 31, 9), recurrence: 'monthly' })
    await store.update(u, t.id, { dueAt: at(2027, 1, 20, 9), preserveAnchor: true })
    await store.generateScheduledOccurrences(u, at(2027, 2, 28, 1))
    await store.generateScheduledOccurrences(u, at(2027, 3, 31, 1))
    expect(await openDues(u)).toEqual(['2027-01-20 09:00', '2027-02-28 09:00', '2027-03-31 09:00'])
  })
  it('mode=single：仅删除这一次（序列头先交棒再删，后续照常继续）', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'd', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    await store.remove(u, t.id, { mode: 'single' }, at(2026, 12, 21, 10))
    expect(await openDues(u)).toEqual(['2026-12-22 18:00'])
    // 从回收站恢复被删的一期也不会重复生成
    await store.restoreTrash(u, (await store.trash(u))[0].id)
    await store.generateScheduledOccurrences(u, at(2026, 12, 22, 1))
    expect(await openDues(u)).toEqual(['2026-12-21 18:00', '2026-12-22 18:00'])
  })
  it('mode=series：一键删除整个重复系列的所有未完成期次', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 's', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    const other = await store.create(u, { title: 'keep' })
    await midnights(u, [2026, 12, 22], [2026, 12, 23])
    expect(await openTasks(u)).toHaveLength(4)
    await store.remove(u, t.id, { mode: 'series' }, at(2026, 12, 23, 10))
    expect((await openTasks(u)).map(x => x.id)).toEqual([other.id])
    expect((await store.trash(u))[0]).toMatchObject({ taskCount: 3 })
  })
  it('只改标题不影响锚点', async () => {
    const u = newUserId()
    await store.create(u, { title: 'm', dueAt: at(2027, 1, 31, 9), recurrence: 'monthly' })
    await store.generateScheduledOccurrences(u, at(2027, 2, 28, 1))
    const head = (await openTasks(u)).at(-1)!
    await store.update(u, head.id, { title: 'renamed' })
    await store.generateScheduledOccurrences(u, at(2027, 3, 31, 1))
    expect(await openDues(u)).toEqual(['2027-01-31 09:00', '2027-02-28 09:00', '2027-03-31 09:00'])
    expect((await openTasks(u)).at(-1)!.title).toBe('renamed')
  })
  it('关闭重复：不再生成', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'off', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    await store.update(u, t.id, { recurrence: 'none' })
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 25))).toBe(false)
  })
  it('普通任务改成重复：开始生成', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'on', dueAt: at(2026, 12, 21, 18) })
    await store.update(u, t.id, { recurrence: 'daily' })
    await store.generateScheduledOccurrences(u, at(2026, 12, 22, 0, 1))
    expect(await openDues(u)).toEqual(['2026-12-21 18:00', '2026-12-22 18:00'])
  })
  it('清除重复任务的截止时间被拒绝（需同时关闭重复）', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'x', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    await expect(store.update(u, t.id, { dueAt: null })).rejects.toThrow('截止时间')
    const cleared = await store.update(u, t.id, { dueAt: null, recurrence: 'none' })
    expect(cleared).toMatchObject({ dueAt: null, recurrence: 'none' })
  })
  it('删除序列头：序列结束（当前设计：没有“仅删除本期”）', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'del', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    await store.remove(u, t.id)
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 25))).toBe(false)
  })
  it('删除序列头后从回收站恢复：序列恢复', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'del', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    await store.remove(u, t.id)
    await store.restoreTrash(u, (await store.trash(u))[0].id)
    await store.generateScheduledOccurrences(u, at(2026, 12, 22, 0, 1))
    expect(await openDues(u)).toEqual(['2026-12-21 18:00', '2026-12-22 18:00'])
  })
  it('删除已交棒的旧一期：序列不受影响', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'old', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    await midnights(u, [2026, 12, 22], [2026, 12, 22])
    await store.remove(u, t.id)
    await midnights(u, [2026, 12, 23], [2026, 12, 23])
    expect(await openDues(u)).toEqual(['2026-12-22 18:00', '2026-12-23 18:00'])
  })
})

describe('严格模式 · 清单归档', () => {
  it('归档期间暂停，取消归档后补生成', async () => {
    const u = newUserId()
    const p = await store.createProject(u, 'P')
    await store.create(u, { title: 'arch', dueAt: at(2026, 12, 21, 18), recurrence: 'daily', projectId: p.id })
    await store.archiveProject(u, p.id, true)
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 23, 1))).toBe(false)
    await store.archiveProject(u, p.id, false)
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 23, 1))).toBe(true)
    expect(await openDues(u)).toEqual(['2026-12-21 18:00', '2026-12-22 18:00', '2026-12-23 18:00'])
  })
})

// ---------------------------------------------------------------------------------------------------------------
describe('逾期 ×n 批量处理', () => {
  async function weeklyWithOverdue(u: string) {
    const t = await store.create(u, { title: 'wk', dueAt: at(2026, 11, 30, 18), recurrence: 'weekly' })
    await store.generateScheduledOccurrences(u, at(2026, 12, 17, 10)) // 11-30、12-07、12-14（序列头）
    const inst = (await openTasks(u)).filter(x => x.recurrenceSeriesId === t.recurrenceSeriesId)
    expect(inst.map(x => fmt(x.dueAt))).toEqual(['2026-11-30 18:00', '2026-12-07 18:00', '2026-12-14 18:00'])
    return { seriesId: t.recurrenceSeriesId!, inst }
  }
  it('全部完成（含序列头）：序列继续', async () => {
    const u = newUserId()
    const { seriesId, inst } = await weeklyWithOverdue(u)
    expect(await store.completeOverdue(u, seriesId, inst.map(x => x.id), at(2026, 12, 17, 10))).toBe(3)
    await midnights(u, [2026, 12, 21], [2026, 12, 21])
    expect(await openDues(u)).toEqual(['2026-12-21 18:00'])
  })
  it('全部删除（含序列头）：先交棒再删除，序列继续；回收站恢复不产生重复', async () => {
    const u = newUserId()
    const { seriesId, inst } = await weeklyWithOverdue(u)
    expect(await store.deleteOverdue(u, seriesId, inst.map(x => x.id), at(2026, 12, 17, 10))).toBe(3)
    expect(await openDues(u)).toEqual(['2026-12-21 18:00'])
    expect((await store.trash(u))[0]).toMatchObject({ taskCount: 3 })
    await store.restoreTrash(u, (await store.trash(u))[0].id)
    await midnights(u, [2026, 12, 21], [2026, 12, 21])
    expect(await openDues(u)).toEqual(['2026-11-30 18:00', '2026-12-07 18:00', '2026-12-14 18:00', '2026-12-21 18:00'])
  })
  it('只作用于指定序列的未完成实例（其他序列、普通任务、已完成实例不受影响）', async () => {
    const u = newUserId()
    const { seriesId, inst } = await weeklyWithOverdue(u)
    const other = await store.create(u, { title: 'other' })
    const otherSeries = await store.create(u, { title: 'os', dueAt: at(2026, 12, 1, 9), recurrence: 'daily' })
    await store.complete(u, inst[0].id, at(2026, 12, 17, 9))
    expect(await store.completeOverdue(u, seriesId, [inst[0].id, other.id, otherSeries.id], at(2026, 12, 17, 10))).toBe(0)
    expect(await store.deleteOverdue(u, seriesId, [inst[0].id, other.id, otherSeries.id], at(2026, 12, 17, 10))).toBe(0)
    expect((await store.get(u, other.id))?.status).toBe('open')
    expect((await store.get(u, otherSeries.id))?.status).toBe('open')
    expect(await store.completeOverdue(u, seriesId, [])).toBe(0)
  })
})

// ---------------------------------------------------------------------------------------------------------------
describe('相对模式（完成后重复）', () => {
  const cb = (r: Partial<TaskRepeatRule> = {}) => custom({ frequency: 'daily', basis: 'completed', ...r })
  it('完成时立即生成，日期从完成当天起算，保留原时刻', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'cb', dueAt: at(2026, 12, 21, 18), reminderTimes: [at(2026, 12, 21, 17)], ...cb({ interval: 2 }) })
    const { completed, next } = await store.complete(u, t.id, at(2026, 12, 23, 21, 37))
    expect(completed.status).toBe('done')
    expect(fmt(next?.dueAt)).toBe('2026-12-25 18:00')
    expect(next?.reminders).toEqual([{ at: at(2026, 12, 25, 17), firedAt: null }])
    expect(next?.recurrenceIndex).toBe(2)
  })
  it('调度器不为相对模式预生成', async () => {
    const u = newUserId()
    await store.create(u, { title: 'cb', dueAt: at(2026, 12, 21, 18), ...cb() })
    expect(await store.generateScheduledOccurrences(u, at(2026, 12, 30))).toBe(false)
  })
  it('共 2 次', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'cb', dueAt: at(2026, 12, 21, 18), ...cb({ count: 2 }) })
    const r1 = await store.complete(u, t.id, at(2026, 12, 21, 19))
    const r2 = await store.complete(u, r1.next!.id, at(2026, 12, 22, 19))
    expect(r2.next).toBeUndefined()
  })
  it('再次完成已完成的任务不会再生成', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'cb', dueAt: at(2026, 12, 21, 18), ...cb() })
    await store.complete(u, t.id, at(2026, 12, 21, 19))
    expect((await store.complete(u, t.id, at(2026, 12, 21, 20))).next).toBeUndefined()
    expect(await openTasks(u)).toHaveLength(1)
  })
  it('完成 → 撤销完成：自动撤回刚生成的未编辑下一期，不留重复；再次完成可重新生成', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'cb', dueAt: at(2026, 12, 21, 18), ...custom({ frequency: 'weekly', basis: 'completed' }) })
    await store.complete(u, t.id, at(2026, 12, 21, 19))
    expect(await openTasks(u)).toHaveLength(1)
    await store.reopen(u, t.id, at(2026, 12, 21, 19, 1))
    const openAfterUndo = await openTasks(u)
    expect(openAfterUndo.map(x => x.id)).toEqual([t.id])
    const reCompleted = await store.complete(u, t.id, at(2026, 12, 22, 19))
    expect(fmt(reCompleted.next?.dueAt)).toBe('2026-12-29 18:00')
  })
  it('完成后 30 分钟：完成即按实际时刻加 30 分钟', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'stand', dueAt: at(2026, 12, 21, 9, 0), ...custom({ frequency: 'minutely', interval: 30, basis: 'completed' }) })
    const { next } = await store.complete(u, t.id, at(2026, 12, 21, 10, 20))
    expect(fmt(next?.dueAt)).toBe('2026-12-21 10:50')
  })
})

// ---------------------------------------------------------------------------------------------------------------
describe('备份恢复中的重复序列', () => {
  it('导出 → 恢复：未完成的序列头继续，已交棒的不重复生成', async () => {
    const u = newUserId()
    await store.create(u, { title: 'bk', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    await store.generateScheduledOccurrences(u, at(2026, 12, 22, 1))
    const backup = JSON.parse(JSON.stringify(await store.exportBackup(u, { preferences: '{}', layoutOrder: '{}', selection: 'today' })))
    const u2 = newUserId()
    await store.restoreBackup(u2, backup)
    expect(await store.generateScheduledOccurrences(u2, at(2026, 12, 22, 2))).toBe(false)
    expect(await store.generateScheduledOccurrences(u2, at(2026, 12, 23, 0, 1))).toBe(true)
    expect(await openDues(u2)).toEqual(['2026-12-21 18:00', '2026-12-22 18:00', '2026-12-23 18:00'])
  })
  it('导出 → 恢复：已完成的序列头仍能继续（本系统导出带 recurrence_generated_at）', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'bk', dueAt: at(2026, 12, 21, 18), recurrence: 'daily' })
    await store.complete(u, t.id, at(2026, 12, 21, 18, 5))
    const backup = JSON.parse(JSON.stringify(await store.exportBackup(u, { preferences: '{}', layoutOrder: '{}', selection: 'today' })))
    const u2 = newUserId()
    await store.restoreBackup(u2, backup)
    await store.generateScheduledOccurrences(u2, at(2026, 12, 22, 0, 1))
    expect(await openDues(u2)).toEqual(['2026-12-22 18:00'])
  })
  it('旧版/外部备份（无 recurrence_generated_at）：已完成的重复任务视为已交棒，不会补生成', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'legacy', dueAt: at(2026, 12, 1, 18), recurrence: 'daily' })
    await store.complete(u, t.id, at(2026, 12, 1, 18, 5))
    const backup = JSON.parse(JSON.stringify(await store.exportBackup(u, { preferences: '{}', layoutOrder: '{}', selection: 'today' })))
    for (const row of backup.tables.tasks) { delete row.recurrence_generated_at; row.recurrence_generated = 0 }
    const u2 = newUserId()
    await store.restoreBackup(u2, backup)
    expect(await store.generateScheduledOccurrences(u2, at(2026, 12, 21))).toBe(false)
  })
})

describe('习惯模式（missPolicy: expire）自动归档与统计', () => {
  it('次日自动生成新期次并将前一日未完成归档为 missed，统计中体现达成率与连胜', async () => {
    const u = newUserId()
    const t1 = await store.create(u, {
      title: '每日必读',
      dueAt: at(2026, 12, 20, 22),
      recurrence: 'daily',
      repeatRule: { frequency: 'daily', interval: 1, basis: 'scheduled', missPolicy: 'expire' }
    })
    // Day 1 (12/20) completed
    await store.complete(u, t1.id, at(2026, 12, 20, 21))
    // Advance to 12/22: generates 12/21 and 12/22; 12/21 is past day -> becomes missed; only 12/22 remains open
    await store.generateScheduledOccurrences(u, at(2026, 12, 22, 8))
    expect(await openDues(u)).toEqual(['2026-12-22 22:00'])

    const stats = await store.statistics(u, 7, at(2026, 12, 22, 10))
    expect(stats.missed).toBe(1)
    expect(stats.habits).toHaveLength(1)
    const habit = stats.habits![0]
    expect(habit.title).toBe('每日必读')
    expect(habit.completed).toBe(1)
    expect(habit.missed).toBe(1)
    expect(habit.total).toBe(2)
    expect(habit.rate).toBe(50)
  })
})
