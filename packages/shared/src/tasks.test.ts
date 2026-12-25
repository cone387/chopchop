import { describe, expect, test } from 'vitest'
import {
  compareTasks, isTaskActive, isTaskClosed, isUnplanned, isDueThisWeek, isDueToday, isOverdue, matchesTaskView, nextRecurrenceDueAt, normalizeTaskStatus, remindAtFromChoice, resolveDefaultTaskKind, sortTasks, TASK_PRIORITY_ORDER, TASK_STATUS_LABELS, TASK_STATUSES, validateTaskChecklist
} from './tasks'
import type { RemindChoiceId, TaskGroup, TaskProject, TaskRecord, TaskView } from './tasks'
import { matchesTaskSchedule, taskScheduleBounds } from './tasks'

const base = (patch: Partial<TaskRecord> = {}): TaskRecord => ({
  id: 't', title: '任务', note: '', projectId: null, priority: 'medium', status: 'open',
  dueAt: null, remindAt: null, remindFiredAt: null, recurrence: 'none', recurrenceAnchorAt: null,
  customFields: {}, createdAt: 1_000, updatedAt: 1_000, completedAt: null, ...patch
})

describe('remindAtFromChoice', () => {
  test('按截止时刻与提前量计算,none 或无截止返回 null', () => {
    expect(remindAtFromChoice('due', 5_000)).toBe(5_000)
    expect(remindAtFromChoice('m30', 5_000)).toBe(5_000 - 30 * 60_000)
    expect(remindAtFromChoice('none', 5_000)).toBeNull()
    expect(remindAtFromChoice('due', null)).toBeNull()
    expect(remindAtFromChoice('bogus' as RemindChoiceId, 5_000)).toBeNull()
  })
})

describe('smart view helpers', () => {
  test('过期=截止在今天零点前,今天=本日之内,互不重叠', () => {
    const now = new Date('2026-09-14T15:00:00').getTime()
    const startToday = new Date('2026-09-14T00:00:00').getTime()
    const yesterday = base({ dueAt: startToday - 1 })
    const thisMorning = base({ dueAt: startToday + 1 })
    const tonight = base({ dueAt: startToday + 23 * 3600_000 })
    const tomorrow = base({ dueAt: startToday + 25 * 3600_000 })
    expect(isOverdue(yesterday, now)).toBe(true)
    expect(isOverdue(thisMorning, now)).toBe(false)
    expect(isDueToday(thisMorning, now)).toBe(true)
    expect(isDueToday(tonight, now)).toBe(true)
    expect(isDueToday(tomorrow, now)).toBe(false)
    expect(isOverdue(base({ status: 'done', dueAt: 1 }), now)).toBe(false)
  })
  test('本周=本周一零点到周日末,以本地时区', () => {
    const now = new Date('2026-09-16T10:00:00').getTime() // 周三
    const monday = new Date('2026-09-14T00:00:00').getTime()
    const sundayNight = new Date('2026-09-20T23:00:00').getTime()
    const nextMonday = new Date('2026-09-21T00:00:00').getTime()
    expect(isDueThisWeek(base({ dueAt: monday }), now)).toBe(true)
    expect(isDueThisWeek(base({ dueAt: sundayNight }), now)).toBe(true)
    expect(isDueThisWeek(base({ dueAt: nextMonday }), now)).toBe(false)
  })
})

