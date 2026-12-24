import {
  isOverdue,
  isTaskActive,
  isTaskClosed,
  PRIORITY_LABELS,
  repeatRuleFor,
  resolveDefaultTaskKind,
  resolveTaskKind,
  TASK_PRIORITY_ORDER,
  type TaskDueRange,
  type TaskProject,
  type TaskRecord,
  type TaskSelectField,
  type TaskView,
} from '@chopchop/shared';

export type TaskSelection =
  | 'today'
  | 'inbox'
  | 'upcoming'
  | 'unplanned'
  | 'all'
  | 'done'
  | `project:${string}`
  | `view:${string}`;

export type TaskSortMode = 'due' | 'priority' | 'created' | 'updated';
export type TaskGroupMode = 'none' | 'priority' | 'due' | 'project' | 'field';

export interface TaskSection {
  key: string;
  title: string;
  tasks: TaskRecord[];
}

export interface OverdueSeriesGroup {
  seriesId: string;
  title: string;
  tasks: TaskRecord[];
}

export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function endOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

export function startOfWeekMonday(ts: number): number {
  const d = new Date(ts);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function matchesDueRange(dueAt: number | null, range: TaskDueRange, now = Date.now()): boolean {
  if (range === 'any') return true;
  if (range === 'none') return dueAt == null;
  if (dueAt == null) return false;

  const todayStart = startOfDay(now);
  const todayEnd = endOfDay(now);
  const tomorrowStart = todayStart + 86_400_000;
  const tomorrowEnd = todayEnd + 86_400_000;
  const weekStart = startOfWeekMonday(now);
  const weekEnd = weekStart + 7 * 86_400_000 - 1;
  const nextWeekStart = weekEnd + 1;
  const nextWeekEnd = nextWeekStart + 7 * 86_400_000 - 1;

  switch (range) {
    case 'today':
      return dueAt >= todayStart && dueAt <= todayEnd;
    case 'tomorrow':
      return dueAt >= tomorrowStart && dueAt <= tomorrowEnd;
    case 'week':
      return dueAt >= weekStart && dueAt <= weekEnd;
    case 'nextWeek':
      return dueAt >= nextWeekStart && dueAt <= nextWeekEnd;
    case 'overdue':
      return dueAt < now;
    default:
      return true;
  }
}

export function matchesSelection(
  task: TaskRecord,
  selection: TaskSelection,
  projects: TaskProject[],
  views: TaskView[],
  now = Date.now(),
  groups: import('@chopchop/shared').TaskGroup[] = []
): boolean {
  const todayEnd = endOfDay(now);
  const defaultProject = projects.find(p => p.isDefault);
  const excludedProjectIds = new Set(
    projects
      .filter(p => p.archivedAt || resolveDefaultTaskKind(p.id, projects, groups) === 'idea')
      .map(p => p.id)
  );

  if (selection === 'done') {
    return isTaskClosed(task);
  }
  if (selection === 'all') {
    return true;
  }
  if (selection === 'today') {
    return task.dueAt != null && task.dueAt <= todayEnd;
  }
  if (selection === 'inbox') {
    return task.projectId === null || (defaultProject != null && task.projectId === defaultProject.id);
  }
  if (selection === 'upcoming') {
    return task.dueAt != null && task.dueAt > todayEnd;
  }
  if (selection === 'unplanned') {
    if (resolveTaskKind(task) === 'idea') return false;
    if (task.dueAt != null) return false;
    if (task.projectId && excludedProjectIds.has(task.projectId)) return false;
    return true;
  }
  if (selection.startsWith('project:')) {
    const projectId = selection.slice('project:'.length);
    return task.projectId === projectId;
  }
  if (selection.startsWith('view:')) {
    const viewId = selection.slice('view:'.length);
    const view = views.find(v => v.id === viewId);
    if (!view) return false;
    if (view.projectIds.length > 0 && (!task.projectId || !view.projectIds.includes(task.projectId))) {
      return false;
    }
    if (view.priorities.length > 0 && !view.priorities.includes(task.priority)) {
      return false;
    }
    return matchesDueRange(task.dueAt, view.dueRange, now);
  }
  return true;
}

export function matchesKeyword(task: TaskRecord, keyword: string): boolean {
  const q = keyword.trim().toLowerCase();
  if (!q) return true;
  if (task.title.toLowerCase().includes(q)) return true;
  if (task.note.toLowerCase().includes(q)) return true;
  if (task.checklist?.some(item => item.title.toLowerCase().includes(q))) return true;
  return false;
}

export function sortTasks(tasks: TaskRecord[], sortMode: TaskSortMode): TaskRecord[] {
  const copy = [...tasks];
  copy.sort((a, b) => {
    const aActive = isTaskActive(a);
    const bActive = isTaskActive(b);
    if (aActive !== bActive) return aActive ? -1 : 1;
    if (sortMode === 'due') {
      if (a.dueAt == null && b.dueAt != null) return 1;
      if (a.dueAt != null && b.dueAt == null) return -1;
      if (a.dueAt != null && b.dueAt != null && a.dueAt !== b.dueAt) return a.dueAt - b.dueAt;
      const p = TASK_PRIORITY_ORDER[a.priority] - TASK_PRIORITY_ORDER[b.priority];
      if (p !== 0) return p;
      return b.createdAt - a.createdAt;
    }
    if (sortMode === 'priority') {
      const p = TASK_PRIORITY_ORDER[a.priority] - TASK_PRIORITY_ORDER[b.priority];
      if (p !== 0) return p;
      if (a.dueAt == null && b.dueAt != null) return 1;
      if (a.dueAt != null && b.dueAt == null) return -1;
      if (a.dueAt != null && b.dueAt != null && a.dueAt !== b.dueAt) return a.dueAt - b.dueAt;
      return b.createdAt - a.createdAt;
    }
    if (sortMode === 'updated') {
      return b.updatedAt - a.updatedAt;
    }
    return b.createdAt - a.createdAt;
  });
  return copy;
}

export function groupTasks(
  tasks: TaskRecord[],
  groupMode: TaskGroupMode,
  projects: TaskProject[],
  fields: TaskSelectField[] = [],
  groupFieldId?: string | null,
  now = Date.now()
): TaskSection[] {
  if (groupMode === 'none') {
    return [{ key: 'all', title: '', tasks }];
  }

  if (groupMode === 'priority') {
    const order: ('high' | 'medium' | 'low')[] = ['high', 'medium', 'low'];
    return order
      .map(p => ({
        key: `priority:${p}`,
        title: `${PRIORITY_LABELS[p]}优先级`,
        tasks: tasks.filter(t => t.priority === p),
      }))
      .filter(s => s.tasks.length > 0);
  }

  if (groupMode === 'due') {
    const todayStart = startOfDay(now);
    const todayEnd = endOfDay(now);
    const tomorrowEnd = todayEnd + 86_400_000;
    const weekEnd = todayStart + 7 * 86_400_000 - 1;
    const buckets: TaskSection[] = [
      { key: 'overdue', title: '已逾期', tasks: [] },
      { key: 'today', title: '今天', tasks: [] },
      { key: 'tomorrow', title: '明天', tasks: [] },
      { key: 'week', title: '未来 7 天', tasks: [] },
      { key: 'later', title: '更晚', tasks: [] },
      { key: 'none', title: '无截止时间', tasks: [] },
    ];
    for (const t of tasks) {
      if (t.dueAt == null) buckets[5].tasks.push(t);
      else if (t.dueAt < now && isTaskActive(t)) buckets[0].tasks.push(t);
      else if (t.dueAt <= todayEnd) buckets[1].tasks.push(t);
      else if (t.dueAt <= tomorrowEnd) buckets[2].tasks.push(t);
      else if (t.dueAt <= weekEnd) buckets[3].tasks.push(t);
      else buckets[4].tasks.push(t);
    }
    return buckets.filter(b => b.tasks.length > 0);
  }

  if (groupMode === 'project') {
    const map = new Map<string, TaskSection>();
    const projectMap = new Map(projects.map(p => [p.id, p]));
    for (const t of tasks) {
      const pid = t.projectId ?? '__none__';
      const existing = map.get(pid);
      if (existing) {
        existing.tasks.push(t);
      } else {
        const proj = t.projectId ? projectMap.get(t.projectId) : null;
        map.set(pid, {
          key: `project:${pid}`,
          title: proj ? proj.name : '未分配项目',
          tasks: [t],
        });
      }
    }
    return Array.from(map.values());
  }

  if (groupMode === 'field' && groupFieldId) {
    const field = fields.find(f => f.id === groupFieldId);
    if (!field) return [{ key: 'all', title: '', tasks }];
    const sections: TaskSection[] = field.options.map(opt => ({
      key: `opt:${opt.id}`,
      title: opt.name,
      tasks: tasks.filter(t => t.customFields?.[field.id] === opt.id),
    }));
    const unset = tasks.filter(t => !t.customFields?.[field.id]);
    if (unset.length > 0) {
      sections.push({ key: 'opt:none', title: '未设置', tasks: unset });
    }
    return sections.filter(s => s.tasks.length > 0);
  }

  return [{ key: 'all', title: '', tasks }];
}

export interface FoldedOverdueResult {
  cards: TaskRecord[];
  counts: Map<string, number>;
  series: Map<string, TaskRecord[]>;
}

/**
 * Mirrors desktop `foldOverdueOccurrences`:
 * For scheduled recurring series with >= 2 overdue open occurrences, fold them
 * onto a single host card (preferring the current/earliest non-overdue open
 * occurrence, or the most recent overdue occurrence) and expose the ×N count
 * plus full overdue members for the detail modal.
 */
export function foldOverdueOccurrences(
  visible: TaskRecord[],
  open: TaskRecord[],
  now = Date.now(),
  focusedId?: string
): FoldedOverdueResult {
  const series = new Map<string, TaskRecord[]>();
  for (const task of open) {
    const id = task.recurrenceSeriesId;
    if (
      !id ||
      !isTaskActive(task) ||
      !isOverdue(task, now) ||
      repeatRuleFor(task.recurrence, task.repeatRule)?.basis !== 'scheduled'
    ) {
      continue;
    }
    const members = series.get(id);
    if (members) members.push(task);
    else series.set(id, [task]);
  }

  const hosts = new Map<string, TaskRecord>();
  const rank = (task: TaskRecord) =>
    task.id === focusedId ? 0 : isTaskClosed(task) ? 3 : isOverdue(task, now) ? 2 : 1;

  for (const task of visible) {
    const id = task.recurrenceSeriesId;
    if (
      !id ||
      (series.get(id)?.length ?? 0) < 2 ||
      repeatRuleFor(task.recurrence, task.repeatRule)?.basis !== 'scheduled'
    ) {
      continue;
    }
    const previous = hosts.get(id);
    const dateOrder = (task.dueAt ?? 0) - (previous?.dueAt ?? 0);
    if (
      !previous ||
      rank(task) < rank(previous) ||
      (rank(task) === rank(previous) && (rank(task) === 1 ? dateOrder < 0 : dateOrder > 0))
    ) {
      hosts.set(id, task);
    }
  }

  const hidden = new Set<string>();
  const counts = new Map<string, number>();
  for (const [id, host] of hosts) {
    const members = series.get(id)!;
    counts.set(host.id, members.length);
    for (const member of members) {
      if (member.id !== host.id) hidden.add(member.id);
    }
  }

  return {
    cards: visible.filter(task => !hidden.has(task.id)),
    counts,
    series,
  };
}

export function getOverdueRecurringGroups(tasks: TaskRecord[], now = Date.now()): OverdueSeriesGroup[] {
  const todayStart = startOfDay(now);
  const bySeries = new Map<string, TaskRecord[]>();
  for (const t of tasks) {
    if (!isTaskActive(t) || !t.recurrenceSeriesId || t.dueAt == null) continue;
    if (t.dueAt < todayStart) {
      const list = bySeries.get(t.recurrenceSeriesId) ?? [];
      list.push(t);
      bySeries.set(t.recurrenceSeriesId, list);
    }
  }
  const result: OverdueSeriesGroup[] = [];
  for (const [seriesId, list] of bySeries.entries()) {
    if (list.length >= 2) {
      list.sort((a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0));
      result.push({ seriesId, title: list[0].title, tasks: list });
    }
  }
  return result;
}

export function formatTaskScheduleLabel(
  startAt: number | null | undefined,
  dueAt: number | null,
  now = Date.now()
): { text: string; isOverdue: boolean; isToday: boolean } | null {
  const dueInfo = formatDueLabel(dueAt, now);
  if (startAt == null) return dueInfo;
  const startInfo = formatDueLabel(startAt, now);
  if (!startInfo) return dueInfo;
  if (!dueInfo) {
    return { text: `始于 ${startInfo.text}`, isOverdue: false, isToday: startInfo.isToday };
  }
  const sameDay = startOfDay(startAt) === startOfDay(dueAt!);
  if (sameDay) {
    return dueInfo;
  }
  const shortStart = startInfo.text.split(' ')[0];
  return {
    text: `${shortStart} → ${dueInfo.text}`,
    isOverdue: dueInfo.isOverdue,
    isToday: dueInfo.isToday || (startOfDay(startAt) <= startOfDay(now) && startOfDay(dueAt!) >= startOfDay(now)),
  };
}

export function formatDueLabel(dueAt: number | null, now = Date.now()): { text: string; isOverdue: boolean; isToday: boolean } | null {
  if (dueAt == null) return null;
  const d = new Date(dueAt);
  const todayStart = startOfDay(now);
  const todayEnd = endOfDay(now);
  const tomorrowEnd = todayEnd + 86_400_000;
  const yesterdayStart = todayStart - 86_400_000;
  const hasTime = !(d.getHours() === 23 && d.getMinutes() === 59) && !(d.getHours() === 0 && d.getMinutes() === 0);
  const timeStr = hasTime
    ? ` ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    : '';

  const isOverdue = dueAt < now;
  const isToday = dueAt >= todayStart && dueAt <= todayEnd;

  if (isToday) {
    return { text: `今天${timeStr}`, isOverdue, isToday: true };
  }
  if (dueAt > todayEnd && dueAt <= tomorrowEnd) {
    return { text: `明天${timeStr}`, isOverdue: false, isToday: false };
  }
  if (dueAt >= yesterdayStart && dueAt < todayStart) {
    return { text: `昨天${timeStr}`, isOverdue: true, isToday: false };
  }

  const nowYear = new Date(now).getFullYear();
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const datePart = d.getFullYear() === nowYear ? `${month}月${day}日` : `${d.getFullYear()}/${month}/${day}`;
  return { text: `${datePart}${timeStr}`, isOverdue, isToday: false };
}

export function selectionTitle(
  selection: TaskSelection,
  projects: TaskProject[],
  views: TaskView[]
): string {
  switch (selection) {
    case 'today':
      return '今日';
    case 'inbox':
      return '收件箱';
    case 'upcoming':
      return '即将到来';
    case 'unplanned':
      return '未规划';
    case 'all':
      return '全部任务';
    case 'done':
      return '已结束';
    default:
      if (selection.startsWith('project:')) {
        const id = selection.slice('project:'.length);
        return projects.find(p => p.id === id)?.name ?? '项目';
      }
      if (selection.startsWith('view:')) {
        const id = selection.slice('view:'.length);
        return views.find(v => v.id === id)?.name ?? '自定义视图';
      }
      return '任务';
  }
}
