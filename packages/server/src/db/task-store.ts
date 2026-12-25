import type { Pool, PoolClient } from 'pg'
import { randomUUID } from 'node:crypto'
import {
  TASK_KINDS,
  TASK_RECURRENCES,
  DUE_RANGE_LABELS,
  isTaskActiveStatus,
  isTaskClosedStatus,
  normalizeTaskStatus,
  resolveDefaultTaskKind,
  resolveTaskKind,
  dashboardDays,
  isOverdue,
  isSubDayFrequency,
  matchesTaskKeyword,
  matchesTaskSchedule,
  matchesTaskView,
  nextTaskOccurrence,
  nextUnfiredReminderAt,
  normalizeColorId,
  normalizeIconId,
  parseImportedRepeatRule,
  remindersFiredSummary,
  repeatRuleFor,
  taskScheduleBounds,
  validateReminders,
  validateReminderTimes,
  validateRepeatRule,
  validateTaskChecklist,
  validateTaskSource,
  type DashboardRange,
  type HabitDayStatus,
  type HabitSeriesStat,
  type TaskActiveStatus,
  type TaskChecklistItem,
  type TaskCreateInput,
  type TaskDeleteMode,
  type TaskDueRange,
  type TaskFieldOption,
  type TaskGroup,
  type TaskKind,
  type TaskGroupingQuery,
  type TaskListOptions,
  type TaskListResult,
  type TaskPriority,
  type TaskProject,
  type TaskRecord,
  type TaskRecurrence,
  type TaskReminder,
  type TaskRepeatRule,
  type TaskSelectField,
  type TaskSelectFieldInput,
  type TaskSelectFieldUpdateInput,
  type TaskStatistics,
  type TaskStatus,
  type TaskStatusChangeOptions,
  type TaskStatusScope,
  type TaskTrashEntry,
  type TaskUISettings,
  type TaskUpdateInput,
  type TaskView,
  type TaskViewInput
} from '@chopchop/shared'

export interface ClaimedReminder {
  task: TaskRecord
  itemId?: string
  itemTitle?: string
  reminderAt: number
}

export interface TaskBackup {
  format: 'chouyu-tasks' | 'chopchop-tasks'
  version: 1
  schemaVersion: number
  createdAt: number
  settings: TaskUISettings
  tables: {
    task_groups: Record<string, string | number | null>[]
    task_projects: Record<string, string | number | null>[]
    task_fields: Record<string, string | number | null>[]
    task_views: Record<string, string | number | null>[]
    tasks: Record<string, string | number | null>[]
    task_trash: Record<string, string | number | null>[]
  }
}

const SCHEMA_VERSION = 14
const PRIORITIES: TaskPriority[] = ['high', 'medium', 'low']
const RECURRENCES: TaskRecurrence[] = TASK_RECURRENCES
const DUE_RANGES = Object.keys(DUE_RANGE_LABELS) as TaskDueRange[]
const MAX_OCCURRENCES_PER_PASS = 30
const ACTIVE_STATUS_SQL = `('open', 'in_progress', 'waiting')`
const CLOSED_STATUS_SQL = `('done', 'abandoned', 'cancelled')`

const assertStatus = (status: unknown): TaskStatus => {
  if (typeof status === 'string' && (isTaskActiveStatus(status) || isTaskClosedStatus(status))) {
    return status
  }
  throw new Error('任务状态无效。')
}

const assertActiveStatus = (status: unknown): TaskActiveStatus => {
  if (status === undefined || status === null) return 'open'
  if (typeof status === 'string' && isTaskActiveStatus(status)) return status
  throw new Error('任务初始状态无效。')
}

const toNum = (v: unknown): number | null => {
  if (v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const assertTitle = (title: unknown): string => {
  const value = typeof title === 'string' ? title.trim() : ''
  if (!value) throw new Error('任务标题不能为空。')
  if (value.length > 200) throw new Error('任务标题过长。')
  return value
}

const assertProjectName = (name: unknown): string => {
  const value = typeof name === 'string' ? name.trim() : ''
  if (!value) throw new Error('项目名称不能为空。')
  if (value.length > 100) throw new Error('项目名称过长。')
  return value
}

const assertGroupName = (name: unknown): string => {
  const value = typeof name === 'string' ? name.trim() : ''
  if (!value) throw new Error('分组名称不能为空。')
  if (value.length > 100) throw new Error('分组名称过长。')
  return value
}

const assertPriority = (priority: unknown): TaskPriority => {
  if (priority === undefined) return 'medium'
  if (typeof priority === 'string' && PRIORITIES.includes(priority as TaskPriority)) return priority as TaskPriority
  throw new Error('优先级无效。')
}

const assertRecurrence = (recurrence: unknown): TaskRecurrence => {
  if (recurrence === undefined) return 'none'
  if (typeof recurrence === 'string' && RECURRENCES.includes(recurrence as TaskRecurrence)) return recurrence as TaskRecurrence
  throw new Error('重复规则无效。')
}

const assertKind = (kind: unknown): TaskKind | null => {
  if (kind === undefined || kind === null || kind === '') return null
  if (typeof kind === 'string' && TASK_KINDS.includes(kind as TaskKind)) return kind as TaskKind
  throw new Error('任务类型无效。')
}

function endOfLocalDay(ts: number): number {
  const d = new Date(ts)
  d.setHours(23, 59, 0, 0)
  return d.getTime()
}

const assertViewName = (name: unknown): string => {
  const value = typeof name === 'string' ? name.trim() : ''
  if (!value) throw new Error('视图名称不能为空。')
  if (value.length > 50) throw new Error('视图名称过长。')
  return value
}

const assertFieldName = (name: unknown): string => {
  const value = typeof name === 'string' ? name.trim() : ''
  if (!value) throw new Error('字段名称不能为空。')
  if (value.length > 50) throw new Error('字段名称过长。')
  return value
}

const assertViewGroupId = (value: unknown): string | null => {
  if (value == null || value === '') return null
  if (typeof value !== 'string' || !value.trim() || value.length > 200) throw new Error('视图分组无效。')
  return value
}

const assertIdList = (value: unknown): string[] => {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) throw new Error('项目选择无效。')
  return [...new Set(value)]
}

const assertPriorityList = (value: unknown): TaskPriority[] => {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.some(item => !PRIORITIES.includes(item as TaskPriority))) throw new Error('优先级筛选无效。')
  return [...new Set(value as TaskPriority[])]
}

const assertDueRange = (value: unknown): TaskDueRange => {
  if (value === undefined || value === null) return 'any'
  if (typeof value === 'string' && DUE_RANGES.includes(value as TaskDueRange)) return value as TaskDueRange
  throw new Error('截止范围无效。')
}