describe('compareTasks', () => {
  const now = new Date('2026-09-14T15:00:00').getTime()
  const startToday = new Date('2026-09-14T00:00:00').getTime()
  test('过期 > 今日 > 其他;同级按优先级、截止时刻、创建时间倒序', () => {
    const overdue = base({ id: 'a', dueAt: startToday - 1 })
    const today = base({ id: 'b', dueAt: startToday + 3600_000 })
    const future = base({ id: 'c', dueAt: startToday + 3 * 86400_000 })
    expect(compareTasks(overdue, today, now)).toBeLessThan(0)
    expect(compareTasks(today, future, now)).toBeLessThan(0)
    const high = base({ id: 'd', priority: 'high' })
    const low = base({ id: 'e', priority: 'low' })
    expect(compareTasks(high, low, now)).toBeLessThan(0)
    expect(TASK_PRIORITY_ORDER.high).toBeLessThan(TASK_PRIORITY_ORDER.medium)
    const earlier = base({ id: 'f', dueAt: 20_000 })
    const later = base({ id: 'g', dueAt: 21_000 })
    expect(compareTasks(earlier, later, now)).toBeLessThan(0)
    const noDue = base({ id: 'h', dueAt: null })
    expect(compareTasks(noDue, earlier, now)).toBeGreaterThan(0)
    const newer = base({ id: 'i', createdAt: 2_000 })
    expect(compareTasks(newer, base({ id: 'j', createdAt: 1_500 }), now)).toBeLessThan(0)
  })
})

describe('sortTasks', () => {
  const now = new Date('2026-09-15T12:00:00').getTime()
  const ids = (tasks: TaskRecord[]) => tasks.map(task => task.id)

  test('按截止时间升序,无截止排最后,同截止回退智能排序', () => {
    const noDue = base({ id: 'none' })
    const far = base({ id: 'far', dueAt: 30_000 })
    const near = base({ id: 'near', dueAt: 20_000 })
    expect(ids(sortTasks([noDue, far, near], 'due', now))).toEqual(['near', 'far', 'none'])
    const a = base({ id: 'a', dueAt: 20_000, priority: 'low' })
    const b = base({ id: 'b', dueAt: 20_000, priority: 'high' })
    expect(ids(sortTasks([a, b], 'due', now))).toEqual(['b', 'a'])
  })

  test('按优先级高到低,同级回退智能排序', () => {
    const high = base({ id: 'high', priority: 'high' })
    const low = base({ id: 'low', priority: 'low' })
    const medium = base({ id: 'medium', priority: 'medium' })
    expect(ids(sortTasks([low, high, medium], 'priority', now))).toEqual(['high', 'medium', 'low'])
  })

  test('按创建时间倒序,按标题本地化比较,smart 走 compareTasks', () => {
    const older = base({ id: 'older', createdAt: 1_000 })
    const newer = base({ id: 'newer', createdAt: 2_000 })
    expect(ids(sortTasks([older, newer], 'created', now))).toEqual(['newer', 'older'])
    const bTask = base({ id: 'b', title: '备份' })
    const aTask = base({ id: 'a', title: '安装' })
    expect(ids(sortTasks([bTask, aTask], 'title', now))).toEqual(['a', 'b'])
    const input = [base({ id: 'x' }), base({ id: 'y' })]
    expect(sortTasks(input, 'smart', now)).not.toBe(input)
  })

  test('created 和 updated 排序在时间戳相同时具有确定性顺序，不受输入数组顺序影响', () => {
    const tA = base({ id: 'a', createdAt: 5_000, updatedAt: 9_000 })
    const tB = base({ id: 'b', createdAt: 5_000, updatedAt: 9_000 })
    expect(ids(sortTasks([tB, tA], 'created', now))).toEqual(['a', 'b'])
    expect(ids(sortTasks([tA, tB], 'created', now))).toEqual(['a', 'b'])
    expect(ids(sortTasks([tB, tA], 'updated', now))).toEqual(['a', 'b'])
    expect(ids(sortTasks([tA, tB], 'updated', now))).toEqual(['a', 'b'])
  })
})

