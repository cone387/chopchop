import type { TaskProject, TaskRecord, TaskView } from '@chopchop/shared';
import {
  endOfDay,
  foldOverdueOccurrences,
  formatDueLabel,
  formatTaskScheduleLabel,
  getOverdueRecurringGroups,
  groupTasks,
  matchesKeyword,
  matchesSelection,
  sortTasks,
  startOfDay,
} from '../src/utils/taskHelpers';

const NOW = new Date(2026, 11, 18, 14, 0, 0).getTime(); // 2026-12-18 14:00

function makeTask(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    id: overrides.id ?? 't1',
    title: overrides.title ?? '测试任务',
    note: overrides.note ?? '',
    projectId: overrides.projectId ?? null,
    priority: overrides.priority ?? 'medium',
    status: overrides.status ?? 'open',
    dueAt: overrides.dueAt ?? null,
    remindAt: null,
    remindFiredAt: null,
    recurrence: overrides.recurrence ?? 'none',
    recurrenceAnchorAt: null,
    customFields: overrides.customFields ?? {},
    createdAt: overrides.createdAt ?? NOW - 1000,
    updatedAt: overrides.updatedAt ?? NOW - 1000,
    completedAt: null,
    ...overrides,
  };
}

const projects: TaskProject[] = [
  { id: 'p-default', name: '收件箱', isDefault: true, createdAt: NOW },
  { id: 'p-work', name: '工作', createdAt: NOW },
  { id: 'p-wish', name: '心愿单', excludeFromUnplanned: true, createdAt: NOW },
];

const views: TaskView[] = [
  {
    id: 'v-urgent',
    name: '高优今日',
    projectIds: ['p-work'],
    priorities: ['high'],
    dueRange: 'today',
    createdAt: NOW,
    updatedAt: NOW,
  },
];

