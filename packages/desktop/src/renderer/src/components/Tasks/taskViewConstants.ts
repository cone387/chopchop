import type { TaskDueRange, TaskPriority, TaskSortMode, TaskView } from '@chopchop/shared'
import type { IconName } from './TaskIcon'
import type { TaskSelection as Selection, SmartTaskView as SmartView } from './taskData'

export const SMART_VIEWS: { id: SmartView; label: string }[] = [
  { id: 'today', label: '今天' },
  { id: 'week', label: '本周' },
  { id: 'unplanned', label: '待规划' },
  { id: 'all', label: '全部' },
  { id: 'overdue', label: '过期' },
  { id: 'stats', label: '数据统计' },
  { id: 'done', label: '已完成' }
]

export const SMART_ICONS: Record<SmartView, IconName> = { today: 'today', tomorrow: 'today', week: 'week', nextWeek: 'week', overdue: 'clock', unplanned: 'unplanned', all: 'all', done: 'done', stats: 'chart' }

export const SMART_DESCRIPTIONS: Record<SmartView, string> = {
  today: '执行时间覆盖今天的未完成任务，以及今天完成的任务；不包含更早的过期任务。',
  tomorrow: '执行时间覆盖明天的未完成任务，按优先级提前安排。',
  week: '执行时间与本周一至周日相交的未完成任务，以及本周完成的任务。',
  nextWeek: '执行时间与下周一至周日相交的未完成任务，提前安排下一周。',
  unplanned: '开始和截止时间都未设置的任务；安排任一时间后会移出这里。',
  all: '汇总所有清单的任务，默认显示未完成任务。',
  overdue: '截止日期早于今天的任务。',
  stats: '汇总任务完成趋势、优先级结构与各清单待办分布。',
  done: '已完成任务保留原有清单与时间安排，可以随时恢复。'
}

export interface ViewDraft {
  sortMode?: TaskSortMode
  statusFilter?: 'open' | 'done' | 'all'
  groupId: string | null
  id: string
  name: string
  projectIds: string[]
  priorities: TaskPriority[]
  dueRange: TaskDueRange
}

export interface NavEntry { key: Selection; label: string; icon: IconName; custom?: TaskView }

export const emptyViewDraft: ViewDraft = { groupId: null, id: '', name: '', projectIds: [], priorities: [], dueRange: 'any' }

export const TASK_SELECTION_KEY = 'chopchop:task-selection'

/** Restores the last navigation selection, mapping transient periods back to their parent view. */
export function readInitialSelection(): Selection {
  try {
    const last = localStorage.getItem(TASK_SELECTION_KEY) ?? ''
    if (last === 'tomorrow') return 'today'
    if (last === 'nextWeek') return 'week'
    return SMART_VIEWS.some(view => view.id === last) || /^(project|view):.+$/.test(last) ? last as Selection : 'today'
  } catch { return 'today' }
}