describe('nextRecurrenceDueAt', () => {
  test('handles daily, weekly and month end without overflowing the month', () => {
    const jan31 = new Date(2026, 0, 31, 9, 0).getTime()
    expect(nextRecurrenceDueAt(jan31, 'daily')).toBe(new Date(2026, 1, 1, 9, 0).getTime())
    expect(nextRecurrenceDueAt(jan31, 'weekly')).toBe(new Date(2026, 1, 7, 9, 0).getTime())
    expect(nextRecurrenceDueAt(jan31, 'monthly')).toBe(new Date(2026, 1, 28, 9, 0).getTime())
    expect(nextRecurrenceDueAt(new Date(2026, 1, 28, 9, 0).getTime(), 'monthly', jan31)).toBe(new Date(2026, 2, 31, 9, 0).getTime())
    expect(nextRecurrenceDueAt(jan31, 'none')).toBeNull()
  })

  test('notBefore 跳过已错过的周期并保持月度锚点日', () => {
    const jan31 = new Date(2026, 0, 31, 9, 0).getTime()
    const notBefore = new Date(2026, 1, 28, 9, 0).getTime()
    expect(nextRecurrenceDueAt(new Date(2026, 0, 1, 9, 0).getTime(), 'daily', undefined, notBefore)).toBe(new Date(2026, 2, 1, 9, 0).getTime())
    expect(nextRecurrenceDueAt(jan31, 'monthly', jan31, notBefore)).toBe(new Date(2026, 2, 31, 9, 0).getTime())
    expect(nextRecurrenceDueAt(jan31, 'monthly', jan31, -Infinity)).toBe(new Date(2026, 1, 28, 9, 0).getTime())
  })
})

describe('matchesTaskView', () => {
  const now = new Date('2026-09-15T12:00:00').getTime()
  const startToday = new Date('2026-09-15T00:00:00').getTime()
  const view = (patch: Partial<TaskView> = {}): TaskView => ({
    id: 'v', name: '视图', projectIds: [], priorities: [], dueRange: 'any',
    createdAt: 1, updatedAt: 1, ...patch
  })

  test('空 projectIds/priorities 表示不过滤,any 不限截止', () => {
    const task = base({ projectId: 'p1', priority: 'low', dueAt: null })
    expect(matchesTaskView(task, view(), now)).toBe(true)
  })

  test('分组随清单归属动态匹配，与清单筛选取交集，不限不限制分组', () => {
    const task = base({ projectId: 'p1' })
    const projects = [{ id: 'p1', groupId: 'g1' }, { id: 'p2', groupId: 'g2' }]
    expect(matchesTaskView(task, view({ groupId: 'g1' }), now, projects)).toBe(true)
    expect(matchesTaskView(task, view({ groupId: 'g2' }), now, projects)).toBe(false)
    expect(matchesTaskView(task, view({ groupId: 'g1', projectIds: ['p2'] }), now, projects)).toBe(false)
    expect(matchesTaskView(task, view({ groupId: null }), now, projects)).toBe(true)
    expect(matchesTaskView(task, view({ groupId: 'deleted' }), now, projects)).toBe(false)
    projects[0].groupId = 'g2'
    expect(matchesTaskView(task, view({ groupId: 'g1' }), now, projects)).toBe(false)
  })

  test('项目与优先级为 AND 组合,多值为包含匹配', () => {
    const task = base({ projectId: 'p1', priority: 'high' })
    expect(matchesTaskView(task, view({ projectIds: ['p1'], priorities: ['high', 'low'] }), now)).toBe(true)
    expect(matchesTaskView(task, view({ projectIds: ['p2'] }), now)).toBe(false)
    expect(matchesTaskView(task, view({ priorities: ['medium'] }), now)).toBe(false)
    expect(matchesTaskView(base({ projectId: null }), view({ projectIds: ['p1'] }), now)).toBe(false)
  })

  test('截止范围:今天与侧栏口径一致，不包含更早过期任务', () => {
    const overdue = base({ dueAt: startToday - 1 })
    const today = base({ dueAt: startToday + 1 })
    const noDue = base({ dueAt: null })
    expect(matchesTaskView(overdue, view({ dueRange: 'today' }), now)).toBe(false)
    expect(matchesTaskView(today, view({ dueRange: 'today' }), now)).toBe(true)
    expect(matchesTaskView(today, view({ dueRange: 'overdue' }), now)).toBe(false)
    expect(matchesTaskView(overdue, view({ dueRange: 'overdue' }), now)).toBe(true)
    expect(matchesTaskView(noDue, view({ dueRange: 'none' }), now)).toBe(true)
    expect(matchesTaskView(today, view({ dueRange: 'none' }), now)).toBe(false)
  })
})