const assertTimestamp = (value: unknown, label: string): number | null => {
  if (value === undefined || value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${label}无效。`)
  return Math.round(value)
}

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

interface RawTaskRow {
  user_id: string
  id: string
  kind?: string | null
  title: string
  note: string | null
  project_id: string | null
  priority: string
  status: string
  start_at: string | number | null
  due_at: string | number | null
  remind_at: string | number | null
  remind_fired_at: string | number | null
  next_remind_at: string | number | null
  recurrence: string
  repeat_rule: string | null
  recurrence_series_id: string | null
  recurrence_index: number
  recurrence_anchor_at: string | number | null
  recurrence_generated_at: string | number | null
  reminders: string
  checklist: string
  source: string | null
  custom_fields: string
  created_at: string | number
  updated_at: string | number
  completed_at: string | number | null
}

function rowToTask(row: RawTaskRow): TaskRecord {
  const reminders = parseJsonSafe<TaskReminder[]>(row.reminders, [])
  const checklist = parseJsonSafe<TaskChecklistItem[]>(row.checklist, [])
  const repeatRule = row.repeat_rule ? parseJsonSafe<TaskRepeatRule | null>(row.repeat_rule, null) : null
  const customFields = parseJsonSafe<Record<string, string>>(row.custom_fields, {})
  const source = row.source ? parseJsonSafe(row.source, null) : null
  const recurrence = row.recurrence as TaskRecurrence
  const explicitKind = row.kind && TASK_KINDS.includes(row.kind as TaskKind) ? (row.kind as TaskKind) : undefined
  const kind = resolveTaskKind({ kind: explicitKind, recurrence, repeatRule })
  return {
    id: row.id,
    kind,
    title: row.title,
    note: row.note ?? '',
    projectId: row.project_id,
    priority: row.priority as TaskPriority,
    status: normalizeTaskStatus(row.status),
    startAt: toNum(row.start_at),
    dueAt: toNum(row.due_at),
    remindAt: toNum(row.remind_at),
    remindFiredAt: toNum(row.remind_fired_at),
    recurrence: row.recurrence as TaskRecurrence,
    repeatRule,
    ...(row.recurrence_series_id ? { recurrenceSeriesId: row.recurrence_series_id } : {}),
    recurrenceIndex: Number(row.recurrence_index || 1),
    reminders,
    checklist,
    source,
    recurrenceAnchorAt: toNum(row.recurrence_anchor_at),
    customFields,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    completedAt: toNum(row.completed_at)
  }
}

function startOfLocalDay(at: number): number {
  const d = new Date(at)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

function buildRemindersForSave(
  inputTimes: number[] | undefined,
  legacyRemindAt: number | null | undefined,
  existing: TaskReminder[]
): TaskReminder[] {
  if (inputTimes !== undefined) {
    const times = validateReminderTimes(inputTimes)
    const prevByAt = new Map(existing.map(r => [r.at, r.firedAt]))
    return times.map(at => ({ at, firedAt: prevByAt.get(at) ?? null }))
  }
  if (legacyRemindAt !== undefined) {
    if (legacyRemindAt === null) return []
    const at = assertTimestamp(legacyRemindAt, '提醒时间')
    if (at === null) return []
    const prev = existing.find(r => r.at === at)
    return [{ at, firedAt: prev?.firedAt ?? null }]
  }
  return existing
}

function computeDoneGroupKey(task: TaskRecord, grouping: TaskGroupingQuery, now: number, weekPeriod: 'week' | 'nextWeek'): string {
  const day = (offset: number) => {
    const d = new Date(now)
    d.setHours(0, 0, 0, 0)
    d.setDate(d.getDate() + offset)
    return d.getTime()
  }
  switch (grouping.mode) {
    case 'priority': return task.priority
    case 'project': return task.projectId ?? ''
    case 'status': return task.status
    case 'overdue': return 'other'
    case 'field': return grouping.fieldId ? (task.customFields[grouping.fieldId] ?? '') : ''
    case 'custom': {
      const found = grouping.groups?.find(g => g.taskIds.includes(task.id))
      return found ? found.id : ''
    }
    case 'due':
      if (task.dueAt == null) return 'none'
      if (task.dueAt < day(0)) return 'past'
      if (task.dueAt < day(1)) return 'today'
      if (task.dueAt < day(2)) return 'tomorrow'
      return 'later'
    case 'completed':
      if (task.completedAt == null) return 'other'
      if (task.completedAt >= day(0) && task.completedAt < day(1)) return 'today'
      if (task.completedAt >= day(-1) && task.completedAt < day(0)) return 'yesterday'
      if (task.completedAt >= day(-6) && task.completedAt < day(-1)) return 'recent'
      return 'earlier'
    case 'week': {
      const [start, end] = taskScheduleBounds(weekPeriod, now)
      if (task.completedAt != null && task.completedAt >= start && task.completedAt < end) {
        const d = new Date(task.completedAt)
        return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
      }
      return 'other'
    }
    default: return ''
  }
}

export class PostgresTaskStore {
  private readonly onboardedUsers = new Set<string>()
  constructor(private readonly pool: Pool) {}

  async ensureOnboarding(userId: string, now = Date.now()): Promise<boolean> {
    if (this.onboardedUsers.has(userId)) return false
    const seeded = await this.withTx(async client => {
      const claim = await client.query(
        `INSERT INTO user_onboarding (user_id, seeded_at) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING RETURNING user_id`,
        [userId, now]
      )
      if (!claim.rowCount) return false

      // Skip seeding for existing accounts that already have tasks, projects, or trash
      const existing = await client.query(
        `SELECT 1 FROM tasks WHERE user_id = $1
         UNION ALL SELECT 1 FROM task_projects WHERE user_id = $1
         UNION ALL SELECT 1 FROM task_trash WHERE user_id = $1
         LIMIT 1`,
        [userId]
      )
      if (existing.rowCount) return false

      const groupId = randomUUID()
      const projectId = randomUUID()
      await client.query(
        `INSERT INTO task_groups (user_id, id, name, icon, color, created_at) VALUES ($1, $2, $3, $4, $5, $6)`,
        [userId, groupId, '我的清单', 'folder', null, now]
      )
      await client.query(
        `INSERT INTO task_projects (user_id, id, name, group_id, is_favorite, exclude_from_unplanned, icon, color, archived_at, created_at)
         VALUES ($1, $2, $3, $4, 0, 0, $5, $6, NULL, $7)`,
        [userId, projectId, '默认清单', groupId, 'inbox', null, now]
      )

      const todayAt = (hour: number) => {
        const d = new Date(now)
        d.setHours(hour, 0, 0, 0)
        return d.getTime()
      }

      const samples: Array<{
        title: string
        note: string
        priority: TaskPriority
        dueAt: number
        checklist: TaskChecklistItem[]
        createdAt: number
      }> = [
        {
          title: '试试在顶部输入框随手记一条任务',
          note: '直接输入自然语言回车，例如「明天下午3点开周会 高优 提前半小时提醒」，ChopChop 会自动识别时间、提醒与优先级。',
          priority: 'high',
          dueAt: todayAt(18),
          checklist: [
            { id: randomUUID(), title: '在顶部输入框输入一句话并按回车', done: false, dueAt: null, reminders: [] },
            { id: randomUUID(), title: '点击右侧「展开详情」可补充更多字段', done: false, dueAt: null, reminders: [] }
          ],
          createdAt: now + 3
        },
        {
          title: '体验核心功能：到期持续提醒',
          note: '为任务设置提醒时间后，到期未处理会持续通过通知与托盘提醒你；点击右上角铃铛可随时延后、调整间隔或标记完成。',
          priority: 'medium',
          dueAt: todayAt(20),
          checklist: [],
          createdAt: now + 2
        },
        {
          title: '按 Ctrl/⌘+K 全局秒搜，勾选完成体验今日清零',
          note: '按 Ctrl+K（macOS 为 ⌘K）可随时搜索任意待办、清单或已完成记录；支持在设置中自定义全局快速新建任务快捷键。把这 3 条引导任务都勾选完成，看看今日清零效果吧！',
          priority: 'low',
          dueAt: todayAt(21),
          checklist: [],
          createdAt: now + 1
        }
      ]

      for (const s of samples) {
        await client.query(
          `INSERT INTO tasks (
            user_id, id, title, note, project_id, priority, status,
            start_at, due_at, remind_at, remind_fired_at, next_remind_at,
            recurrence, repeat_rule, recurrence_series_id, recurrence_index, recurrence_anchor_at, recurrence_generated_at,
            reminders, checklist, source, custom_fields, created_at, updated_at, completed_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, 'open',
            NULL, $7, NULL, NULL, NULL,
            'none', NULL, NULL, 1, $7, NULL,
            '[]', $8, NULL, '{}', $9, $9, NULL
          )`,
          [userId, randomUUID(), s.title, s.note, projectId, s.priority, s.dueAt, JSON.stringify(s.checklist), s.createdAt]
        )
      }
      return true
    })
    this.onboardedUsers.add(userId)
    return seeded
  }

  private async withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const result = await fn(client)
      await client.query('COMMIT')
      return result
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {})
      throw err
    } finally {
      client.release()
    }
  }

  async listActiveUsers(): Promise<string[]> {
    // Users with active work, plus users whose recurring series head is waiting to roll forward (it may already be done).
    const res = await this.pool.query<{ user_id: string }>(
      `SELECT DISTINCT user_id FROM tasks
       WHERE status IN ${ACTIVE_STATUS_SQL}
          OR (recurrence <> 'none' AND recurrence_generated_at IS NULL AND due_at IS NOT NULL)`
    )
    return res.rows.map(r => r.user_id)
  }

  /**
   * Targeted scheduler query: only returns users with due unfired reminders OR an active recurring head,
   * avoiding full-table scans over idle users who have open tasks without reminders or recurrence.
   */
  async listUsersWithDueWork(now = Date.now()): Promise<string[]> {
    const todayStart = startOfLocalDay(now)
    const res = await this.pool.query<{ user_id: string }>(
      `SELECT DISTINCT user_id FROM tasks
       WHERE (status IN ${ACTIVE_STATUS_SQL} AND next_remind_at IS NOT NULL AND next_remind_at <= $1)
          OR (recurrence <> 'none' AND recurrence_generated_at IS NULL AND due_at IS NOT NULL)
          OR (status IN ${ACTIVE_STATUS_SQL} AND recurrence <> 'none' AND due_at IS NOT NULL AND due_at < $2 AND repeat_rule IS NOT NULL AND (repeat_rule::jsonb ->> 'missPolicy') = 'expire')`,
      [now, todayStart]
    )
    return res.rows.map(r => r.user_id)
  }

  /** Permanently deletes every piece of data belonging to a user across all tables in a single transaction. */
  async deleteAllUserData(userId: string): Promise<void> {
    await this.withTx(async client => {
      await client.query(`DELETE FROM persistent_reminders WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM push_devices WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM device_tokens WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM auth_exchange_codes WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM user_ui_settings WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM user_onboarding WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM task_trash WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM tasks WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM task_views WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM task_fields WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM task_projects WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM task_groups WHERE user_id = $1`, [userId])
    })
    this.onboardedUsers.delete(userId)
  }

  async list(userId: string, options: TaskListOptions = {}, now = Date.now()): Promise<TaskListResult> {
    const includeArchived = Boolean(options.includeArchived)
    const includeDone = Boolean(options.includeDone)
    const doneLimit = Math.max(0, Math.min(2000, options.doneLimit ?? 50))

    const archivedClause = includeArchived
      ? ''
      : `AND (t.project_id IS NULL OR NOT EXISTS (SELECT 1 FROM task_projects p WHERE p.user_id = t.user_id AND p.id = t.project_id AND p.archived_at IS NOT NULL))`

    const openRes = await this.pool.query<RawTaskRow>(
      `SELECT t.* FROM tasks t WHERE t.user_id = $1 AND t.status IN ${ACTIVE_STATUS_SQL} ${archivedClause} ORDER BY t.created_at DESC`,
      [userId]
    )
    const open = openRes.rows.map(rowToTask)

    const totalDoneRes = await this.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM tasks t WHERE t.user_id = $1 AND t.status IN ${CLOSED_STATUS_SQL} ${archivedClause}`,
      [userId]
    )
    const totalDone = Number(totalDoneRes.rows[0]?.count ?? 0)

    if (!includeDone) {
      return {
        open,
        done: [],
        totalDone,
        matchedDone: 0,
        doneViewCounts: {},
        doneGroupCounts: {},
        quarantinedAt: null
      }
    }

    const doneRes = await this.pool.query<RawTaskRow>(
      `SELECT t.* FROM tasks t WHERE t.user_id = $1 AND t.status IN ${CLOSED_STATUS_SQL} ${archivedClause} ORDER BY t.completed_at DESC NULLS LAST, t.updated_at DESC`,
      [userId]
    )
    const allDone = doneRes.rows.map(rowToTask)

    const [views, projects, groups] = await Promise.all([this.views(userId), this.projects(userId), this.groups(userId)])
    const excludedProjectIds = new Set(
      projects.filter(p => resolveDefaultTaskKind(p.id, projects, groups) === 'idea').map(p => p.id)
    )
    const sel = options.doneSelection ?? 'all'
    const activeView = sel.startsWith('view:') ? views.find(v => v.id === sel.slice(5)) : undefined

    const filtered = allDone.filter(task => {
      if (options.doneQuery && !matchesTaskKeyword(task, options.doneQuery)) return false
      if (activeView) {
        if (!matchesTaskView(task, activeView, now)) return false
      } else {
        if (sel === 'today' || sel === 'week' || sel === 'nextWeek') {
          if (!matchesTaskSchedule(task, sel, now)) return false
        } else if (sel === 'unplanned') {
          if (task.startAt != null || task.dueAt != null) return false
          if (task.projectId && excludedProjectIds.has(task.projectId)) return false
        } else if (sel === 'overdue') {
          if (!isOverdue(task, now)) return false
        } else if (sel.startsWith('project:')) {
          const pid = sel.slice(8)
          if (pid === 'inbox' ? task.projectId !== null : task.projectId !== pid) return false
        }
        if (options.donePriorities?.length && !options.donePriorities.includes(task.priority)) return false
        if (options.doneProjectIds?.length) {
          const key = task.projectId ?? 'inbox'
          if (!options.doneProjectIds.includes(key)) return false
        }
        if (options.doneDueRange && options.doneDueRange !== 'any') {
          const fakeView: TaskView = {
            id: '', name: '', projectIds: [], priorities: [], dueRange: options.doneDueRange, createdAt: 0, updatedAt: 0
          }
          if (!matchesTaskView(task, fakeView, now)) return false
        }
      }
      return true
    })

    const doneGroupCounts: Record<string, number> = {}
    if (options.doneGrouping) {
      const weekPeriod = sel === 'nextWeek' ? 'nextWeek' : 'week'
      for (const task of filtered) {
        const key = computeDoneGroupKey(task, options.doneGrouping, now, weekPeriod)
        doneGroupCounts[key] = (doneGroupCounts[key] ?? 0) + 1
      }
    }

    return {
      open,
      done: filtered.slice(0, doneLimit),
      totalDone,
      matchedDone: filtered.length,
      doneViewCounts: {},
      doneGroupCounts,
      quarantinedAt: null
    }
  }

  async todayCount(userId: string, now = Date.now()): Promise<number> {
    const res = await this.list(userId, { includeDone: false }, now)
    return res.open.filter(t => matchesTaskSchedule(t, 'today', now) || isOverdue(t, now)).length
  }

  async statistics(userId: string, range: DashboardRange, now = Date.now()): Promise<TaskStatistics> {
    const days = dashboardDays(range, now)
    const from = days[0].from
    const to = days[days.length - 1].to
    const streakFrom = from - 60 * 86_400_000

    const [statusCountsRes, completedRes, closedInRangeRes, habitSeriesRes] = await Promise.all([
      this.pool.query<{ status: string; count: string }>(
        `SELECT status, COUNT(*)::text AS count FROM tasks WHERE user_id = $1 GROUP BY status`,
        [userId]
      ),
      this.pool.query<{ completed_at: string }>(
        `SELECT completed_at FROM tasks WHERE user_id = $1 AND status = 'done' AND completed_at >= $2 AND completed_at < $3`,
        [userId, from, to]
      ),
      this.pool.query<{ status: string; count: string }>(
        `SELECT status, COUNT(*)::text AS count FROM tasks
         WHERE user_id = $1 AND status IN ('abandoned', 'cancelled') AND completed_at >= $2 AND completed_at < $3
         GROUP BY status`,
        [userId, from, to]
      ),
      this.pool.query<{
        recurrence_series_id: string
        title: string
        project_id: string | null
        status: string
        due_at: string | null
        completed_at: string | null
      }>(
        `SELECT t.recurrence_series_id, t.title, t.project_id, t.status, t.due_at, t.completed_at
         FROM tasks t
         WHERE t.user_id = $1
           AND t.recurrence_series_id IS NOT NULL
           AND t.recurrence_series_id IN (
             SELECT DISTINCT recurrence_series_id FROM tasks
             WHERE user_id = $1
               AND recurrence_series_id IS NOT NULL
               AND (
                 status = 'missed'
                 OR (repeat_rule IS NOT NULL AND (repeat_rule::jsonb ->> 'missPolicy') = 'expire')
               )
           )
           AND (
             (t.due_at IS NOT NULL AND t.due_at >= $2 AND t.due_at < $3)
             OR (t.completed_at IS NOT NULL AND t.completed_at >= $2 AND t.completed_at < $3)
           )
         ORDER BY COALESCE(t.due_at, t.completed_at) DESC`,
        [userId, streakFrom, to]
      )
    ])

    const statusCounts = new Map<string, number>()
    for (const r of statusCountsRes.rows) statusCounts.set(r.status, Number(r.count ?? 0))
    const openTotal = (statusCounts.get('open') ?? 0) + (statusCounts.get('in_progress') ?? 0) + (statusCounts.get('waiting') ?? 0)
    const inProgressTotal = statusCounts.get('in_progress') ?? 0
    const waitingTotal = statusCounts.get('waiting') ?? 0
    const doneTotal = statusCounts.get('done') ?? 0

    let abandonedInRange = 0
    let cancelledInRange = 0
    for (const r of closedInRangeRes.rows) {
      if (r.status === 'abandoned') abandonedInRange = Number(r.count ?? 0)
      else if (r.status === 'cancelled') cancelledInRange = Number(r.count ?? 0)
    }

    const counts = new Map<string, number>(days.map(d => [d.date, 0]))
    for (const row of completedRes.rows) {
      const ts = Number(row.completed_at)
      const day = days.find(d => ts >= d.from && ts < d.to)
      if (day) counts.set(day.date, (counts.get(day.date) ?? 0) + 1)
    }

    // Aggregate habit series stats (completion rate, streak, daily check-in grid)
    const todayStart = startOfLocalDay(now)
    const seriesMap = new Map<string, {
      title: string
      projectId: string | null
      dayStatus: Map<string, HabitDayStatus>
      allDoneDays: Set<string>
      allCancelledDays: Set<string>
    }>()
    let totalMissedInRange = 0

    const dayKeyForTs = (ts: number): string => {
      const d = new Date(ts)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }

    const habitStatusRank: Record<HabitDayStatus, number> = {
      none: 0,
      missed: 1,
      abandoned: 2,
      cancelled: 3,
      open: 4,
      done: 5
    }

    for (const row of habitSeriesRes.rows) {
      const sid = row.recurrence_series_id
      let entry = seriesMap.get(sid)
      if (!entry) {
        entry = {
          title: row.title,
          projectId: row.project_id,
          dayStatus: new Map<string, HabitDayStatus>(),
          allDoneDays: new Set<string>(),
          allCancelledDays: new Set<string>()
        }
        seriesMap.set(sid, entry)
      }
      const refTs = row.due_at != null ? Number(row.due_at) : row.completed_at != null ? Number(row.completed_at) : null
      if (refTs == null) continue
      const key = dayKeyForTs(refTs)
      const mappedStatus: HabitDayStatus =
        row.status === 'done' ? 'done'
          : row.status === 'cancelled' ? 'cancelled'
            : row.status === 'abandoned' ? 'abandoned'
              : row.status === 'missed' ? 'missed'
                : isTaskActiveStatus(row.status) ? 'open' : 'none'

      if (mappedStatus === 'done') entry.allDoneDays.add(key)
      else if (mappedStatus === 'cancelled') entry.allCancelledDays.add(key)

      if (refTs >= from && refTs < to && mappedStatus !== 'none') {
        const prev = entry.dayStatus.get(key) ?? 'none'
        if (habitStatusRank[mappedStatus] > habitStatusRank[prev]) {
          entry.dayStatus.set(key, mappedStatus)
        }
      }
    }

    const habits: HabitSeriesStat[] = []
    for (const [seriesId, entry] of seriesMap.entries()) {
      let completed = 0
      let missed = 0
      let abandoned = 0
      let cancelled = 0
      const habitDays = days.map(d => {
        const status: HabitDayStatus = entry.dayStatus.get(d.date) ?? 'none'
        if (status === 'done') completed += 1
        else if (status === 'missed') missed += 1
        else if (status === 'abandoned') abandoned += 1
        else if (status === 'cancelled') cancelled += 1
        return { date: d.date, status }
      })
      totalMissedInRange += missed
      // Cancelled occurrences (e.g. rest/leave day) are excluded from the completion-rate denominator.
      const total = completed + missed + abandoned
      const rate = total > 0 ? Math.round((completed / total) * 100) : 0

      // Streak: consecutive done days ending today (or yesterday if today not yet done);
      // cancelled days act as neutral rest days and do not break the streak.
      let streak = 0
      const todayKey = dayKeyForTs(todayStart)
      let cursor = (entry.allDoneDays.has(todayKey) || entry.allCancelledDays.has(todayKey))
        ? todayStart
        : todayStart - 86_400_000
      for (let i = 0; i < 65; i++) {
        const k = dayKeyForTs(cursor)
        if (entry.allDoneDays.has(k)) {
          streak += 1
        } else if (!entry.allCancelledDays.has(k)) {
          break
        }
        cursor -= 86_400_000
      }

      if (completed > 0 || missed > 0 || abandoned > 0 || cancelled > 0 || habitDays.some(d => d.status === 'open')) {
        habits.push({
          seriesId,
          title: entry.title,
          projectId: entry.projectId,
          completed,
          missed,
          ...(abandoned > 0 ? { abandoned } : {}),
          ...(cancelled > 0 ? { cancelled } : {}),
          total,
          rate,
          streak,
          days: habitDays
        })
      }
    }
    habits.sort((a, b) => b.total - a.total || b.rate - a.rate || a.title.localeCompare(b.title, 'zh-CN'))

    return {
      open: openTotal,
      inProgress: inProgressTotal,
      waiting: waitingTotal,
      done: doneTotal,
      completed: completedRes.rows.length,
      abandoned: abandonedInRange,
      cancelled: cancelledInRange,
      missed: totalMissedInRange,
      days: days.map(d => ({ date: d.date, completed: counts.get(d.date) ?? 0 })),
      habits
    }
  }

  async get(userId: string, id: string): Promise<TaskRecord | null> {
    const res = await this.pool.query<RawTaskRow>(
      `SELECT * FROM tasks WHERE user_id = $1 AND id = $2`,
      [userId, id]
    )
    return res.rows[0] ? rowToTask(res.rows[0]) : null
  }

  async create(userId: string, input: TaskCreateInput, now = Date.now()): Promise<TaskRecord> {
    const id = randomUUID()
    const title = assertTitle(input.title)
    const note = typeof input.note === 'string' ? input.note : ''
    let projectId = input.projectId ? String(input.projectId) : null
    if (!projectId) {
      const defProjRes = await this.pool.query<{ id: string }>(
        `SELECT id FROM task_projects WHERE user_id = $1 AND archived_at IS NULL AND name = '默认清单' ORDER BY created_at ASC LIMIT 1`,
        [userId]
      )
      if (defProjRes.rows[0]) projectId = String(defProjRes.rows[0].id)
    }
    const priority = assertPriority(input.priority)
    const status = assertActiveStatus(input.status)
    const explicitKind = assertKind(input.kind)
    let startAt = assertTimestamp(input.startAt, '开始时间')
    let dueAt = assertTimestamp(input.dueAt, '截止时间')
    let recurrence = assertRecurrence(input.recurrence)
    let repeatRule = validateRepeatRule(input.repeatRule ?? null)

    let effectiveExplicitKind = explicitKind
    if (effectiveExplicitKind === null && recurrence === 'none' && !repeatRule && projectId) {
      const projRes = await this.pool.query<{
        project_kind: string | null
        exclude_from_unplanned: number | string | null
        group_kind: string | null
      }>(
        `SELECT p.default_task_kind AS project_kind, p.exclude_from_unplanned, g.default_task_kind AS group_kind
         FROM task_projects p
         LEFT JOIN task_groups g ON g.user_id = p.user_id AND g.id = p.group_id
         WHERE p.user_id = $1 AND p.id = $2`,
        [userId, projectId]
      )
      const row = projRes.rows[0]
      if (row) {
        const projKind = row.project_kind && TASK_KINDS.includes(row.project_kind as TaskKind) ? (row.project_kind as TaskKind) : null
        const grpKind = row.group_kind && TASK_KINDS.includes(row.group_kind as TaskKind) ? (row.group_kind as TaskKind) : null
        const inherited: TaskKind = projKind ?? (Number(row.exclude_from_unplanned ?? 0) === 1 ? 'idea' : (grpKind ?? 'todo'))
        if (inherited === 'idea') {
          if (startAt == null && dueAt == null) effectiveExplicitKind = 'idea'
        } else if (inherited === 'habit' || inherited === 'routine') {
          effectiveExplicitKind = inherited
        }
      }
    }

    if (effectiveExplicitKind === 'idea') {
      startAt = null
      dueAt = null
      recurrence = 'none'
      repeatRule = null
    } else if (effectiveExplicitKind === 'habit') {
      if (recurrence === 'none') recurrence = 'daily'
      if (dueAt == null) dueAt = endOfLocalDay(now)
      const base = repeatRuleFor(recurrence, repeatRule) ?? { frequency: 'daily', interval: 1, basis: 'scheduled' as const }
      repeatRule = { ...base, missPolicy: 'expire' }
    } else if (effectiveExplicitKind === 'routine') {
      if (recurrence === 'none') recurrence = 'daily'
      if (dueAt == null) dueAt = endOfLocalDay(now)
      const base = repeatRuleFor(recurrence, repeatRule) ?? { frequency: 'daily', interval: 1, basis: 'scheduled' as const }
      repeatRule = { ...base, missPolicy: 'overdue' }
    } else if (effectiveExplicitKind === 'todo') {
      recurrence = 'none'
      repeatRule = null
    }

    if (startAt != null && dueAt != null && startAt > dueAt) throw new Error('开始时间不能晚于截止时间。')

    const effectiveRule = repeatRuleFor(recurrence, repeatRule)
    if (effectiveRule && dueAt == null) throw new Error('设置重复任务前请先设置截止时间。')

    const kind = resolveTaskKind({ kind: effectiveExplicitKind ?? undefined, recurrence, repeatRule: effectiveRule })
    const reminders = kind === 'idea' ? [] : buildRemindersForSave(input.reminderTimes, input.remindAt, [])
    const checklist = validateTaskChecklist(input.checklist)
    const source = validateTaskSource(input.source ?? null)
    const customFields: Record<string, string> = {}
    if (input.customFields && typeof input.customFields === 'object') {
      for (const [k, v] of Object.entries(input.customFields)) {
        if (typeof v === 'string' && v) customFields[k] = v
      }
    }

    const remindAt = reminders[0]?.at ?? null
    const remindFiredAt = remindersFiredSummary(reminders)
    const nextRemindAt = nextUnfiredReminderAt(reminders, checklist)
    const seriesId = effectiveRule ? randomUUID() : null

    const res = await this.pool.query<RawTaskRow>(
      `INSERT INTO tasks (
        user_id, id, kind, title, note, project_id, priority, status,
        start_at, due_at, remind_at, remind_fired_at, next_remind_at,
        recurrence, repeat_rule, recurrence_series_id, recurrence_index, recurrence_anchor_at,
        reminders, checklist, source, custom_fields, created_at, updated_at, completed_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $22,
        $8, $9, $10, $11, $12,
        $13, $14, $15, 1, $16,
        $17, $18, $19, $20, $21, $21, NULL
      ) RETURNING *`,
      [
        userId, id, kind, title, note, projectId, priority,
        startAt, dueAt, remindAt, remindFiredAt, nextRemindAt,
        recurrence, repeatRule ? JSON.stringify(repeatRule) : null, seriesId, dueAt,
        JSON.stringify(reminders), JSON.stringify(checklist), source ? JSON.stringify(source) : null,
        JSON.stringify(customFields), now, status
      ]
    )
    return rowToTask(res.rows[0])
  }

  async update(userId: string, id: string, patch: TaskUpdateInput, now = Date.now()): Promise<TaskRecord> {
    return this.withTx(async client => {
      const existingRes = await client.query<RawTaskRow>(
        `SELECT * FROM tasks WHERE user_id = $1 AND id = $2 FOR UPDATE`,
        [userId, id]
      )
      const row = existingRes.rows[0]
      if (!row) throw new Error('任务不存在。')
      const current = rowToTask(row)

      if (patch.expectedUpdatedAt !== undefined && current.updatedAt !== patch.expectedUpdatedAt) {
        throw new Error('任务已被其他端更新，请刷新后重试。')
      }

      const title = patch.title !== undefined ? assertTitle(patch.title) : current.title
      const note = patch.note !== undefined ? (patch.note ?? '') : current.note
      const projectId = patch.projectId !== undefined ? (patch.projectId || null) : current.projectId
      const priority = patch.priority !== undefined ? assertPriority(patch.priority) : current.priority
      const explicitKind = patch.kind !== undefined ? assertKind(patch.kind) : (current.kind ?? null)
      let startAt = patch.startAt !== undefined ? assertTimestamp(patch.startAt, '开始时间') : (current.startAt ?? null)
      let dueAt = patch.dueAt !== undefined ? assertTimestamp(patch.dueAt, '截止时间') : current.dueAt
      let recurrence = patch.recurrence !== undefined ? assertRecurrence(patch.recurrence) : current.recurrence
      let repeatRule = patch.repeatRule !== undefined ? validateRepeatRule(patch.repeatRule) : (current.repeatRule ?? null)

      if (patch.kind === 'idea') {
        startAt = null
        dueAt = null
        recurrence = 'none'
        repeatRule = null
      } else if (patch.kind === 'habit') {
        if (recurrence === 'none') recurrence = 'daily'
        if (dueAt == null) dueAt = endOfLocalDay(now)
        const base = repeatRuleFor(recurrence, repeatRule) ?? { frequency: 'daily', interval: 1, basis: 'scheduled' as const }
        repeatRule = { ...base, missPolicy: 'expire' }
      } else if (patch.kind === 'todo') {
        recurrence = 'none'
        repeatRule = null
      }

      if (startAt != null && dueAt != null && startAt > dueAt) throw new Error('开始时间不能晚于截止时间。')

      const effectiveRule = repeatRuleFor(recurrence, repeatRule)
      if (effectiveRule && dueAt == null) throw new Error('设置重复任务前请先设置截止时间。')

      const kind = resolveTaskKind({ kind: explicitKind ?? undefined, recurrence, repeatRule: effectiveRule })
      const reminders = kind === 'idea' ? [] : buildRemindersForSave(patch.reminderTimes, patch.remindAt, current.reminders ?? [])
      const checklist = patch.checklist !== undefined ? validateTaskChecklist(patch.checklist) : (current.checklist ?? [])
      const source = patch.source !== undefined ? validateTaskSource(patch.source) : (current.source ?? null)

      const customFields = { ...current.customFields }
      if (patch.customFields && typeof patch.customFields === 'object') {
        for (const [k, v] of Object.entries(patch.customFields)) {
          if (v === null || v === '') delete customFields[k]
          else if (typeof v === 'string') customFields[k] = v
        }
      }

      const remindAt = reminders[0]?.at ?? null
      const remindFiredAt = remindersFiredSummary(reminders)
      const nextRemindAt = isTaskActiveStatus(current.status) ? nextUnfiredReminderAt(reminders, checklist) : null
      const seriesId = effectiveRule ? (current.recurrenceSeriesId ?? randomUUID()) : current.recurrenceSeriesId ?? null
      const anchorAt = dueAt != null && (
        (!patch.preserveAnchor && patch.dueAt !== undefined) ||
        patch.recurrence !== undefined ||
        patch.repeatRule !== undefined ||
        current.recurrenceAnchorAt == null
      )
        ? dueAt
        : current.recurrenceAnchorAt

      if (
        patch.kind === 'idea' ||
        patch.dueAt !== undefined ||
        patch.reminderTimes !== undefined ||
        patch.remindAt !== undefined
      ) {
        await client.query(
          `UPDATE persistent_reminders
           SET status = 'obsolete', resolved_at = $3, updated_at = $3, revision = revision + 1
           WHERE user_id = $1 AND task_id = $2 AND status IN ('pending', 'snoozed')`,
          [userId, id, now]
        )
      }

      if (patch.checklist !== undefined) {
        const openItemIds = checklist.filter(item => !item.done).map(item => item.id)
        await client.query(
          `UPDATE persistent_reminders
           SET status = 'obsolete', resolved_at = $3, updated_at = $3, revision = revision + 1
           WHERE user_id = $1
             AND task_id = $2
             AND checklist_item_id IS NOT NULL
             AND NOT (checklist_item_id = ANY($4::text[]))
             AND status IN ('pending', 'snoozed')`,
          [userId, id, now, openItemIds]
        )
      }

      const updatedRes = await client.query<RawTaskRow>(
        `UPDATE tasks SET
          kind = $3, title = $4, note = $5, project_id = $6, priority = $7,
          start_at = $8, due_at = $9, remind_at = $10, remind_fired_at = $11, next_remind_at = $12,
          recurrence = $13, repeat_rule = $14, recurrence_series_id = $15, recurrence_anchor_at = $16,
          reminders = $17, checklist = $18, source = $19, custom_fields = $20, updated_at = $21
        WHERE user_id = $1 AND id = $2
        RETURNING *`,
        [
          userId, id, kind, title, note, projectId, priority,
          startAt, dueAt, remindAt, remindFiredAt, nextRemindAt,
          recurrence, repeatRule ? JSON.stringify(repeatRule) : null, seriesId, anchorAt,
          JSON.stringify(reminders), JSON.stringify(checklist), source ? JSON.stringify(source) : null,
          JSON.stringify(customFields), now
        ]
      )

      // When enabling habit mode (missPolicy: 'expire'), propagate to open siblings in the series
      // and archive any past-day overdue open occurrences as 'missed'.
      if (effectiveRule?.missPolicy === 'expire' && seriesId) {
        const todayStart = startOfLocalDay(now)
        const ruleJson = JSON.stringify(effectiveRule)
        await client.query(
          `UPDATE tasks
           SET kind = 'habit', repeat_rule = $3, updated_at = $4
           WHERE user_id = $1 AND recurrence_series_id = $2 AND status IN ${ACTIVE_STATUS_SQL} AND id <> $5`,
          [userId, seriesId, ruleJson, now, id]
        )
        const expiredRes = await client.query<{ id: string }>(
          `UPDATE tasks
           SET status = 'missed', next_remind_at = NULL, updated_at = $4
           WHERE user_id = $1 AND recurrence_series_id = $2 AND status IN ${ACTIVE_STATUS_SQL} AND due_at IS NOT NULL AND due_at < $3
           RETURNING id`,
          [userId, seriesId, todayStart, now]
        )
        if (expiredRes.rows.length > 0) {
          const expiredIds = expiredRes.rows.map(r => r.id)
          await client.query(
            `UPDATE persistent_reminders
             SET status = 'obsolete', resolved_at = $3, updated_at = $3, revision = revision + 1
             WHERE user_id = $1 AND task_id = ANY($2::text[]) AND status IN ('pending', 'snoozed')`,
            [userId, expiredIds, now]
          )
        }
      }

      return rowToTask(updatedRes.rows[0])
    })
  }

  async setChecklistItemDone(userId: string, taskId: string, itemId: string, done: boolean, now = Date.now()): Promise<TaskRecord> {
    return this.withTx(async client => {
      const existingRes = await client.query<RawTaskRow>(
        `SELECT * FROM tasks WHERE user_id = $1 AND id = $2 FOR UPDATE`,
        [userId, taskId]
      )
      const row = existingRes.rows[0]
      if (!row) throw new Error('任务不存在。')
      const current = rowToTask(row)
      const checklist = [...(current.checklist ?? [])]
      const index = checklist.findIndex(item => item.id === itemId)
      if (index === -1) throw new Error('任务子项不存在。')
      checklist[index] = { ...checklist[index], done: Boolean(done) }
      const nextRemindAt = isTaskActiveStatus(current.status) ? nextUnfiredReminderAt(current.reminders ?? [], checklist) : null
      const updatedRes = await client.query<RawTaskRow>(
        `UPDATE tasks SET checklist = $3, next_remind_at = $4, updated_at = $5 WHERE user_id = $1 AND id = $2 RETURNING *`,
        [userId, taskId, JSON.stringify(checklist), nextRemindAt, now]
      )
      return rowToTask(updatedRes.rows[0])
    })
  }

  private async spawnNextOccurrence(client: PoolClient, userId: string, row: RawTaskRow, baseTime: number, now: number): Promise<TaskRecord | null> {
    const task = rowToTask(row)
    const rule = repeatRuleFor(task.recurrence, task.repeatRule ?? null)
    if (!rule || task.dueAt == null) return null
    if (rule.count !== undefined && (task.recurrenceIndex ?? 1) >= rule.count) return null

    const anchor = task.recurrenceAnchorAt ?? task.dueAt
    const nextDue = nextTaskOccurrence(task.dueAt, task.recurrence, task.repeatRule ?? null, anchor, baseTime, task.recurrenceIndex ?? 1)
    if (nextDue == null) return null
    if (rule.until !== undefined && nextDue > rule.until) return null

    const delta = nextDue - task.dueAt
    const nextStart = task.startAt != null ? task.startAt + delta : null
    const nextReminders: TaskReminder[] = (task.reminders ?? []).map(r => ({ at: r.at + delta, firedAt: null }))
    const nextChecklist: TaskChecklistItem[] = (task.checklist ?? []).map(item => ({
      ...item,
      done: false,
      ...(item.dueAt != null ? { dueAt: item.dueAt + delta } : {}),
      ...(item.reminders?.length ? { reminders: item.reminders.map(r => ({ at: r.at + delta, firedAt: null })) } : {})
    }))

    const remindAt = nextReminders[0]?.at ?? null
    const remindFiredAt = remindersFiredSummary(nextReminders)
    const nextRemindAt = nextUnfiredReminderAt(nextReminders, nextChecklist)
    const seriesId = task.recurrenceSeriesId ?? randomUUID()
    const nextIndex = (task.recurrenceIndex ?? 1) + 1
    const nextId = randomUUID()

    await client.query(
      `UPDATE tasks SET recurrence_generated_at = $3, recurrence_series_id = COALESCE(recurrence_series_id, $4) WHERE user_id = $1 AND id = $2`,
      [userId, task.id, now, seriesId]
    )

    const inserted = await client.query<RawTaskRow>(
      `INSERT INTO tasks (
        user_id, id, kind, title, note, project_id, priority, status,
        start_at, due_at, remind_at, remind_fired_at, next_remind_at,
        recurrence, repeat_rule, recurrence_series_id, recurrence_index, recurrence_anchor_at,
        reminders, checklist, source, custom_fields, created_at, updated_at, completed_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, 'open',
        $8, $9, $10, $11, $12,
        $13, $14, $15, $16, $17,
        $18, $19, $20, $21, $22, $22, NULL
      ) RETURNING *`,
      [
        userId, nextId, task.kind ?? null, task.title, task.note, task.projectId, task.priority,
        nextStart, nextDue, remindAt, remindFiredAt, nextRemindAt,
        task.recurrence, task.repeatRule ? JSON.stringify(task.repeatRule) : null, seriesId, nextIndex, anchor,
        JSON.stringify(nextReminders), JSON.stringify(nextChecklist), task.source ? JSON.stringify(task.source) : null,
        JSON.stringify(task.customFields), now
      ]
    )
    return rowToTask(inserted.rows[0])
  }

  async setStatus(
    userId: string,
    id: string,
    nextStatusInput: TaskStatus,
    options?: TaskStatusChangeOptions,
    now = Date.now()
  ): Promise<{ task: TaskRecord; next?: TaskRecord; affectedIds: string[]; remindersChanged: boolean }> {
    const nextStatus = assertStatus(nextStatusInput)
    const scope: TaskStatusScope = options?.scope === 'series' ? 'series' : 'single'

    return this.withTx(async client => {
      let remindersChanged = false
      const res = await client.query<RawTaskRow>(
        `SELECT * FROM tasks WHERE user_id = $1 AND id = $2 FOR UPDATE`,
        [userId, id]
      )
      const row = res.rows[0]
      if (!row) throw new Error('任务不存在。')
      const current = rowToTask(row)
      const wasActive = isTaskActiveStatus(current.status)
      const targetActive = isTaskActiveStatus(nextStatus)

      // 1) Active -> Active (open <-> in_progress <-> waiting)
      if (wasActive && targetActive) {
        const updated = await client.query<RawTaskRow>(
          `UPDATE tasks SET status = $3, updated_at = $4 WHERE user_id = $1 AND id = $2 RETURNING *`,
          [userId, id, nextStatus, now]
        )
        return { task: rowToTask(updated.rows[0]), affectedIds: [id], remindersChanged }
      }

      // 2) Closed -> Active (reopen into open / in_progress / waiting)
      if (!wasActive && targetActive) {
        let clearGenerated = false
        const rule = repeatRuleFor(current.recurrence, current.repeatRule ?? null)
        // Undo of a completion-based repeat removes its immediately spawned (unedited, still active) successor so no duplicate remains.
        if (rule?.basis === 'completed' && row.recurrence_generated_at != null && current.recurrenceSeriesId) {
          const genAt = Number(row.recurrence_generated_at)
          const nextIndex = (current.recurrenceIndex ?? 1) + 1
          const succRes = await client.query<RawTaskRow>(
            `SELECT * FROM tasks
             WHERE user_id = $1 AND recurrence_series_id = $2 AND recurrence_index = $3
               AND status IN ${ACTIVE_STATUS_SQL} AND updated_at = $4
             FOR UPDATE`,
            [userId, current.recurrenceSeriesId, nextIndex, genAt]
          )
          if (succRes.rows[0]) {
            const remRes = await client.query(
              `UPDATE persistent_reminders
               SET status = 'obsolete', resolved_at = $3, updated_at = $3, revision = revision + 1
               WHERE user_id = $1 AND task_id = $2 AND status IN ('pending', 'snoozed')`,
              [userId, succRes.rows[0].id, now]
            )
            if ((remRes.rowCount ?? 0) > 0) remindersChanged = true
            await client.query(`DELETE FROM tasks WHERE user_id = $1 AND id = $2`, [userId, succRes.rows[0].id])
            clearGenerated = true
          }
        }
        const nextRemindAt = nextUnfiredReminderAt(current.reminders ?? [], current.checklist ?? [])
        const updated = await client.query<RawTaskRow>(
          `UPDATE tasks
           SET status = $3,
               completed_at = NULL,
               next_remind_at = $4,
               updated_at = $5,
               recurrence_generated_at = CASE WHEN $6::boolean THEN NULL ELSE recurrence_generated_at END
           WHERE user_id = $1 AND id = $2
           RETURNING *`,
          [userId, id, nextStatus, nextRemindAt, now, clearGenerated]
        )
        return { task: rowToTask(updated.rows[0]), affectedIds: [id], remindersChanged }
      }

      // 3) Target is closed (done | abandoned | cancelled)
      const isSeriesStop = scope === 'series' && (nextStatus === 'abandoned' || nextStatus === 'cancelled') && current.recurrence !== 'none'
      if (isSeriesStop) {
        let affectedIds = [id]
        if (row.recurrence_series_id) {
          const siblingsRes = await client.query<RawTaskRow>(
            `SELECT * FROM tasks
             WHERE user_id = $1 AND recurrence_series_id = $2 AND (status IN ${ACTIVE_STATUS_SQL} OR id = $3)
             FOR UPDATE`,
            [userId, row.recurrence_series_id, id]
          )
          affectedIds = siblingsRes.rows.map(r => r.id)
          if (!affectedIds.includes(id)) affectedIds.push(id)

          await client.query(
            `UPDATE tasks
             SET status = $3,
                 completed_at = COALESCE(completed_at, $4),
                 next_remind_at = NULL,
                 updated_at = $4
             WHERE user_id = $1 AND id = ANY($2::text[])`,
            [userId, affectedIds, nextStatus, now]
          )
          // Stop future scheduled generation for the entire series
          await client.query(
            `UPDATE tasks
             SET recurrence_generated_at = COALESCE(recurrence_generated_at, $3)
             WHERE user_id = $1 AND recurrence_series_id = $2 AND recurrence_generated_at IS NULL`,
            [userId, row.recurrence_series_id, now]
          )
        } else {
          await client.query(
            `UPDATE tasks
             SET status = $3,
                 completed_at = COALESCE(completed_at, $4),
                 next_remind_at = NULL,
                 recurrence_generated_at = COALESCE(recurrence_generated_at, $4),
                 updated_at = $4
             WHERE user_id = $1 AND id = $2`,
            [userId, id, nextStatus, now]
          )
        }
        const remRes = await client.query(
          `UPDATE persistent_reminders
           SET status = 'obsolete', resolved_at = $3, updated_at = $3, revision = revision + 1
           WHERE user_id = $1 AND task_id = ANY($2::text[]) AND status IN ('pending', 'snoozed')`,
          [userId, affectedIds, now]
        )
        if ((remRes.rowCount ?? 0) > 0) remindersChanged = true
        const refreshed = await client.query<RawTaskRow>(
          `SELECT * FROM tasks WHERE user_id = $1 AND id = $2`,
          [userId, id]
        )
        return { task: rowToTask(refreshed.rows[0]), affectedIds, remindersChanged }
      }

      // Single-occurrence close (Active -> Closed, or Closed -> Closed)
      const closedAt = wasActive ? now : (current.completedAt ?? now)
      const updated = await client.query<RawTaskRow>(
        `UPDATE tasks SET status = $3, completed_at = $4, next_remind_at = NULL, updated_at = $5 WHERE user_id = $1 AND id = $2 RETURNING *`,
        [userId, id, nextStatus, closedAt, now]
      )
      const closedTask = rowToTask(updated.rows[0])
      const reminderResolution = nextStatus === 'done' ? 'done' : 'obsolete'
      const remRes = await client.query(
        `UPDATE persistent_reminders
         SET status = $3, resolved_at = $4, updated_at = $4, revision = revision + 1
         WHERE user_id = $1 AND task_id = $2 AND status IN ('pending', 'snoozed')`,
        [userId, id, reminderResolution, now]
      )
      if ((remRes.rowCount ?? 0) > 0) remindersChanged = true
      let next: TaskRecord | undefined
      const rule = repeatRuleFor(closedTask.recurrence, closedTask.repeatRule ?? null)
      if (wasActive && rule?.basis === 'completed' && row.recurrence_generated_at == null) {
        const spawned = await this.spawnNextOccurrence(client, userId, row, now, now)
        if (spawned) next = spawned
      }
      return { task: closedTask, ...(next ? { next } : {}), affectedIds: [id], remindersChanged }
    })
  }

  async complete(userId: string, id: string, now = Date.now()): Promise<{ completed: TaskRecord; next?: TaskRecord }> {
    const res = await this.setStatus(userId, id, 'done', { scope: 'single' }, now)
    return { completed: res.task, ...(res.next ? { next: res.next } : {}) }
  }

  async reopen(userId: string, id: string, now = Date.now()): Promise<TaskRecord> {
    const res = await this.setStatus(userId, id, 'open', { scope: 'single' }, now)
    return res.task
  }

  async remove(userId: string, id: string, options?: { mode?: TaskDeleteMode }, now = Date.now()): Promise<void> {
    const mode: TaskDeleteMode = options?.mode ?? 'default'
    await this.withTx(async client => {
      const res = await client.query<RawTaskRow>(
        `SELECT * FROM tasks WHERE user_id = $1 AND id = $2 FOR UPDATE`,
        [userId, id]
      )
      const row = res.rows[0]
      if (!row) return

      if (mode === 'series' && row.recurrence_series_id) {
        const seriesRes = await client.query<RawTaskRow>(
          `SELECT * FROM tasks
           WHERE user_id = $1 AND recurrence_series_id = $2 AND (status IN ${ACTIVE_STATUS_SQL} OR id = $3)
           FOR UPDATE`,
          [userId, row.recurrence_series_id, id]
        )
        const rows = seriesRes.rows
        if (!rows.length) return
        const ids = rows.map(r => r.id)
        const payload = { groups: [], projects: [], fields: [], tasks: rows }
        await client.query(
          `INSERT INTO task_trash (user_id, id, kind, name, deleted_at, task_count, payload) VALUES ($1, $2, 'task', $3, $4, $5, $6)`,
          [userId, randomUUID(), rows.length > 1 ? `${row.title}（整个系列 ${rows.length} 期）` : row.title, now, rows.length, JSON.stringify(payload)]
        )
        await client.query(
          `UPDATE persistent_reminders
           SET status = 'obsolete', resolved_at = $3, updated_at = $3, revision = revision + 1
           WHERE user_id = $1 AND task_id = ANY($2::text[]) AND status IN ('pending', 'snoozed')`,
          [userId, ids, now]
        )
        await client.query(`DELETE FROM tasks WHERE user_id = $1 AND id = ANY($2::text[])`, [userId, ids])
        return
      }

      let targetRow = row
      if (mode === 'single' && row.recurrence_generated_at == null) {
        const task = rowToTask(row)
        const rule = repeatRuleFor(task.recurrence, task.repeatRule ?? null)
        if (rule?.basis === 'scheduled' && task.dueAt != null) {
          const spawned = await this.spawnNextOccurrence(client, userId, row, task.dueAt, now)
          if (spawned) {
            const refreshed = await client.query<RawTaskRow>(`SELECT * FROM tasks WHERE user_id = $1 AND id = $2`, [userId, id])
            if (refreshed.rows[0]) targetRow = refreshed.rows[0]
          }
        }
      }

      const payload = { groups: [], projects: [], fields: [], tasks: [targetRow] }
      await client.query(
        `INSERT INTO task_trash (user_id, id, kind, name, deleted_at, task_count, payload) VALUES ($1, $2, 'task', $3, $4, 1, $5)`,
        [userId, randomUUID(), targetRow.title, now, JSON.stringify(payload)]
      )
      await client.query(
        `UPDATE persistent_reminders
         SET status = 'obsolete', resolved_at = $3, updated_at = $3, revision = revision + 1
         WHERE user_id = $1 AND task_id = $2 AND status IN ('pending', 'snoozed')`,
        [userId, id, now]
      )
      await client.query(`DELETE FROM tasks WHERE user_id = $1 AND id = $2`, [userId, id])
    })
  }

  async completeOverdue(userId: string, seriesId: string, ids: string[], now = Date.now()): Promise<number> {
    if (!ids.length) return 0
    const res = await this.pool.query(
      `UPDATE tasks SET status = 'done', completed_at = $3, next_remind_at = NULL, updated_at = $3
       WHERE user_id = $1 AND recurrence_series_id = $2 AND id = ANY($4::text[]) AND status IN ${ACTIVE_STATUS_SQL}`,
      [userId, seriesId, now, ids]
    )
    return res.rowCount ?? 0
  }

  async deleteOverdue(userId: string, seriesId: string, ids: string[], now = Date.now()): Promise<number> {
    if (!ids.length) return 0
    return this.withTx(async client => {
      const rowsRes = await client.query<RawTaskRow>(
        `SELECT * FROM tasks WHERE user_id = $1 AND recurrence_series_id = $2 AND id = ANY($3::text[]) AND status IN ${ACTIVE_STATUS_SQL} FOR UPDATE`,
        [userId, seriesId, ids]
      )
      if (!rowsRes.rows.length) return 0
      // Clearing missed occurrences must not end the series: if the head (the row the next occurrence is generated
      // from) is among them, hand the series over to its successor before deleting it.
      let spawned = false
      for (const row of rowsRes.rows) {
        if (row.recurrence_generated_at != null) continue
        const task = rowToTask(row)
        if (repeatRuleFor(task.recurrence, task.repeatRule ?? null)?.basis !== 'scheduled' || task.dueAt == null) continue
        if (await this.spawnNextOccurrence(client, userId, row, task.dueAt, now)) spawned = true
      }
      const deletedRows = spawned
        ? (await client.query<RawTaskRow>(
          `SELECT * FROM tasks WHERE user_id = $1 AND id = ANY($2::text[])`,
          [userId, rowsRes.rows.map(r => r.id)]
        )).rows
        : rowsRes.rows
      const payload = { groups: [], projects: [], fields: [], tasks: deletedRows }
      await client.query(
        `INSERT INTO task_trash (user_id, id, kind, name, deleted_at, task_count, payload) VALUES ($1, $2, 'task', $3, $4, $5, $6)`,
        [userId, randomUUID(), `${rowsRes.rows[0].title}（逾期 ${rowsRes.rows.length} 期）`, now, rowsRes.rows.length, JSON.stringify(payload)]
      )
      const delRes = await client.query(
        `DELETE FROM tasks WHERE user_id = $1 AND id = ANY($2::text[])`,
        [userId, rowsRes.rows.map(r => r.id)]
      )
      return delRes.rowCount ?? 0
    })
  }

  /**
   * Strict (scheduled-basis) series roll forward on the calendar regardless of completion: the head occurrence may be
   * open or already done. Missed periods each become their own open occurrence.
   */
  async generateScheduledOccurrences(userId: string, now = Date.now()): Promise<boolean> {
    return this.withTx(async client => {
      let changed = false
      const res = await client.query<RawTaskRow>(
        `SELECT t.* FROM tasks t
         WHERE t.user_id = $1
           AND t.recurrence <> 'none'
           AND t.recurrence_generated_at IS NULL
           AND t.due_at IS NOT NULL
           AND (t.project_id IS NULL OR NOT EXISTS (SELECT 1 FROM task_projects p WHERE p.user_id = t.user_id AND p.id = t.project_id AND p.archived_at IS NOT NULL))
         FOR UPDATE`,
        [userId]
      )
      for (const initialRow of res.rows) {
        let currentRow = initialRow
        for (let step = 0; step < MAX_OCCURRENCES_PER_PASS; step++) {
          const task = rowToTask(currentRow)
          const rule = repeatRuleFor(task.recurrence, task.repeatRule ?? null)
          if (!rule || rule.basis === 'completed' || task.dueAt == null) break
          const anchor = task.recurrenceAnchorAt ?? task.dueAt
          const nextDue = nextTaskOccurrence(task.dueAt, task.recurrence, task.repeatRule ?? null, anchor, task.dueAt, task.recurrenceIndex ?? 1)
          if (nextDue == null) break
          if (rule.until !== undefined && nextDue > rule.until) break
          if (rule.count !== undefined && (task.recurrenceIndex ?? 1) >= rule.count) break

          const delta = nextDue - task.dueAt
          const subDay = isSubDayFrequency(rule.frequency)
          const earliestTrigger = Math.min(
            subDay ? nextDue : startOfLocalDay(nextDue),
            task.startAt != null ? task.startAt + delta : Infinity,
            ...(task.reminders ?? []).map(r => r.at + delta),
            ...(task.checklist ?? []).flatMap(c => (c.reminders ?? []).map(r => r.at + delta))
          )
          if (now < earliestTrigger) break

          // High-frequency (minutely/hourly) tasks fast-forward over missed slots instead of piling up dozens of overdue copies.
          let baseTime = task.dueAt
          if (subDay && nextDue < now) {
            const stepMs = rule.interval * (rule.frequency === 'minutely' ? 60_000 : 3_600_000)
            baseTime = Math.max(task.dueAt, now - stepMs)
          }

          const spawned = await this.spawnNextOccurrence(client, userId, currentRow, baseTime, now)
          if (!spawned) break
          changed = true
          const nextRes = await client.query<RawTaskRow>(
            `SELECT * FROM tasks WHERE user_id = $1 AND id = $2`,
            [userId, spawned.id]
          )
          if (!nextRes.rows[0]) break
          currentRow = nextRes.rows[0]
        }
      }

      // Auto-archive past-day active occurrences of habit-mode (missPolicy: 'expire') recurring tasks as 'missed'
      const todayStart = startOfLocalDay(now)
      const expiredRes = await client.query<{ id: string }>(
        `UPDATE tasks
         SET status = 'missed', next_remind_at = NULL, updated_at = $3
         WHERE user_id = $1
           AND status IN ${ACTIVE_STATUS_SQL}
           AND recurrence <> 'none'
           AND due_at IS NOT NULL
           AND due_at < $2
           AND repeat_rule IS NOT NULL
           AND (repeat_rule::jsonb ->> 'missPolicy') = 'expire'
         RETURNING id`,
        [userId, todayStart, now]
      )
      if (expiredRes.rows.length > 0) {
        changed = true
        const expiredIds = expiredRes.rows.map(r => r.id)
        await client.query(
          `UPDATE persistent_reminders
           SET status = 'obsolete', resolved_at = $3, updated_at = $3, revision = revision + 1
           WHERE user_id = $1 AND task_id = ANY($2::text[]) AND status IN ('pending', 'snoozed')`,
          [userId, expiredIds, now]
        )
      }

      return changed
    })
  }

  async claimDueReminders(userId: string, now = Date.now()): Promise<ClaimedReminder[]> {
    return this.withTx(async client => {
      const res = await client.query<RawTaskRow>(
        `SELECT t.* FROM tasks t
         WHERE t.user_id = $1
           AND t.status IN ${ACTIVE_STATUS_SQL}
           AND t.next_remind_at IS NOT NULL
           AND t.next_remind_at <= $2
           AND (t.project_id IS NULL OR NOT EXISTS (SELECT 1 FROM task_projects p WHERE p.user_id = t.user_id AND p.id = t.project_id AND p.archived_at IS NOT NULL))
         FOR UPDATE`,
        [userId, now]
      )
      const claimed: ClaimedReminder[] = []
      for (const row of res.rows) {
        const task = rowToTask(row)
        let dirty = false
        const reminders = (task.reminders ?? []).map(r => {
          if (r.firedAt == null && r.at <= now) {
            dirty = true
            claimed.push({ task, reminderAt: r.at })
            return { ...r, firedAt: now }
          }
          return r
        })
        const checklist = (task.checklist ?? []).map(item => {
          if (item.done || !item.reminders?.length) return item
          let itemDirty = false
          const updatedReminders = item.reminders.map(r => {
            if (r.firedAt == null && r.at <= now) {
              dirty = true
              itemDirty = true
              claimed.push({ task, itemId: item.id, itemTitle: item.title, reminderAt: r.at })
              return { ...r, firedAt: now }
            }
            return r
          })
          return itemDirty ? { ...item, reminders: updatedReminders } : item
        })
        if (dirty) {
          const remindAt = reminders[0]?.at ?? null
          const remindFiredAt = remindersFiredSummary(reminders)
          const nextRemindAt = nextUnfiredReminderAt(reminders, checklist)
          await client.query(
            `UPDATE tasks SET reminders = $3, checklist = $4, remind_at = $5, remind_fired_at = $6, next_remind_at = $7 WHERE user_id = $1 AND id = $2`,
            [userId, task.id, JSON.stringify(reminders), JSON.stringify(checklist), remindAt, remindFiredAt, nextRemindAt]
          )
        }
      }
      return claimed
    })
  }

  // ---- Projects ----

  private rowToProject(r: Record<string, unknown>): TaskProject {
    const rawKind = r.default_task_kind != null ? String(r.default_task_kind) : null
    const defaultTaskKind = rawKind && TASK_KINDS.includes(rawKind as TaskKind) ? (rawKind as TaskKind) : null
    return {
      id: String(r.id),
      name: String(r.name),
      groupId: r.group_id != null ? String(r.group_id) : null,
      isFavorite: Number(r.is_favorite) === 1,
      excludeFromUnplanned: Number(r.exclude_from_unplanned ?? 0) === 1,
      defaultTaskKind,
      icon: r.icon != null ? String(r.icon) : null,
      color: r.color != null ? String(r.color) : null,
      ...(r.archived_at != null ? { archivedAt: Number(r.archived_at) } : {}),
      createdAt: Number(r.created_at)
    }
  }

  async projects(userId: string): Promise<TaskProject[]> {
    const [res, grpList] = await Promise.all([
      this.pool.query(`SELECT * FROM task_projects WHERE user_id = $1 ORDER BY created_at ASC`, [userId]),
      this.groups(userId)
    ])
    const defaultGroupId = grpList.find(g => g.isDefault)?.id ?? null
    const list = res.rows.map(r => this.rowToProject(r))
    const active = list.filter(p => !p.archivedAt)
    const defaultProject =
      active.find(p => p.name === '默认清单') ??
      (defaultGroupId ? active.find(p => p.groupId === defaultGroupId) : undefined) ??
      active[0]
    if (defaultProject) {
      defaultProject.isDefault = true
    }
    return list
  }

  async createProject(userId: string, name: string, groupId?: string | null, now = Date.now()): Promise<TaskProject> {
    const cleanName = assertProjectName(name)
    let resolvedGroupId = groupId || null
    if (!resolvedGroupId) {
      const defGrpRes = await this.pool.query<{ id: string }>(
        `SELECT id FROM task_groups WHERE user_id = $1 AND name IN ('收集箱', '我的清单') ORDER BY created_at ASC LIMIT 1`,
        [userId]
      )
      if (defGrpRes.rows[0]) resolvedGroupId = String(defGrpRes.rows[0].id)
    }
    const id = randomUUID()
    await this.pool.query(
      `INSERT INTO task_projects (user_id, id, name, group_id, is_favorite, exclude_from_unplanned, archived_at, created_at) VALUES ($1, $2, $3, $4, 0, 0, NULL, $5)`,
      [userId, id, cleanName, resolvedGroupId, now]
    )
    return { id, name: cleanName, groupId: resolvedGroupId, isFavorite: false, excludeFromUnplanned: false, createdAt: now }
  }

  async renameProject(userId: string, id: string, name: string): Promise<TaskProject> {
    const cleanName = assertProjectName(name)
    const res = await this.pool.query(
      `UPDATE task_projects SET name = $3 WHERE user_id = $1 AND id = $2 RETURNING *`,
      [userId, id, cleanName]
    )
    const r = res.rows[0]
    if (!r) throw new Error('清单不存在。')
    return this.rowToProject(r)
  }

  async moveProject(userId: string, id: string, groupId: string | null): Promise<TaskProject> {
    const res = await this.pool.query(
      `UPDATE task_projects SET group_id = $3 WHERE user_id = $1 AND id = $2 RETURNING *`,
      [userId, id, groupId || null]
    )
    const r = res.rows[0]
    if (!r) throw new Error('清单不存在。')
    return this.rowToProject(r)
  }

  async favoriteProject(userId: string, id: string, favorite: boolean): Promise<TaskProject> {
    const res = await this.pool.query(
      `UPDATE task_projects SET is_favorite = $3 WHERE user_id = $1 AND id = $2 RETURNING *`,
      [userId, id, favorite ? 1 : 0]
    )
    const r = res.rows[0]
    if (!r) throw new Error('清单不存在。')
    return this.rowToProject(r)
  }

  async setProjectExcludeFromUnplanned(userId: string, id: string, exclude: boolean): Promise<TaskProject> {
    const res = await this.pool.query(
      `UPDATE task_projects SET exclude_from_unplanned = $3 WHERE user_id = $1 AND id = $2 RETURNING *`,
      [userId, id, exclude ? 1 : 0]
    )
    const r = res.rows[0]
    if (!r) throw new Error('清单不存在。')
    return this.rowToProject(r)
  }

  async setProjectDefaultTaskKind(userId: string, id: string, defaultTaskKind: TaskKind | null): Promise<TaskProject> {
    const kind = assertKind(defaultTaskKind)
    const exclude = kind === 'idea' ? 1 : 0
    const res = await this.pool.query(
      `UPDATE task_projects SET default_task_kind = $3, exclude_from_unplanned = $4 WHERE user_id = $1 AND id = $2 RETURNING *`,
      [userId, id, kind, exclude]
    )
    const r = res.rows[0]
    if (!r) throw new Error('清单不存在。')
    return this.rowToProject(r)
  }

  private async applyTaskKindToRows(
    client: PoolClient,
    userId: string,
    rows: RawTaskRow[],
    targetKind: TaskKind,
    now: number
  ): Promise<number> {
    if (!rows.length) return 0
    const clearedReminderTaskIds: string[] = []
    let updated = 0
    for (const row of rows) {
      const task = rowToTask(row)
      let startAt = task.startAt ?? null
      let dueAt = task.dueAt
      let recurrence = task.recurrence
      let repeatRule = task.repeatRule ?? null
      let reminders = task.reminders ?? []
      let seriesId = task.recurrenceSeriesId ?? null
      let anchorAt = task.recurrenceAnchorAt ?? null

      if (targetKind === 'idea') {
        startAt = null
        dueAt = null
        recurrence = 'none'
        repeatRule = null
        reminders = []
        seriesId = null
        anchorAt = null
        clearedReminderTaskIds.push(task.id)
      } else if (targetKind === 'todo') {
        recurrence = 'none'
        repeatRule = null
        seriesId = null
      } else if (targetKind === 'habit') {
        startAt = null
        if (dueAt == null) dueAt = endOfLocalDay(now)
        if (recurrence === 'none') recurrence = 'daily'
        const base = repeatRuleFor(recurrence, repeatRule) ?? { frequency: 'daily', interval: 1, basis: 'scheduled' as const }
        repeatRule = { ...base, missPolicy: 'expire' }
        if (!seriesId) seriesId = randomUUID()
        if (anchorAt == null) anchorAt = dueAt
      } else if (targetKind === 'routine') {
        if (dueAt == null) dueAt = endOfLocalDay(now)
        if (recurrence === 'none') recurrence = 'weekly'
        const base = repeatRuleFor(recurrence, repeatRule) ?? { frequency: 'weekly', interval: 1, basis: 'scheduled' as const }
        repeatRule = { ...base, missPolicy: 'overdue' }
        if (!seriesId) seriesId = randomUUID()
        if (anchorAt == null) anchorAt = dueAt
      }

      const remindAt = reminders[0]?.at ?? null
      const remindFiredAt = remindersFiredSummary(reminders)
      const nextRemindAt = nextUnfiredReminderAt(reminders, task.checklist ?? [])

      await client.query(
        `UPDATE tasks
         SET kind = $3,
             start_at = $4,
             due_at = $5,
             remind_at = $6,
             remind_fired_at = $7,
             next_remind_at = $8,
             recurrence = $9,
             repeat_rule = $10,
             recurrence_series_id = $11,
             recurrence_anchor_at = $12,
             reminders = $13,
             updated_at = $14
         WHERE user_id = $1 AND id = $2`,
        [
          userId,
          task.id,
          targetKind,
          startAt,
          dueAt,
          remindAt,
          remindFiredAt,
          nextRemindAt,
          recurrence,
          repeatRule ? JSON.stringify(repeatRule) : null,
          seriesId,
          anchorAt,
          JSON.stringify(reminders),
          now
        ]
      )
      updated += 1
    }

    if (clearedReminderTaskIds.length) {
      await client.query(
        `UPDATE persistent_reminders
         SET status = 'obsolete', resolved_at = $3, updated_at = $3, revision = revision + 1
         WHERE user_id = $1 AND task_id = ANY($2::text[]) AND status IN ('pending', 'snoozed')`,
        [userId, clearedReminderTaskIds, now]
      )
    }
    return updated
  }

  async applyTaskKindToProject(userId: string, projectId: string, kind: TaskKind, now = Date.now()): Promise<{ updated: number }> {
    const targetKind = assertKind(kind)
    if (!targetKind) throw new Error('任务类型无效。')
    return this.withTx(async client => {
      const projRes = await client.query(`SELECT id FROM task_projects WHERE user_id = $1 AND id = $2`, [userId, projectId])
      if (!projRes.rows[0]) throw new Error('清单不存在。')
      const tasksRes = await client.query<RawTaskRow>(
        `SELECT * FROM tasks WHERE user_id = $1 AND project_id = $2 AND status IN ${ACTIVE_STATUS_SQL} FOR UPDATE`,
        [userId, projectId]
      )
      const updated = await this.applyTaskKindToRows(client, userId, tasksRes.rows, targetKind, now)
      return { updated }
    })
  }

  async applyTaskKindToGroup(userId: string, groupId: string, kind: TaskKind, now = Date.now()): Promise<{ updated: number }> {
    const targetKind = assertKind(kind)
    if (!targetKind) throw new Error('任务类型无效。')
    return this.withTx(async client => {
      const grpRes = await client.query(`SELECT id FROM task_groups WHERE user_id = $1 AND id = $2`, [userId, groupId])
      if (!grpRes.rows[0]) throw new Error('分组不存在。')
      const tasksRes = await client.query<RawTaskRow>(
        `SELECT t.*
         FROM tasks t
         INNER JOIN task_projects p ON p.user_id = t.user_id AND p.id = t.project_id
         WHERE t.user_id = $1
           AND t.status IN ${ACTIVE_STATUS_SQL}
           AND p.group_id = $2
           AND p.archived_at IS NULL
           AND (p.default_task_kind IS NULL OR p.default_task_kind = $3)
         FOR UPDATE OF t`,
        [userId, groupId, targetKind]
      )
      const updated = await this.applyTaskKindToRows(client, userId, tasksRes.rows, targetKind, now)
      return { updated }
    })
  }

  async setProjectAppearance(userId: string, id: string, appearance: { icon?: string | null; color?: string | null }): Promise<TaskProject> {
    const sets: string[] = []
    const params: unknown[] = [userId, id]
    if (appearance.icon !== undefined) {
      params.push(appearance.icon === null ? null : normalizeIconId(appearance.icon))
      sets.push(`icon = $${params.length}`)
    }
    if (appearance.color !== undefined) {
      params.push(appearance.color === null ? null : normalizeColorId(appearance.color))
      sets.push(`color = $${params.length}`)
    }
    if (!sets.length) {
      const existing = await this.pool.query(`SELECT * FROM task_projects WHERE user_id = $1 AND id = $2`, [userId, id])
      if (!existing.rows[0]) throw new Error('清单不存在。')
      return this.rowToProject(existing.rows[0])
    }
    const res = await this.pool.query(
      `UPDATE task_projects SET ${sets.join(', ')} WHERE user_id = $1 AND id = $2 RETURNING *`,
      params
    )
    const r = res.rows[0]
    if (!r) throw new Error('清单不存在。')
    return this.rowToProject(r)
  }

  async archiveProject(userId: string, id: string, archived: boolean, now = Date.now()): Promise<TaskProject> {
    return this.withTx(async client => {
      const res = await client.query(
        `UPDATE task_projects SET archived_at = $3 WHERE user_id = $1 AND id = $2 RETURNING *`,
        [userId, id, archived ? now : null]
      )
      const r = res.rows[0]
      if (!r) throw new Error('清单不存在。')
      if (archived) {
        await client.query(
          `UPDATE persistent_reminders
           SET status = 'obsolete', resolved_at = $3, updated_at = $3, revision = revision + 1
           WHERE user_id = $1
             AND status IN ('pending', 'snoozed')
             AND task_id IN (SELECT id FROM tasks WHERE user_id = $1 AND project_id = $2)`,
          [userId, id, now]
        )
      }
      return this.rowToProject(r)
    })
  }

  async deleteProject(userId: string, id: string, now = Date.now()): Promise<void> {
    await this.withTx(async client => {
      const projRes = await client.query(`SELECT * FROM task_projects WHERE user_id = $1 AND id = $2 FOR UPDATE`, [userId, id])
      const proj = projRes.rows[0]
      if (!proj) return
      const tasksRes = await client.query(`SELECT * FROM tasks WHERE user_id = $1 AND project_id = $2`, [userId, id])
      const payload = { groups: [], projects: [proj], fields: [], tasks: tasksRes.rows }
      await client.query(
        `INSERT INTO task_trash (user_id, id, kind, name, deleted_at, task_count, payload) VALUES ($1, $2, 'project', $3, $4, $5, $6)`,
        [userId, randomUUID(), proj.name, now, tasksRes.rows.length, JSON.stringify(payload)]
      )
      const taskIds = tasksRes.rows.map(r => String(r.id))
      if (taskIds.length) {
        await client.query(
          `UPDATE persistent_reminders
           SET status = 'obsolete', resolved_at = $3, updated_at = $3, revision = revision + 1
           WHERE user_id = $1 AND task_id = ANY($2::text[]) AND status IN ('pending', 'snoozed')`,
          [userId, taskIds, now]
        )
      }
      await client.query(`DELETE FROM tasks WHERE user_id = $1 AND project_id = $2`, [userId, id])
      await client.query(`DELETE FROM task_projects WHERE user_id = $1 AND id = $2`, [userId, id])
    })
  }

  // ---- Groups ----

  private rowToGroup(r: Record<string, unknown>): TaskGroup {
    const rawKind = r.default_task_kind != null ? String(r.default_task_kind) : null
    const defaultTaskKind = rawKind && TASK_KINDS.includes(rawKind as TaskKind) ? (rawKind as TaskKind) : null
    return {
      id: String(r.id),
      name: String(r.name),
      defaultTaskKind,
      icon: r.icon != null ? String(r.icon) : null,
      color: r.color != null ? String(r.color) : null
    }
  }

  async groups(userId: string): Promise<TaskGroup[]> {
    const res = await this.pool.query(`SELECT * FROM task_groups WHERE user_id = $1 ORDER BY created_at ASC`, [userId])
    const list = res.rows.map(r => this.rowToGroup(r))
    const defaultGroup = list.find(g => g.name === '收集箱' || g.name === '我的清单') ?? list[0]
    if (defaultGroup) defaultGroup.isDefault = true
    return list
  }

  async createGroup(userId: string, name: string, now = Date.now()): Promise<TaskGroup> {
    const cleanName = assertGroupName(name)
    const id = randomUUID()
    await this.pool.query(`INSERT INTO task_groups (user_id, id, name, created_at) VALUES ($1, $2, $3, $4)`, [userId, id, cleanName, now])
    return { id, name: cleanName, icon: null, color: null }
  }

  async renameGroup(userId: string, id: string, name: string): Promise<TaskGroup> {
    const cleanName = assertGroupName(name)
    const res = await this.pool.query(`UPDATE task_groups SET name = $3 WHERE user_id = $1 AND id = $2 RETURNING *`, [userId, id, cleanName])
    const r = res.rows[0]
    if (!r) throw new Error('分组不存在。')
    return this.rowToGroup(r)
  }

  async setGroupAppearance(userId: string, id: string, appearance: { icon?: string | null; color?: string | null }): Promise<TaskGroup> {
    const sets: string[] = []
    const params: unknown[] = [userId, id]
    if (appearance.icon !== undefined) {
      params.push(appearance.icon === null ? null : normalizeIconId(appearance.icon))
      sets.push(`icon = $${params.length}`)
    }
    if (appearance.color !== undefined) {
      params.push(appearance.color === null ? null : normalizeColorId(appearance.color))
      sets.push(`color = $${params.length}`)
    }
    if (!sets.length) {
      const existing = await this.pool.query(`SELECT * FROM task_groups WHERE user_id = $1 AND id = $2`, [userId, id])
      if (!existing.rows[0]) throw new Error('分组不存在。')
      return this.rowToGroup(existing.rows[0])
    }
    const res = await this.pool.query(
      `UPDATE task_groups SET ${sets.join(', ')} WHERE user_id = $1 AND id = $2 RETURNING *`,
      params
    )
    const r = res.rows[0]
    if (!r) throw new Error('分组不存在。')
    return this.rowToGroup(r)
  }

  async setGroupDefaultTaskKind(userId: string, id: string, defaultTaskKind: TaskKind | null): Promise<TaskGroup> {
    const kind = assertKind(defaultTaskKind)
    const res = await this.pool.query(
      `UPDATE task_groups SET default_task_kind = $3 WHERE user_id = $1 AND id = $2 RETURNING *`,
      [userId, id, kind]
    )
    const r = res.rows[0]
    if (!r) throw new Error('分组不存在。')
    return this.rowToGroup(r)
  }

  /**
   * Moves a group to the trash. With `deleteContents`, every project in it (archived ones included) and all of their
   * tasks go into the same trash entry so they can be restored together; otherwise projects move to "no group".
   */
  async deleteGroup(userId: string, id: string, deleteContents = false, now = Date.now()): Promise<void> {
    await this.withTx(async client => {
      const grpRes = await client.query(`SELECT * FROM task_groups WHERE user_id = $1 AND id = $2 FOR UPDATE`, [userId, id])
      const grp = grpRes.rows[0]
      if (!grp) return
      if (deleteContents) {
        const projsRes = await client.query(`SELECT * FROM task_projects WHERE user_id = $1 AND group_id = $2 FOR UPDATE`, [userId, id])
        const projectIds = projsRes.rows.map(r => String(r.id))
        const tasksRes = projectIds.length
          ? await client.query(`SELECT * FROM tasks WHERE user_id = $1 AND project_id = ANY($2::text[])`, [userId, projectIds])
          : { rows: [] as Record<string, unknown>[] }
        const payload = { groups: [grp], projects: projsRes.rows, fields: [], tasks: tasksRes.rows }
        await client.query(
          `INSERT INTO task_trash (user_id, id, kind, name, deleted_at, task_count, payload) VALUES ($1, $2, 'group', $3, $4, $5, $6)`,
          [userId, randomUUID(), grp.name, now, tasksRes.rows.length, JSON.stringify(payload)]
        )
        if (projectIds.length) {
          const taskIds = tasksRes.rows.map(r => String(r.id))
          if (taskIds.length) {
            await client.query(
              `UPDATE persistent_reminders
               SET status = 'obsolete', resolved_at = $3, updated_at = $3, revision = revision + 1
               WHERE user_id = $1 AND task_id = ANY($2::text[]) AND status IN ('pending', 'snoozed')`,
              [userId, taskIds, now]
            )
          }
          await client.query(`DELETE FROM tasks WHERE user_id = $1 AND project_id = ANY($2::text[])`, [userId, projectIds])
          await client.query(`DELETE FROM task_projects WHERE user_id = $1 AND id = ANY($2::text[])`, [userId, projectIds])
        }
      } else {
        const projsRes = await client.query(`SELECT id FROM task_projects WHERE user_id = $1 AND group_id = $2`, [userId, id])
        const movedProjectIds = projsRes.rows.map(r => r.id)
        const payload = { groups: [grp], projects: [], fields: [], tasks: [], movedProjectIds }
        await client.query(
          `INSERT INTO task_trash (user_id, id, kind, name, deleted_at, task_count, payload) VALUES ($1, $2, 'group', $3, $4, 0, $5)`,
          [userId, randomUUID(), grp.name, now, JSON.stringify(payload)]
        )
        await client.query(`UPDATE task_projects SET group_id = NULL WHERE user_id = $1 AND group_id = $2`, [userId, id])
      }
      await client.query(`UPDATE task_views SET group_id = NULL WHERE user_id = $1 AND group_id = $2`, [userId, id])
      await client.query(`DELETE FROM task_groups WHERE user_id = $1 AND id = $2`, [userId, id])
    })
  }

  // ---- Views ----

  async views(userId: string): Promise<TaskView[]> {
    const res = await this.pool.query(`SELECT * FROM task_views WHERE user_id = $1 ORDER BY created_at ASC`, [userId])
    return res.rows.map(r => ({
      id: r.id,
      name: r.name,
      groupId: r.group_id ?? null,
      projectIds: parseJsonSafe<string[]>(r.project_ids, []),
      priorities: parseJsonSafe<TaskPriority[]>(r.priorities, []),
      dueRange: r.due_range as TaskDueRange,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at)
    }))
  }

  async createView(userId: string, input: TaskViewInput, now = Date.now()): Promise<TaskView> {
    const id = randomUUID()
    const name = assertViewName(input.name)
    const groupId = assertViewGroupId(input.groupId)
    const projectIds = assertIdList(input.projectIds)
    const priorities = assertPriorityList(input.priorities)
    const dueRange = assertDueRange(input.dueRange)
    await this.pool.query(
      `INSERT INTO task_views (user_id, id, name, group_id, project_ids, priorities, due_range, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)`,
      [userId, id, name, groupId, JSON.stringify(projectIds), JSON.stringify(priorities), dueRange, now]
    )
    return { id, name, groupId, projectIds, priorities, dueRange, createdAt: now, updatedAt: now }
  }

  async updateView(userId: string, id: string, patch: Partial<TaskViewInput>, now = Date.now()): Promise<TaskView> {
    const existing = (await this.views(userId)).find(v => v.id === id)
    if (!existing) throw new Error('视图不存在。')
    const name = patch.name !== undefined ? assertViewName(patch.name) : existing.name
    const groupId = patch.groupId !== undefined ? assertViewGroupId(patch.groupId) : (existing.groupId ?? null)
    const projectIds = patch.projectIds !== undefined ? assertIdList(patch.projectIds) : existing.projectIds
    const priorities = patch.priorities !== undefined ? assertPriorityList(patch.priorities) : existing.priorities
    const dueRange = patch.dueRange !== undefined ? assertDueRange(patch.dueRange) : existing.dueRange
    await this.pool.query(
      `UPDATE task_views SET name = $3, group_id = $4, project_ids = $5, priorities = $6, due_range = $7, updated_at = $8 WHERE user_id = $1 AND id = $2`,
      [userId, id, name, groupId, JSON.stringify(projectIds), JSON.stringify(priorities), dueRange, now]
    )
    return { id, name, groupId, projectIds, priorities, dueRange, createdAt: existing.createdAt, updatedAt: now }
  }

  async deleteView(userId: string, id: string): Promise<void> {
    await this.pool.query(`DELETE FROM task_views WHERE user_id = $1 AND id = $2`, [userId, id])
  }

  // ---- Custom Fields ----

  async fields(userId: string): Promise<TaskSelectField[]> {
    const res = await this.pool.query(`SELECT * FROM task_fields WHERE user_id = $1 ORDER BY created_at ASC`, [userId])
    return res.rows.map(r => ({
      id: r.id,
      name: r.name,
      options: parseJsonSafe<TaskFieldOption[]>(r.options, []),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at)
    }))
  }

  async createField(userId: string, input: TaskSelectFieldInput, now = Date.now()): Promise<TaskSelectField> {
    const id = randomUUID()
    const name = assertFieldName(input.name)
    const options: TaskFieldOption[] = (input.options ?? [])
      .map(o => String(o).trim())
      .filter(Boolean)
      .map(o => ({ id: randomUUID(), name: o }))
    await this.pool.query(
      `INSERT INTO task_fields (user_id, id, name, options, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $5)`,
      [userId, id, name, JSON.stringify(options), now]
    )
    return { id, name, options, createdAt: now, updatedAt: now }
  }

  async updateField(userId: string, id: string, patch: TaskSelectFieldUpdateInput, now = Date.now()): Promise<TaskSelectField> {
    const existing = (await this.fields(userId)).find(f => f.id === id)
    if (!existing) throw new Error('字段不存在。')
    const name = patch.name !== undefined ? assertFieldName(patch.name) : existing.name
    let options = existing.options
    if (patch.options !== undefined) {
      options = patch.options
        .map(item => typeof item === 'string'
          ? { id: randomUUID(), name: item.trim() }
          : { id: item.id || randomUUID(), name: item.name.trim() })
        .filter(o => o.name.length > 0)
    }
    await this.pool.query(
      `UPDATE task_fields SET name = $3, options = $4, updated_at = $5 WHERE user_id = $1 AND id = $2`,
      [userId, id, name, JSON.stringify(options), now]
    )
    return { id, name, options, createdAt: existing.createdAt, updatedAt: now }
  }

  async deleteField(userId: string, id: string): Promise<void> {
    await this.pool.query(`DELETE FROM task_fields WHERE user_id = $1 AND id = $2`, [userId, id])
  }

  // ---- Trash ----

  async trash(userId: string): Promise<TaskTrashEntry[]> {
    const res = await this.pool.query(
      `SELECT id, kind, name, deleted_at, task_count FROM task_trash WHERE user_id = $1 ORDER BY deleted_at DESC`,
      [userId]
    )
    return res.rows.map(r => ({
      id: r.id,
      kind: r.kind as 'task' | 'project' | 'group',
      name: r.name,
      deletedAt: Number(r.deleted_at),
      taskCount: Number(r.task_count)
    }))
  }

  async restoreTrash(userId: string, id: string): Promise<void> {
    await this.withTx(async client => {
      const res = await client.query(`SELECT * FROM task_trash WHERE user_id = $1 AND id = $2 FOR UPDATE`, [userId, id])
      const entry = res.rows[0]
      if (!entry) throw new Error('回收站记录不存在。')
      const payload = parseJsonSafe<{
        groups?: Record<string, unknown>[]
        projects?: Record<string, unknown>[]
        fields?: Record<string, unknown>[]
        tasks?: Record<string, unknown>[]
        movedProjectIds?: string[]
      }>(entry.payload, {})

      for (const g of payload.groups ?? []) {
        await client.query(
          `INSERT INTO task_groups (user_id, id, name, icon, color, created_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
          [userId, g.id, g.name, normalizeIconId(g.icon), normalizeColorId(g.color), g.created_at ?? Date.now()]
        )
      }
      for (const p of payload.projects ?? []) {
        await client.query(
          `INSERT INTO task_projects (user_id, id, name, group_id, is_favorite, exclude_from_unplanned, icon, color, archived_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT DO NOTHING`,
          [userId, p.id, p.name, p.group_id ?? null, p.is_favorite ?? 0, p.exclude_from_unplanned ?? 0, normalizeIconId(p.icon), normalizeColorId(p.color), p.archived_at ?? null, p.created_at ?? Date.now()]
        )
      }
      if (payload.movedProjectIds?.length && payload.groups?.[0]?.id) {
        await client.query(
          `UPDATE task_projects SET group_id = $3 WHERE user_id = $1 AND id = ANY($2::text[]) AND group_id IS NULL`,
          [userId, payload.movedProjectIds, payload.groups[0].id]
        )
      }
      for (const t of payload.tasks ?? []) {
        await client.query(
          `INSERT INTO tasks (
            user_id, id, title, note, project_id, priority, status,
            start_at, due_at, remind_at, remind_fired_at, next_remind_at,
            recurrence, repeat_rule, recurrence_series_id, recurrence_index, recurrence_anchor_at, recurrence_generated_at,
            reminders, checklist, source, custom_fields, created_at, updated_at, completed_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            $8, $9, $10, $11, $12,
            $13, $14, $15, $16, $17, $18,
            $19, $20, $21, $22, $23, $24, $25
          ) ON CONFLICT DO NOTHING`,
          [
            userId, t.id, t.title, t.note ?? '', t.project_id ?? null, t.priority ?? 'medium', t.status ?? 'open',
            t.start_at ?? null, t.due_at ?? null, t.remind_at ?? null, t.remind_fired_at ?? null, t.next_remind_at ?? null,
            t.recurrence ?? 'none', t.repeat_rule ?? null, t.recurrence_series_id ?? null, t.recurrence_index ?? 1, t.recurrence_anchor_at ?? null, t.recurrence_generated_at ?? null,
            t.reminders ?? '[]', t.checklist ?? '[]', t.source ?? null, t.custom_fields ?? '{}',
            t.created_at ?? Date.now(), t.updated_at ?? Date.now(), t.completed_at ?? null
          ]
        )
      }
      await client.query(`DELETE FROM task_trash WHERE user_id = $1 AND id = $2`, [userId, id])
    })
  }

  async purgeTrash(userId: string, id: string): Promise<void> {
    await this.pool.query(`DELETE FROM task_trash WHERE user_id = $1 AND id = $2`, [userId, id])
  }

  // ---- ChouYu-compatible JSON Backup Export / Restore ----

  async exportBackup(userId: string, settings: TaskUISettings): Promise<TaskBackup> {
    const stripUser = (rows: Record<string, unknown>[]) => rows.map(({ user_id: _u, ...rest }) => {
      const out: Record<string, string | number | null> = {}
      for (const [k, v] of Object.entries(rest)) {
        if (v === null || v === undefined) out[k] = null
        else if (k.endsWith('_at') || k === 'is_favorite' || k === 'recurrence_index' || k === 'task_count') out[k] = Number(v)
        else out[k] = String(v)
      }
      return out
    })

    const [groups, projects, fields, views, tasks, trash] = await Promise.all([
      this.pool.query(`SELECT * FROM task_groups WHERE user_id = $1`, [userId]),
      this.pool.query(`SELECT * FROM task_projects WHERE user_id = $1`, [userId]),
      this.pool.query(`SELECT * FROM task_fields WHERE user_id = $1`, [userId]),
      this.pool.query(`SELECT * FROM task_views WHERE user_id = $1`, [userId]),
      this.pool.query(`SELECT * FROM tasks WHERE user_id = $1`, [userId]),
      this.pool.query(`SELECT * FROM task_trash WHERE user_id = $1`, [userId])
    ])

    return {
      format: 'chouyu-tasks',
      version: 1,
      schemaVersion: SCHEMA_VERSION,
      createdAt: Date.now(),
      settings,
      tables: {
        task_groups: stripUser(groups.rows),
        task_projects: stripUser(projects.rows),
        task_fields: stripUser(fields.rows),
        task_views: stripUser(views.rows),
        tasks: stripUser(tasks.rows).map(r => ({ ...r, recurrence_generated: r.recurrence_generated_at != null ? 1 : 0 })),
        task_trash: stripUser(trash.rows)
      }
    }
  }

  async restoreBackup(userId: string, input: unknown): Promise<TaskUISettings> {
    const backup = input as TaskBackup
    const validFormat = backup?.format === 'chouyu-tasks' || backup?.format === 'chopchop-tasks'
    if (!backup || !validFormat || backup.version !== 1 || !backup.tables) {
      throw new Error('备份格式无效，仅支持 ChopChop 任务备份 JSON。')
    }
    if (backup.schemaVersion < 9 || backup.schemaVersion > SCHEMA_VERSION) {
      throw new Error(`备份版本 (${backup.schemaVersion}) 不受支持。`)
    }

    const groups = backup.tables.task_groups ?? []
    const projects = backup.tables.task_projects ?? []
    const fields = backup.tables.task_fields ?? []
    const views = backup.tables.task_views ?? []
    const tasks = backup.tables.tasks ?? []
    const trash = backup.tables.task_trash ?? []

    await this.withTx(async client => {
      const restoreNow = Date.now()
      await client.query(`DELETE FROM persistent_reminders WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM task_trash WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM tasks WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM task_views WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM task_fields WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM task_projects WHERE user_id = $1`, [userId])
      await client.query(`DELETE FROM task_groups WHERE user_id = $1`, [userId])

      for (const g of groups) {
        await client.query(
          `INSERT INTO task_groups (user_id, id, name, icon, color, created_at) VALUES ($1, $2, $3, $4, $5, $6)`,
          [userId, g.id, g.name, normalizeIconId(g.icon), normalizeColorId(g.color), Number(g.created_at ?? Date.now())]
        )
      }
      for (const p of projects) {
        await client.query(
          `INSERT INTO task_projects (user_id, id, name, group_id, is_favorite, exclude_from_unplanned, icon, color, archived_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [userId, p.id, p.name, p.group_id ?? null, Number(p.is_favorite ?? 0), Number(p.exclude_from_unplanned ?? 0), normalizeIconId(p.icon), normalizeColorId(p.color), p.archived_at != null ? Number(p.archived_at) : null, Number(p.created_at ?? Date.now())]
        )
      }
      for (const f of fields) {
        await client.query(
          `INSERT INTO task_fields (user_id, id, name, options, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6)`,
          [userId, f.id, f.name, String(f.options ?? '[]'), Number(f.created_at ?? Date.now()), Number(f.updated_at ?? Date.now())]
        )
      }
      for (const v of views) {
        await client.query(
          `INSERT INTO task_views (user_id, id, name, group_id, project_ids, priorities, due_range, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [userId, v.id, v.name, v.group_id ?? null, String(v.project_ids ?? '[]'), String(v.priorities ?? '[]'), String(v.due_range ?? 'any'), Number(v.created_at ?? Date.now()), Number(v.updated_at ?? Date.now())]
        )
      }
      for (const t of tasks) {
        let recurrence = String(t.recurrence ?? 'none')
        let repeatRuleStr = t.repeat_rule != null ? String(t.repeat_rule) : null
        const note = t.note != null ? String(t.note) : ''
        if (backup.schemaVersion === 9 && String(t.id).startsWith('dida:') && t.status === 'open' && recurrence === 'none') {
          const match = /原重复规则：([^\r\n]+)/.exec(note)
          const parsed = match ? parseImportedRepeatRule(match[1]) : null
          if (parsed) {
            recurrence = 'custom'
            repeatRuleStr = JSON.stringify(parsed)
          }
        }
        const rawReminders = typeof t.reminders === 'string'
          ? validateReminders(JSON.parse(t.reminders))
          : (t.remind_at != null ? [{ at: Number(t.remind_at), firedAt: t.remind_fired_at != null ? Number(t.remind_fired_at) : null }] : [])
        // Never storm historical past reminders when importing a backup; only future reminders remain armed.
        const remindersArr = rawReminders.map(r => (r.firedAt == null && r.at <= restoreNow ? { ...r, firedAt: restoreNow } : r))
        const rawChecklist = validateTaskChecklist(typeof t.checklist === 'string' ? JSON.parse(t.checklist) : [])
        const checklistArr = rawChecklist.map(item => item.reminders?.length
          ? { ...item, reminders: item.reminders.map(r => (r.firedAt == null && r.at <= restoreNow ? { ...r, firedAt: restoreNow } : r)) }
          : item)
        const nextRemindAt = isTaskActiveStatus(String(t.status ?? 'open')) ? nextUnfiredReminderAt(remindersArr, checklistArr) : null

        // Our own exports carry recurrence_generated_at, so trust it: a done head that has not rolled forward yet must
        // keep its series alive. Legacy/foreign backups without it fall back to "closed means already handed over".
        const ownExport = Object.prototype.hasOwnProperty.call(t, 'recurrence_generated_at')
        const alreadyGenerated = t.recurrence_generated_at != null || Number(t.recurrence_generated) === 1
        const effectiveGeneratedAt = alreadyGenerated
          ? Number(t.recurrence_generated_at ?? t.completed_at ?? t.updated_at ?? restoreNow)
          : (!ownExport && isTaskClosedStatus(String(t.status ?? '')) && recurrence !== 'none' ? Number(t.completed_at ?? t.updated_at ?? restoreNow) : null)

        await client.query(
          `INSERT INTO tasks (
            user_id, id, title, note, project_id, priority, status,
            start_at, due_at, remind_at, remind_fired_at, next_remind_at,
            recurrence, repeat_rule, recurrence_series_id, recurrence_index, recurrence_anchor_at, recurrence_generated_at,
            reminders, checklist, source, custom_fields, created_at, updated_at, completed_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            $8, $9, $10, $11, $12,
            $13, $14, $15, $16, $17, $18,
            $19, $20, $21, $22, $23, $24, $25
          )`,
          [
            userId, t.id, t.title, note, t.project_id ?? null, t.priority ?? 'medium', t.status ?? 'open',
            t.start_at != null ? Number(t.start_at) : null,
            t.due_at != null ? Number(t.due_at) : null,
            t.remind_at != null ? Number(t.remind_at) : null,
            t.remind_fired_at != null ? Number(t.remind_fired_at) : null,
            nextRemindAt,
            recurrence, repeatRuleStr, t.recurrence_series_id ?? null, Number(t.recurrence_index ?? 1),
            t.recurrence_anchor_at != null ? Number(t.recurrence_anchor_at) : null,
            effectiveGeneratedAt,
            JSON.stringify(remindersArr), JSON.stringify(checklistArr),
            t.source != null ? String(t.source) : null,
            String(t.custom_fields ?? '{}'),
            Number(t.created_at ?? Date.now()),
            Number(t.updated_at ?? Date.now()),
            t.completed_at != null ? Number(t.completed_at) : null
          ]
        )
      }
      for (const tr of trash) {
        await client.query(
          `INSERT INTO task_trash (user_id, id, kind, name, deleted_at, task_count, payload) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [userId, tr.id, tr.kind, tr.name, Number(tr.deleted_at ?? Date.now()), Number(tr.task_count ?? 0), String(tr.payload ?? '{}')]
        )
      }
    })

    return backup.settings
  }
}
