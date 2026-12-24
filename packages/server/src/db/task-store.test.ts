/**
 * 待办基础能力（服务端，真实 SQL：PGlite）：CRUD、清单子项、提醒、列表/智能清单、回收站。
 * `it.fails('[已知缺陷] …')` 记录尚未修复的问题：修复后会变红，届时改为普通 it。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DAY, HOUR, at, createStores, newUserId } from '../test/pgHarness.js'
import type { PostgresTaskStore } from './task-store.js'
import type { PostgresReminderStore } from './reminder-store.js'

let store: PostgresTaskStore
let reminders: PostgresReminderStore
let close: () => Promise<void>

beforeAll(async () => {
  const s = await createStores()
  store = s.taskStore
  reminders = s.reminderStore
  close = s.close
})
afterAll(async () => { await close() })

describe('创建与校验', () => {
  it('默认值与去空格', async () => {
    const t = await store.create(newUserId(), { title: '  买牛奶  ' }, 1000)
    expect(t).toMatchObject({ title: '买牛奶', note: '', status: 'open', priority: 'medium', recurrence: 'none', dueAt: null, startAt: null, completedAt: null, createdAt: 1000, updatedAt: 1000, checklist: [], reminders: [], customFields: {} })
  })
  it('拒绝非法输入', async () => {
    const u = newUserId()
    await expect(store.create(u, { title: '   ' })).rejects.toThrow('标题')
    await expect(store.create(u, { title: 'x'.repeat(201) })).rejects.toThrow('过长')
    await expect(store.create(u, { title: 'a', priority: 'urgent' as never })).rejects.toThrow('优先级')
    await expect(store.create(u, { title: 'a', startAt: at(2026, 12, 22), dueAt: at(2026, 12, 21) })).rejects.toThrow('开始时间')
    await expect(store.create(u, { title: 'a', dueAt: Number.NaN })).rejects.toThrow('截止时间')
    await expect(store.create(u, { title: 'a', reminderTimes: [1, 2, 3, 4, 5, 6] })).rejects.toThrow('5')
  })
  it('自定义字段：空值不保存', async () => {
    const t = await store.create(newUserId(), { title: 'a', customFields: { f1: 'o1', f2: '', f3: null } })
    expect(t.customFields).toEqual({ f1: 'o1' })
  })
})

describe('编辑', () => {
  it('部分更新与自定义字段合并/清除', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'a', note: 'keep', customFields: { f1: 'o1', f2: 'o2' } }, 1000)
    const t2 = await store.update(u, t.id, { title: 'b', priority: 'high', customFields: { f1: null, f3: 'o3' } }, 2000)
    expect(t2).toMatchObject({ title: 'b', note: 'keep', priority: 'high', customFields: { f2: 'o2', f3: 'o3' }, updatedAt: 2000 })
    expect((await store.update(u, t.id, { note: null }, 3000)).note).toBe('')
  })
  it('乐观并发：updatedAt 不一致时拒绝', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'a' }, 1000)
    await store.update(u, t.id, { title: 'b' }, 2000)
    await expect(store.update(u, t.id, { title: 'c', expectedUpdatedAt: 1000 }, 3000)).rejects.toThrow('其他端')
    expect((await store.update(u, t.id, { title: 'c', expectedUpdatedAt: 2000 }, 3000)).title).toBe('c')
  })
  it('不存在的任务与跨用户访问', async () => {
    const a = newUserId(), b = newUserId()
    const t = await store.create(a, { title: 'secret' })
    expect(await store.get(b, t.id)).toBeNull()
    await expect(store.update(b, t.id, { title: 'x' })).rejects.toThrow('不存在')
    await expect(store.complete(b, t.id)).rejects.toThrow('不存在')
    await expect(store.reopen(b, t.id)).rejects.toThrow('不存在')
    await store.remove(b, t.id)
    expect(await store.get(a, t.id)).not.toBeNull()
  })
})

describe('完成与重新打开', () => {
  it('完成记录时间、清空待触发提醒；重新打开恢复未触发的提醒', async () => {
    const u = newUserId()
    const due = at(2026, 12, 21, 18)
    const t = await store.create(u, { title: 'a', dueAt: due, reminderTimes: [due] })
    const { completed, next } = await store.complete(u, t.id, due - HOUR)
    expect(completed).toMatchObject({ status: 'done', completedAt: due - HOUR })
    expect(next).toBeUndefined()
    expect(await store.claimDueReminders(u, due + 1)).toHaveLength(0)
    expect(await store.reopen(u, t.id, due - 30 * 60_000)).toMatchObject({ status: 'open', completedAt: null })
    expect(await store.claimDueReminders(u, due + 1)).toHaveLength(1)
  })
})

describe('清单子项', () => {
  it('勾选 / 取消勾选', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'p', checklist: [{ id: 'c1', title: 'one', done: false }, { id: 'c2', title: 'two', done: false }] })
    expect((await store.setChecklistItemDone(u, t.id, 'c1', true)).checklist?.map(c => c.done)).toEqual([true, false])
    expect((await store.setChecklistItemDone(u, t.id, 'c1', false)).checklist?.map(c => c.done)).toEqual([false, false])
    await expect(store.setChecklistItemDone(u, t.id, 'zz', true)).rejects.toThrow('子项不存在')
  })
  it('校验：重复 ID、空标题、子项提醒需要截止时间、超过 100 项', async () => {
    const u = newUserId()
    await expect(store.create(u, { title: 'p', checklist: [{ id: 'c', title: 'x', done: false }, { id: 'c', title: 'y', done: false }] })).rejects.toThrow()
    await expect(store.create(u, { title: 'p', checklist: [{ id: 'c', title: ' ', done: false }] })).rejects.toThrow()
    await expect(store.create(u, { title: 'p', checklist: [{ id: 'c', title: 'x', done: false, reminders: [{ at: 1, firedAt: null }] }] })).rejects.toThrow('截止时间')
    await expect(store.create(u, { title: 'p', checklist: Array.from({ length: 101 }, (_, i) => ({ id: `c${i}`, title: 't', done: false })) })).rejects.toThrow('100')
  })
})

describe('提醒', () => {
  it('多个提醒按时触发且只触发一次；编辑保留已触发状态；完成后不再触发', async () => {
    const u = newUserId()
    const due = at(2026, 12, 21, 18)
    const t = await store.create(u, { title: 'r', dueAt: due, reminderTimes: [due, due - HOUR] })
    expect(t.reminders?.map(r => r.at)).toEqual([due - HOUR, due])
    expect(await store.claimDueReminders(u, due - HOUR - 1)).toHaveLength(0)
    expect(await store.claimDueReminders(u, due - HOUR)).toHaveLength(1)
    expect(await store.claimDueReminders(u, due - HOUR + 1)).toHaveLength(0)
    const edited = await store.update(u, t.id, { reminderTimes: [due - HOUR, due, due + HOUR] })
    expect(edited.reminders?.map(r => r.firedAt !== null)).toEqual([true, false, false])
    await store.complete(u, t.id, due - 1)
    expect(await store.claimDueReminders(u, due + 2 * HOUR)).toHaveLength(0)
  })
  it('兼容旧字段 remindAt；null 清空提醒', async () => {
    const u = newUserId()
    const due = at(2026, 12, 21, 18)
    const t = await store.create(u, { title: 'r', dueAt: due, remindAt: due - HOUR })
    expect(t.reminders).toEqual([{ at: due - HOUR, firedAt: null }])
    expect((await store.update(u, t.id, { remindAt: null })).reminders).toEqual([])
  })
  it('子项提醒：未完成的子项触发，已完成的不触发', async () => {
    const u = newUserId()
    const due = at(2026, 12, 21, 18)
    const t = await store.create(u, { title: 'r', dueAt: due, checklist: [
      { id: 'a', title: 'A', done: false, dueAt: due, reminders: [{ at: due - HOUR, firedAt: null }] },
      { id: 'b', title: 'B', done: false, dueAt: due, reminders: [{ at: due - HOUR, firedAt: null }] }
    ] })
    await store.setChecklistItemDone(u, t.id, 'b', true)
    expect((await store.claimDueReminders(u, due)).map(c => c.itemId)).toEqual(['a'])
  })
  it('归档清单中的任务不触发提醒', async () => {
    const u = newUserId()
    const p = await store.createProject(u, 'P')
    const due = at(2026, 12, 21, 18)
    await store.create(u, { title: 'r', dueAt: due, reminderTimes: [due], projectId: p.id })
    await store.archiveProject(u, p.id, true)
    expect(await store.claimDueReminders(u, due)).toHaveLength(0)
  })
  it('持续提醒已触发后把任务改期：旧的持续提醒自动失效', async () => {
    const u = newUserId()
    const due = at(2026, 12, 21, 18)
    const t = await store.create(u, { title: 'r', dueAt: due, reminderTimes: [due] })
    await reminders.createFromClaimed(u, await store.claimDueReminders(u, due), due)
    await store.update(u, t.id, { dueAt: due + DAY, reminderTimes: [due + DAY] })
    expect(await reminders.listActive(u)).toHaveLength(0)
  })
  it('删除清单 / 删除分组（含内容）后：清单内任务的持续提醒自动失效', async () => {
    const u = newUserId()
    const g = await store.createGroup(u, 'G')
    const p1 = await store.createProject(u, 'P1')
    const p2 = await store.createProject(u, 'P2', g.id)
    const due = at(2026, 12, 21, 18)
    await store.create(u, { title: 'r1', dueAt: due, reminderTimes: [due], projectId: p1.id })
    await store.create(u, { title: 'r2', dueAt: due, reminderTimes: [due], projectId: p2.id })
    await reminders.createFromClaimed(u, await store.claimDueReminders(u, due), due)
    expect(await reminders.listActive(u)).toHaveLength(2)
    await store.deleteProject(u, p1.id)
    expect(await reminders.listActive(u)).toHaveLength(1)
    await store.deleteGroup(u, g.id, true)
    expect(await reminders.listActive(u)).toHaveLength(0)
  })
})

describe('列表与智能清单', () => {
  it('今天 / 逾期 / 计数 / 归档隐藏', async () => {
    const u = newUserId()
    const now = at(2026, 12, 21, 10) // 周一
    const p = await store.createProject(u, 'P')
    await store.create(u, { title: 'today', dueAt: at(2026, 12, 21, 20) })
    await store.create(u, { title: 'overdue', dueAt: at(2026, 12, 19, 20) })
    await store.create(u, { title: 'span', startAt: at(2026, 12, 20, 9), dueAt: at(2026, 12, 23, 9) })
    await store.create(u, { title: 'later', dueAt: at(2026, 12, 25, 20) })
    await store.create(u, { title: 'none' })
    await store.create(u, { title: 'archived', dueAt: at(2026, 12, 21, 20), projectId: p.id })
    expect(await store.todayCount(u, now)).toBe(4)
    await store.archiveProject(u, p.id, true)
    expect(await store.todayCount(u, now)).toBe(3)
    expect((await store.list(u, {}, now)).open.map(t => t.title).sort()).toEqual(['later', 'none', 'overdue', 'span', 'today'])
    expect((await store.list(u, { includeArchived: true }, now)).open).toHaveLength(6)
  })
  it('已完成：按完成日期、关键词（含子项）、清单、优先级筛选；分页上限', async () => {
    const u = newUserId()
    const now = at(2026, 12, 21, 10)
    const p = await store.createProject(u, 'P')
    const a = await store.create(u, { title: '写周报', priority: 'high', projectId: p.id })
    const b = await store.create(u, { title: '买菜', checklist: [{ id: 'x', title: '西红柿', done: false }] })
    const c = await store.create(u, { title: '跑步', priority: 'low' })
    await store.complete(u, a.id, now - 1000)
    await store.complete(u, b.id, now - 2 * DAY)
    await store.complete(u, c.id, now - 3 * DAY)
    expect((await store.list(u, { includeDone: true, doneSelection: 'today' }, now)).done.map(t => t.title)).toEqual(['写周报'])
    expect((await store.list(u, { includeDone: true, doneQuery: '西红柿' }, now)).done.map(t => t.title)).toEqual(['买菜'])
    expect((await store.list(u, { includeDone: true, doneSelection: `project:${p.id}` }, now)).done.map(t => t.title)).toEqual(['写周报'])
    expect((await store.list(u, { includeDone: true, donePriorities: ['low'] }, now)).done.map(t => t.title)).toEqual(['跑步'])
    const paged = await store.list(u, { includeDone: true, doneLimit: 2 }, now)
    expect(paged).toMatchObject({ totalDone: 3, matchedDone: 3 })
    expect(paged.done.map(t => t.title)).toEqual(['写周报', '买菜'])
  })
  it('统计：按天汇总完成数', async () => {
    const u = newUserId()
    const now = at(2026, 12, 21, 10)
    for (const offset of [0, 0, 1, 3]) {
      const t = await store.create(u, { title: `t${offset}` })
      await store.complete(u, t.id, now - offset * DAY)
    }
    await store.create(u, { title: 'open' })
    const stats = await store.statistics(u, 7, now)
    expect(stats).toMatchObject({ open: 1, done: 4, completed: 4 })
    expect(stats.days.map(d => d.completed)).toEqual([0, 0, 0, 1, 0, 1, 2])
  })
})

describe('回收站', () => {
  it('删除任务 → 恢复 → 再删除 → 彻底删除', async () => {
    const u = newUserId()
    const t = await store.create(u, { title: 'del-me' })
    await store.remove(u, t.id)
    expect(await store.get(u, t.id)).toBeNull()
    const [entry] = await store.trash(u)
    expect(entry).toMatchObject({ kind: 'task', name: 'del-me', taskCount: 1 })
    await store.restoreTrash(u, entry.id)
    expect((await store.get(u, t.id))?.title).toBe('del-me')
    await store.remove(u, t.id)
    await store.purgeTrash(u, (await store.trash(u))[0].id)
    expect(await store.trash(u)).toHaveLength(0)
    await expect(store.restoreTrash(u, entry.id)).rejects.toThrow('不存在')
  })
  it('删除清单 / 分组（连同内容）后整体恢复', async () => {
    const u = newUserId()
    const g = await store.createGroup(u, 'G')
    const p = await store.createProject(u, 'P', g.id)
    await store.create(u, { title: 'a', projectId: p.id })
    await store.deleteProject(u, p.id)
    expect((await store.list(u)).open).toHaveLength(0)
    await store.restoreTrash(u, (await store.trash(u))[0].id)
    expect((await store.list(u)).open.map(t => t.projectId)).toEqual([p.id])
    await store.deleteGroup(u, g.id, true)
    expect(await store.projects(u)).toHaveLength(0)
    await store.restoreTrash(u, (await store.trash(u))[0].id)
    expect((await store.projects(u)).map(x => x.groupId)).toEqual([g.id])
    expect((await store.list(u)).open).toHaveLength(1)
  })
  it('删除分组（保留内容）：清单移出分组，恢复后移回', async () => {
    const u = newUserId()
    const g = await store.createGroup(u, 'G')
    const p = await store.createProject(u, 'P', g.id)
    await store.deleteGroup(u, g.id, false)
    expect((await store.projects(u)).find(x => x.id === p.id)?.groupId).toBeNull()
    await store.restoreTrash(u, (await store.trash(u))[0].id)
    expect((await store.projects(u)).find(x => x.id === p.id)?.groupId).toBe(g.id)
  })
})

describe('6 态任务状态流转（待办/进行中/等待中/已完成/已放弃/已取消）', () => {
  it('支持活跃态切换、归入已结束列表与统计分母隔离', async () => {
    const u = newUserId()
    const now = at(2026, 12, 21, 10)
    const t1 = await store.create(u, { title: '进行中任务', status: 'in_progress' })
    const t2 = await store.create(u, { title: '等待回复' })
    await store.setStatus(u, t2.id, 'waiting', undefined, now)
    const t3 = await store.create(u, { title: '放弃任务' })
    await store.setStatus(u, t3.id, 'abandoned', undefined, now)
    const t4 = await store.create(u, { title: '取消任务' })
    await store.setStatus(u, t4.id, 'cancelled', undefined, now)
    const t5 = await store.create(u, { title: '完成任务' })
    await store.setStatus(u, t5.id, 'done', undefined, now)

    const listed = await store.list(u, { includeDone: true }, now)
    expect(listed.open.map(t => `${t.title}:${t.status}`).sort()).toEqual(['等待回复:waiting', '进行中任务:in_progress'].sort())
    expect(listed.done.map(t => `${t.title}:${t.status}`).sort()).toEqual(['取消任务:cancelled', '完成任务:done', '放弃任务:abandoned'].sort())
    expect(listed.totalDone).toBe(3)

    const stats = await store.statistics(u, 7, now)
    expect(stats).toMatchObject({
      open: 2,
      inProgress: 1,
      waiting: 1,
      done: 1,
      completed: 1,
      abandoned: 1,
      cancelled: 1
    })

    // 恢复已放弃任务回到进行中
    const reopened = await store.setStatus(u, t3.id, 'in_progress', undefined, now + 1000)
    expect(reopened.task.status).toBe('in_progress')
    expect(reopened.task.completedAt).toBeNull()
  })

  it('重复任务放弃/取消支持区分 single（仅本次）与 series（终止整个系列）', async () => {
    const u = newUserId()
    const day1 = at(2026, 12, 20, 9)
    const day2 = at(2026, 12, 21, 9)
    const day3 = at(2026, 12, 22, 9)

    // 1) single 仅取消当天，不影响下一天生成
    const s1 = await store.create(u, { title: '每天背单词', dueAt: day1, recurrence: 'daily' }, day1)
    await store.setStatus(u, s1.id, 'cancelled', { scope: 'single' }, day1 + 1000)
    await store.generateScheduledOccurrences(u, day2)
    const listAfterSingle = await store.list(u, { includeDone: true }, day2)
    expect(listAfterSingle.open.filter(t => t.title === '每天背单词')).toHaveLength(1)

    // 2) series 终止整个系列，后续日期不再生成新实例
    const activeDay2 = listAfterSingle.open.find(t => t.title === '每天背单词')!
    await store.setStatus(u, activeDay2.id, 'abandoned', { scope: 'series' }, day2 + 1000)
    await store.generateScheduledOccurrences(u, day3)
    const listAfterSeries = await store.list(u, { includeDone: true }, day3)
    expect(listAfterSeries.open.filter(t => t.title === '每天背单词')).toHaveLength(0)
  })

  it('习惯打卡：取消不计入分母且不打断连击，放弃计入分母', async () => {
    const u = newUserId()
    const d1 = at(2026, 12, 19, 9)
    const d2 = at(2026, 12, 20, 9)
    const d3 = at(2026, 12, 21, 9)
    const h = await store.create(u, { title: '晨跑', kind: 'habit', dueAt: d1, recurrence: 'daily' }, d1)
    await store.complete(u, h.id, d1 + 1000)
    await store.generateScheduledOccurrences(u, d2)
    const d2Task = (await store.list(u, {}, d2)).open.find(t => t.title === '晨跑')!
    await store.setStatus(u, d2Task.id, 'cancelled', { scope: 'single' }, d2 + 1000)
    await store.generateScheduledOccurrences(u, d3)
    const d3Task = (await store.list(u, {}, d3)).open.find(t => t.title === '晨跑')!
    await store.complete(u, d3Task.id, d3 + 1000)

    const stats = await store.statistics(u, 7, d3 + 2000)
    const habit = stats.habits?.find(item => item.title === '晨跑')
    expect(habit).toBeDefined()
    expect(habit!.completed).toBe(2)
    expect(habit!.cancelled).toBe(1)
    expect(habit!.total).toBe(2)
    expect(habit!.rate).toBe(100)
    expect(habit!.streak).toBe(2)
  })
})