test('待规划仅包含开始和截止都未设置的未完成任务', () => {
  expect(isUnplanned(base())).toBe(true)
  expect(isUnplanned(base({ startAt: null, dueAt: null }))).toBe(true)
  expect(isUnplanned(base({ startAt: 0 }))).toBe(false)
  expect(isUnplanned(base({ dueAt: 0 }))).toBe(false)
  expect(isUnplanned(base({ startAt: 100, dueAt: 200 }))).toBe(false)
  expect(isUnplanned(base({ status: 'done' }))).toBe(false)
})

describe('execution schedule presets', () => {
  const at = (day: number, hour = 0) => new Date(2026, 8, day, hour).getTime()
  const now = at(16, 12)

  test('next week uses the following Monday through Sunday, including year boundaries', () => {
    expect(taskScheduleBounds('nextWeek', now)).toEqual([at(21), at(28)])
    expect(taskScheduleBounds('nextWeek', new Date(2026, 11, 31).getTime())).toEqual([
      new Date(2027, 0, 4).getTime(), new Date(2027, 0, 11).getTime()
    ])
    expect(matchesTaskSchedule(base({ dueAt: at(20, 23) }), 'nextWeek', now)).toBe(false)
    expect(matchesTaskSchedule(base({ dueAt: at(21) }), 'nextWeek', now)).toBe(true)
    expect(matchesTaskSchedule(base({ startAt: at(20), dueAt: at(22) }), 'nextWeek', now)).toBe(true)
    expect(matchesTaskSchedule(base({ dueAt: at(28) }), 'nextWeek', now)).toBe(false)
    expect(matchesTaskSchedule(base({ status: 'done', completedAt: at(22) }), 'nextWeek', now)).toBe(true)
  })

  test.each([
    [undefined, null, false], [null, null, false],
    [at(15), null, true], [at(16, 23), null, true], [at(17), null, false],
    [at(15), at(17), true], [at(16, 23), at(16, 23), true],
    [at(14), at(15, 23), false], [at(17), at(18), false],
    [null, at(16), true], [undefined, at(16, 23), true],
    [null, at(15, 23), false], [null, at(17), false],
    [at(15), at(16), true]
  ])('start %s / due %s belongs to today: %s', (startAt, dueAt, expected) => {
    const task = base({ startAt, dueAt })
    expect(matchesTaskSchedule(task, 'today', now)).toBe(expected)
    if (expected) {
      expect(isOverdue(task, now)).toBe(false)
      expect(isUnplanned(task)).toBe(false)
    }
  })

  test('tomorrow uses the same four cases without changing the stored dates', () => {
    const task = base({ startAt: null, dueAt: at(17, 9) })
    expect(matchesTaskSchedule(task, 'today', now)).toBe(false)
    expect(matchesTaskSchedule(task, 'tomorrow', now)).toBe(true)
    expect(task.startAt).toBeNull()
    expect(matchesTaskSchedule(base({ startAt: at(15) }), 'tomorrow', now)).toBe(true)
    expect(matchesTaskSchedule(base({ startAt: at(15), dueAt: at(16, 23) }), 'tomorrow', now)).toBe(false)
    expect(matchesTaskSchedule(base(), 'tomorrow', now)).toBe(false)
  })

  test('week includes intersecting intervals and both endpoint days, excluding next Monday', () => {
    expect(taskScheduleBounds('week', now)).toEqual([at(14), at(21)])
    expect(taskScheduleBounds('week', at(20, 23))).toEqual([at(14), at(21)])
    for (const task of [base({ startAt: at(1) }), base({ startAt: at(1), dueAt: at(30) }), base({ dueAt: at(14) }), base({ startAt: at(20, 23) })]) {
      expect(matchesTaskSchedule(task, 'week', now)).toBe(true)
    }
    for (const task of [base(), base({ dueAt: at(13, 23) }), base({ startAt: at(21) }), base({ dueAt: at(21) })]) {
      expect(matchesTaskSchedule(task, 'week', now)).toBe(false)
    }
  })

  test('completed tasks use completion date, including late and unplanned work, and stop rolling forward', () => {
    for (const dates of [{ startAt: at(1) }, { dueAt: at(15) }, { dueAt: at(20) }, {}]) {
      const task = base({ ...dates, status: 'done', completedAt: at(16, 9) })
      expect(matchesTaskSchedule(task, 'today', now)).toBe(true)
      expect(matchesTaskSchedule(task, 'tomorrow', now)).toBe(false)
      expect(matchesTaskSchedule(task, 'today', at(17))).toBe(false)
      expect(matchesTaskSchedule(task, 'week', now)).toBe(true)
      expect(matchesTaskSchedule(task, 'week', at(21))).toBe(false)
    }
    expect(matchesTaskSchedule(base({ status: 'done', dueAt: now, completedAt: at(15, 23) }), 'today', now)).toBe(false)
    expect(matchesTaskSchedule(base({ status: 'done', completedAt: null }), 'today', now)).toBe(false)
    expect(matchesTaskSchedule(base({ status: 'done', completedAt: at(16) }), 'today', now)).toBe(true)
    expect(matchesTaskSchedule(base({ status: 'done', completedAt: at(17) }), 'today', now)).toBe(false)
  })
})