describe('taskHelpers', () => {
  test('matchesSelection filters today, upcoming, unplanned (excluding wishlist), and custom views', () => {
    const todayTask = makeTask({ id: '1', dueAt: endOfDay(NOW), projectId: 'p-work', priority: 'high' });
    const upcomingTask = makeTask({ id: '2', dueAt: endOfDay(NOW + 2 * 86_400_000) });
    const unplannedTask = makeTask({ id: '3', dueAt: null, projectId: 'p-work' });
    const wishlistTask = makeTask({ id: '4', dueAt: null, projectId: 'p-wish' });

    expect(matchesSelection(todayTask, 'today', projects, views, NOW)).toBe(true);
    expect(matchesSelection(upcomingTask, 'today', projects, views, NOW)).toBe(false);
    expect(matchesSelection(upcomingTask, 'upcoming', projects, views, NOW)).toBe(true);

    expect(matchesSelection(unplannedTask, 'unplanned', projects, views, NOW)).toBe(true);
    expect(matchesSelection(wishlistTask, 'unplanned', projects, views, NOW)).toBe(false);

    expect(matchesSelection(todayTask, 'view:v-urgent', projects, views, NOW)).toBe(true);
    expect(matchesSelection(unplannedTask, 'view:v-urgent', projects, views, NOW)).toBe(false);
  });

  test('matchesKeyword searches title, note, and checklist items', () => {
    const task = makeTask({
      title: '发布 iOS 版本',
      note: '检查 APNs 证书',
      checklist: [{ id: 'c1', title: '上传 TestFlight', done: false }],
    });
    expect(matchesKeyword(task, 'ios')).toBe(true);
    expect(matchesKeyword(task, 'apns')).toBe(true);
    expect(matchesKeyword(task, 'testflight')).toBe(true);
    expect(matchesKeyword(task, 'android')).toBe(false);
  });

  test('sortTasks orders by due date and priority', () => {
    const lowSoon = makeTask({ id: 'a', priority: 'low', dueAt: NOW + 3600_000 });
    const highLater = makeTask({ id: 'b', priority: 'high', dueAt: NOW + 7200_000 });
    const noDue = makeTask({ id: 'c', priority: 'high', dueAt: null });

    expect(sortTasks([noDue, highLater, lowSoon], 'due').map(t => t.id)).toEqual(['a', 'b', 'c']);
    expect(sortTasks([lowSoon, noDue, highLater], 'priority').map(t => t.id)).toEqual(['b', 'c', 'a']);
  });

  test('groupTasks groups by priority and due date buckets', () => {
    const overdue = makeTask({ id: '1', priority: 'high', dueAt: NOW - 3600_000 });
    const today = makeTask({ id: '2', priority: 'low', dueAt: endOfDay(NOW) });
    const sections = groupTasks([overdue, today], 'due', projects, [], null, NOW);
    expect(sections.map(s => s.key)).toEqual(['overdue', 'today']);
  });

  test('getOverdueRecurringGroups groups 2+ overdue tasks in same series', () => {
    const yesterday = startOfDay(NOW) - 3600_000;
    const twoDaysAgo = yesterday - 86_400_000;
    const t1 = makeTask({ id: '1', title: '每日复盘', recurrenceSeriesId: 's1', dueAt: twoDaysAgo });
    const t2 = makeTask({ id: '2', title: '每日复盘', recurrenceSeriesId: 's1', dueAt: yesterday });
    const t3 = makeTask({ id: '3', title: '单条逾期', recurrenceSeriesId: 's2', dueAt: yesterday });

    const groups = getOverdueRecurringGroups([t1, t2, t3], NOW);
    expect(groups).toHaveLength(1);
    expect(groups[0].seriesId).toBe('s1');
    expect(groups[0].tasks.map(t => t.id)).toEqual(['1', '2']);
  });

  test('formatDueLabel formats today, tomorrow, yesterday and overdue state', () => {
    const todayRes = formatDueLabel(endOfDay(NOW), NOW);
    expect(todayRes?.text).toBe('今天');
    expect(todayRes?.isToday).toBe(true);
    expect(todayRes?.isOverdue).toBe(false);

    const overdueRes = formatDueLabel(NOW - 3600_000, NOW);
    expect(overdueRes?.isOverdue).toBe(true);
  });

  test('foldOverdueOccurrences folds >=2 overdue scheduled recurring tasks onto current or newest host', () => {
    const yesterday = startOfDay(NOW) - 3600_000;
    const twoDaysAgo = yesterday - 86_400_000;
    const todayDue = endOfDay(NOW);

    const o1 = makeTask({
      id: 'o1',
      title: '每日打卡',
      recurrence: 'daily',
      recurrenceSeriesId: 's-daily',
      dueAt: twoDaysAgo,
    });
    const o2 = makeTask({
      id: 'o2',
      title: '每日打卡',
      recurrence: 'daily',
      recurrenceSeriesId: 's-daily',
      dueAt: yesterday,
    });
    const current = makeTask({
      id: 'o3',
      title: '每日打卡',
      recurrence: 'daily',
      recurrenceSeriesId: 's-daily',
      dueAt: todayDue,
    });
    const other = makeTask({ id: 'other', title: '普通任务', dueAt: todayDue });

    // When current non-overdue occurrence is visible, attach ×2 to current and hide overdue ones
    const withCurrent = foldOverdueOccurrences([o1, o2, current, other], [o1, o2, current, other], NOW);
    expect(withCurrent.cards.map(t => t.id)).toEqual(['o3', 'other']);
    expect(withCurrent.counts.get('o3')).toBe(2);
    expect(withCurrent.series.get('s-daily')?.map(t => t.id)).toEqual(['o1', 'o2']);

    // When only overdue occurrences are visible, attach ×2 to the most recent overdue one
    const overdueOnly = foldOverdueOccurrences([o1, o2, other], [o1, o2, other], NOW);
    expect(overdueOnly.cards.map(t => t.id)).toEqual(['o2', 'other']);
    expect(overdueOnly.counts.get('o2')).toBe(2);
  });

  test('formatTaskScheduleLabel formats multi-day startAt to dueAt ranges', () => {
    const start = startOfDay(NOW) + 9 * 3600_000;
    const dueLater = endOfDay(NOW + 2 * 86_400_000);
    const range = formatTaskScheduleLabel(start, dueLater, NOW);
    expect(range?.text).toContain('今天 → ');
    expect(range?.isToday).toBe(true);
    expect(range?.isOverdue).toBe(false);

    const startOnly = formatTaskScheduleLabel(start, null, NOW);
    expect(startOnly?.text).toContain('始于 今天');
  });
});