test('待规划与今天、本周互斥，今天属于本周；创建日期不决定视图', () => {
  const now = new Date(2026, 8, 16, 12).getTime()
  const noSchedule = base({ createdAt: now, startAt: null, dueAt: null })
  const dueToday = base({ dueAt: now })
  const startOnly = base({ startAt: now, dueAt: null })
  expect(isUnplanned(noSchedule)).toBe(true)
  expect(isDueToday(noSchedule, now)).toBe(false)
  expect(isDueThisWeek(noSchedule, now)).toBe(false)
  expect(isUnplanned(dueToday)).toBe(false)
  expect(isDueToday(dueToday, now)).toBe(true)
  expect(isDueThisWeek(dueToday, now)).toBe(true)
  expect(isUnplanned(startOnly)).toBe(false)
  expect(isDueToday(startOnly, now)).toBe(false)
  for (const offset of [-8, -1, 0, 1, 8]) {
    const task = base({ dueAt: now + offset * 86400_000 })
    expect(isUnplanned(task) && isDueToday(task, now)).toBe(false)
  }
})

describe('validateTaskChecklist 子项时间与提醒', () => {
  test('接受可选截止时间与提醒，缺省字段兼容旧数据', () => {
    const items = validateTaskChecklist([
      { id: 'a', title: '旧格式', done: false },
      { id: 'b', title: '带时间', done: false, dueAt: 1000, reminders: [{ at: 900, firedAt: null }] },
      { id: 'c', title: '已清空', done: false, dueAt: null, reminders: [] }
    ])
    expect(items[0]).toEqual({ id: 'a', title: '旧格式', done: false })
    expect(items[1]).toEqual({ id: 'b', title: '带时间', done: false, dueAt: 1000, reminders: [{ at: 900, firedAt: null }] })
    expect(items[2]).toEqual({ id: 'c', title: '已清空', done: false })
  })
  test('无截止时间不许带提醒；非法时间与提醒结构报错', () => {
    expect(() => validateTaskChecklist([{ id: 'a', title: 'x', done: false, reminders: [{ at: 1, firedAt: null }] }])).toThrow('子项提醒需要先设置截止时间。')
    expect(() => validateTaskChecklist([{ id: 'a', title: 'x', done: false, dueAt: NaN }])).toThrow('任务子项无效。')
    expect(() => validateTaskChecklist([{ id: 'a', title: 'x', done: false, dueAt: 1, reminders: [{ at: 'bad', firedAt: null }] }])).toThrow()
  })
})

describe('resolveDefaultTaskKind 三级默认任务类型继承', () => {
  const groups: TaskGroup[] = [
    { id: 'g-fun', name: '娱乐休闲', defaultTaskKind: 'idea' },
    { id: 'g-work', name: '工作', defaultTaskKind: null }
  ]
  const projects: TaskProject[] = [
    { id: 'p-movie', name: '想看的电影', groupId: 'g-fun', isFavorite: false, createdAt: 1 },
    { id: 'p-sport', name: '健身打卡', groupId: 'g-fun', isFavorite: false, defaultTaskKind: 'habit', createdAt: 2 },
    { id: 'p-legacy', name: '旧心愿单', groupId: 'g-work', isFavorite: false, excludeFromUnplanned: true, createdAt: 3 },
    { id: 'p-plain', name: '日常事务', groupId: 'g-work', isFavorite: false, createdAt: 4 }
  ]

  test('清单显式设置优先于分组默认，分组默认优先于全局 todo', () => {
    expect(resolveDefaultTaskKind('p-sport', projects, groups)).toBe('habit')
    expect(resolveDefaultTaskKind('p-movie', projects, groups)).toBe('idea')
    expect(resolveDefaultTaskKind('p-plain', projects, groups)).toBe('todo')
    expect(resolveDefaultTaskKind(null, projects, groups)).toBe('todo')
  })

  test('兼容旧 excludeFromUnplanned=true 清单，自动回落为 idea', () => {
    expect(resolveDefaultTaskKind('p-legacy', projects, groups)).toBe('idea')
  })
})

describe('task status lifecycle helpers (6-state slim model)', () => {
  test('classifies active vs closed statuses accurately', () => {
    expect(TASK_STATUSES).toEqual(['open', 'in_progress', 'waiting', 'done', 'abandoned', 'cancelled'])
    expect(TASK_STATUS_LABELS.abandoned).toBe('已放弃')
    expect(TASK_STATUS_LABELS.cancelled).toBe('已取消')
    expect(isTaskActive(base({ status: 'open' }))).toBe(true)
    expect(isTaskActive(base({ status: 'in_progress' }))).toBe(true)
    expect(isTaskActive(base({ status: 'waiting' }))).toBe(true)
    expect(isTaskActive(base({ status: 'done' }))).toBe(false)
    expect(isTaskClosed(base({ status: 'done' }))).toBe(true)
    expect(isTaskClosed(base({ status: 'abandoned' }))).toBe(true)
    expect(isTaskClosed(base({ status: 'cancelled' }))).toBe(true)
    expect(normalizeTaskStatus('waiting')).toBe('waiting')
    expect(normalizeTaskStatus('unknown')).toBe('open')
  })

  test('overdue, unplanned, and schedule matching respect active and closed families', () => {
    const now = new Date('2026-09-14T15:00:00').getTime()
    const yesterday = new Date('2026-09-13T18:00:00').getTime()
    const todayNoon = new Date('2026-09-14T12:00:00').getTime()

    expect(isOverdue(base({ status: 'in_progress', dueAt: yesterday }), now)).toBe(true)
    expect(isOverdue(base({ status: 'waiting', dueAt: yesterday }), now)).toBe(true)
    expect(isOverdue(base({ status: 'abandoned', dueAt: yesterday }), now)).toBe(false)
    expect(isOverdue(base({ status: 'cancelled', dueAt: yesterday }), now)).toBe(false)

    expect(isUnplanned(base({ status: 'in_progress' }))).toBe(true)
    expect(isUnplanned(base({ status: 'waiting' }))).toBe(true)
    expect(isUnplanned(base({ status: 'abandoned' }))).toBe(false)
    expect(isUnplanned(base({ status: 'cancelled' }))).toBe(false)

    expect(matchesTaskSchedule(base({ status: 'abandoned', completedAt: todayNoon }), 'today', now)).toBe(true)
    expect(matchesTaskSchedule(base({ status: 'cancelled', completedAt: todayNoon }), 'today', now)).toBe(true)
    expect(matchesTaskSchedule(base({ status: 'abandoned', completedAt: yesterday }), 'today', now)).toBe(false)
  })
})
