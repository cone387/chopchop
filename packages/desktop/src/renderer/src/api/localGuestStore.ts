import {
  dashboardDays,
  isDueToday,
  isTaskActive,
  isTaskActiveStatus,
  isTaskClosed,
  matchesTaskKeyword,
  matchesTaskView,
  nextTaskOccurrence,
  normalizeTaskStatus,
  repeatRuleFor,
  validateReminders,
  validateTaskChecklist,
  type DashboardRange,
  type TaskBackupPreview,
  type TaskCreateInput,
  type TaskDeleteMode,
  type TaskGroup,
  type TaskListOptions,
  type TaskListResult,
  type TaskProject,
  type TaskRecord,
  type TaskSelectField,
  type TaskSelectFieldInput,
  type TaskSelectFieldUpdateInput,
  type TaskStatistics,
  type TaskStatus,
  type TaskStatusChangeOptions,
  type TaskTrashEntry,
  type TaskUISettings,
  type TaskUpdateInput,
  type TaskView,
  type TaskViewInput
} from '@chopchop/shared'
import { IS_MAC } from '../utils/platform'

const GUEST_STORE_KEY = 'chopchop:guest-store:v1'
export const GUEST_MODE_KEY = 'chopchop:guest-mode:v1'
export const GUEST_USER_ID = 'local-guest'

interface StoredTrashItem {
  entry: TaskTrashEntry
  payload: {
    task?: TaskRecord
    project?: TaskProject
    group?: TaskGroup
    projects?: TaskProject[]
    tasks?: TaskRecord[]
  }
}

interface GuestStoreData {
  seeded: boolean
  groups: TaskGroup[]
  projects: TaskProject[]
  tasks: TaskRecord[]
  views: TaskView[]
  fields: TaskSelectField[]
  trash: StoredTrashItem[]
}

function defaultSeed(now = Date.now()): GuestStoreData {
  const groupId = 'guest-group-default'
  const projectId = 'guest-project-default'
  const todayAt = (hour: number) => {
    const d = new Date(now)
    d.setHours(hour, 0, 0, 0)
    return d.getTime()
  }
  const searchKey = IS_MAC ? '⌘K' : 'Ctrl+K'
  return {
    seeded: true,
    groups: [{ id: groupId, name: '我的清单', isDefault: true, icon: 'folder', color: null }],
    projects: [{
      id: projectId,
      name: '默认清单',
      groupId,
      isDefault: true,
      isFavorite: false,
      excludeFromUnplanned: false,
      icon: 'inbox',
      color: null,
      createdAt: now
    }],
    views: [],
    fields: [],
    trash: [],
    tasks: [
      {
        id: 'guest-sample-1',
        title: '试试在顶部输入框随手记一条任务',
        note: '直接输入自然语言回车，例如「明天下午3点开周会 高优 提前半小时提醒」，ChopChop 会自动识别时间、提醒与优先级。',
        projectId,
        priority: 'high',
        status: 'open',
        startAt: null,
        dueAt: todayAt(18),
        remindAt: null,
        remindFiredAt: null,
        recurrence: 'none',
        repeatRule: null,
        reminders: [],
        checklist: [
          { id: 'guest-c-1', title: '在顶部输入框输入一句话并按回车', done: false, dueAt: null, reminders: [] },
          { id: 'guest-c-2', title: '点击任务卡片可补充截止时间、提醒与重复规则', done: false, dueAt: null, reminders: [] }
        ],
        source: null,
        recurrenceAnchorAt: null,
        customFields: {},
        createdAt: now + 3,
        updatedAt: now + 3,
        completedAt: null
      },
      {
        id: 'guest-sample-2',
        title: '体验核心功能：到期持续提醒',
        note: '为任务设置提醒时间后，到期未处理会持续通过系统通知与托盘提醒你；点击右上角铃铛可随时延后或标记完成。',
        projectId,
        priority: 'medium',
        status: 'open',
        startAt: null,
        dueAt: todayAt(20),
        remindAt: null,
        remindFiredAt: null,
        recurrence: 'none',
        repeatRule: null,
        reminders: [],
        checklist: [],
        source: null,
        recurrenceAnchorAt: null,
        customFields: {},
        createdAt: now + 2,
        updatedAt: now + 2,
        completedAt: null
      },
      {
        id: 'guest-sample-3',
        title: `按 ${searchKey} 全局秒搜，勾选完成体验今日清零`,
        note: '当前为本地试用模式，所有任务保存在本机；随时可在左下角登录账号开启多端云同步。',
        projectId,
        priority: 'low',
        status: 'open',
        startAt: null,
        dueAt: todayAt(21),
        remindAt: null,
        remindFiredAt: null,
        recurrence: 'none',
        repeatRule: null,
        reminders: [],
        checklist: [],
        source: null,
        recurrenceAnchorAt: null,
        customFields: {},
        createdAt: now + 1,
        updatedAt: now + 1,
        completedAt: null
      }
    ]
  }
}

export function isGuestModePersisted(): boolean {
  try {
    return localStorage.getItem(GUEST_MODE_KEY) === '1'
  } catch {
    return false
  }
}

export function setGuestModePersisted(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(GUEST_MODE_KEY, '1')
    else localStorage.removeItem(GUEST_MODE_KEY)
  } catch {
    // Ignore storage errors
  }
}

export class LocalGuestTaskStore {
  private readonly pendingBackups = new Map<string, string>()

  private load(): GuestStoreData {
    try {
      const raw = localStorage.getItem(GUEST_STORE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GuestStoreData>
        if (parsed && Array.isArray(parsed.tasks) && Array.isArray(parsed.projects) && Array.isArray(parsed.groups)) {
          return {
            seeded: Boolean(parsed.seeded),
            groups: parsed.groups,
            projects: parsed.projects,
            tasks: parsed.tasks,
            views: Array.isArray(parsed.views) ? parsed.views : [],
            fields: Array.isArray(parsed.fields) ? parsed.fields : [],
            trash: Array.isArray(parsed.trash) ? parsed.trash : []
          }
        }
      }
    } catch {
      // Fall through to seed
    }
    const seed = defaultSeed()
    this.save(seed)
    return seed
  }

  private save(data: GuestStoreData): void {
    try {
      localStorage.setItem(GUEST_STORE_KEY, JSON.stringify(data))
    } catch {
      throw new Error('本地存储空间不足，无法保存更改。')
    }
  }

  clear(): void {
    try {
      localStorage.removeItem(GUEST_STORE_KEY)
    } catch {
      // Ignore
    }
  }

  hasUserCreatedData(): boolean {
    try {
      const raw = localStorage.getItem(GUEST_STORE_KEY)
      if (!raw) return false
      const data = this.load()
      const nonSampleTasks = data.tasks.filter(t => !t.id.startsWith('guest-sample-'))
      const nonDefaultProjects = data.projects.filter(p => !p.isDefault)
      const nonDefaultGroups = data.groups.filter(g => !g.isDefault)
      return nonSampleTasks.length > 0 || nonDefaultProjects.length > 0 || nonDefaultGroups.length > 0
    } catch {
      return false
    }
  }

  getMigrationSnapshot(): { groups: TaskGroup[]; projects: TaskProject[]; tasks: TaskRecord[] } {
    const data = this.load()
    return {
      groups: data.groups.filter(g => !g.isDefault),
      projects: data.projects.filter(p => !p.isDefault),
      tasks: data.tasks.filter(t => !t.id.startsWith('guest-sample-'))
    }
  }

  getOpenTasks(): TaskRecord[] {
    const data = this.load()
    const archivedIds = new Set(data.projects.filter(p => p.archivedAt).map(p => p.id))
    return data.tasks.filter(t => isTaskActive(t) && (!t.projectId || !archivedIds.has(t.projectId)))
  }

  list(options: TaskListOptions = {}): TaskListResult {
    const data = this.load()
    const now = Date.now()
    const includeArchived = Boolean(options.includeArchived)
    const archivedIds = new Set(data.projects.filter(p => p.archivedAt).map(p => p.id))
    const visible = (t: TaskRecord) => includeArchived || !t.projectId || !archivedIds.has(t.projectId)

    const open = data.tasks
      .filter(t => isTaskActive(t) && visible(t))
      .sort((a, b) => b.createdAt - a.createdAt)

    const allDone = data.tasks
      .filter(t => isTaskClosed(t) && visible(t))
      .sort((a, b) => (b.completedAt ?? b.updatedAt) - (a.completedAt ?? a.updatedAt))

    let doneFiltered = allDone
    if (options.doneQuery) {
      doneFiltered = doneFiltered.filter(t => matchesTaskKeyword(t, options.doneQuery!))
    }
    if (options.donePriorities?.length || options.doneProjectIds?.length || (options.doneDueRange && options.doneDueRange !== 'any')) {
      doneFiltered = doneFiltered.filter(t => matchesTaskView(
        { ...t, status: 'open' },
        {
          priorities: options.donePriorities ?? [],
          projectIds: options.doneProjectIds ?? [],
          dueRange: options.doneDueRange ?? 'any'
        },
        now,
        data.projects
      ))
    }
    const doneLimit = Math.max(0, Math.min(2000, options.doneLimit ?? 50))
    const done = options.includeDone ? doneFiltered.slice(0, doneLimit) : []

    return {
      open,
      done,
      totalDone: allDone.length,
      matchedDone: doneFiltered.length,
      doneViewCounts: {},
      doneGroupCounts: {},
      quarantinedAt: null
    }
  }

  todayCount(): number {
    const now = Date.now()
    return this.getOpenTasks().filter(t => isDueToday(t, now)).length
  }

  statistics(range: DashboardRange): TaskStatistics {
    const data = this.load()
    const buckets = dashboardDays(range)
    const from = buckets[0].from
    const to = buckets[buckets.length - 1].to
    const doneTasks = data.tasks.filter(t => t.status === 'done')
    const days = buckets.map(b => ({
      date: b.date,
      completed: doneTasks.filter(t => t.completedAt != null && t.completedAt >= b.from && t.completedAt < b.to).length
    }))
    return {
      open: data.tasks.filter(t => isTaskActive(t)).length,
      inProgress: data.tasks.filter(t => t.status === 'in_progress').length,
      waiting: data.tasks.filter(t => t.status === 'waiting').length,
      done: doneTasks.length,
      completed: days.reduce((sum, d) => sum + d.completed, 0),
      abandoned: data.tasks.filter(t => t.status === 'abandoned' && t.completedAt != null && t.completedAt >= from && t.completedAt < to).length,
      cancelled: data.tasks.filter(t => t.status === 'cancelled' && t.completedAt != null && t.completedAt >= from && t.completedAt < to).length,
      days
    }
  }

  get(id: string): TaskRecord | null {
    return this.load().tasks.find(t => t.id === id) ?? null
  }

  create(input: TaskCreateInput): TaskRecord {
    const title = input.title?.trim() ?? ''
    if (!title) throw new Error('任务标题不能为空。')
    if (title.length > 200) throw new Error('任务标题过长（最多 200 字）。')
    const data = this.load()
    const now = Date.now()
    const rawReminders = input.reminderTimes
      ? input.reminderTimes.map(at => ({ at: Math.round(at), firedAt: null }))
      : input.remindAt != null
      ? [{ at: Math.round(input.remindAt), firedAt: null }]
      : []
    const reminders = validateReminders(rawReminders)
    const checklist = validateTaskChecklist(input.checklist)
    const defaultProjectId = data.projects.find(p => p.isDefault && !p.archivedAt)?.id ?? data.projects[0]?.id ?? null
    const recurrence = input.recurrence ?? 'none'
    const task: TaskRecord = {
      id: crypto.randomUUID(),
      title,
      note: input.note ?? '',
      projectId: input.projectId === undefined ? defaultProjectId : input.projectId,
      priority: input.priority ?? 'medium',
      status: input.status && isTaskActiveStatus(input.status) ? input.status : 'open',
      startAt: input.startAt ?? null,
      dueAt: input.dueAt ?? null,
      remindAt: reminders[0]?.at ?? null,
      remindFiredAt: null,
      recurrence,
      repeatRule: input.repeatRule ?? null,
      ...(recurrence !== 'none' ? { recurrenceSeriesId: crypto.randomUUID(), recurrenceIndex: 1 } : {}),
      reminders,
      checklist,
      source: input.source ?? null,
      recurrenceAnchorAt: input.dueAt ?? null,
      customFields: Object.fromEntries(
        Object.entries(input.customFields ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].length > 0)
      ),
      createdAt: now,
      updatedAt: now,
      completedAt: null
    }
    data.tasks.unshift(task)
    this.save(data)
    return task
  }

  update(id: string, patch: TaskUpdateInput): TaskRecord {
    const data = this.load()
    const idx = data.tasks.findIndex(t => t.id === id)
    if (idx === -1) throw new Error('任务不存在。')
    const cur = data.tasks[idx]
    const now = Date.now()
    let reminders = cur.reminders ?? []
    if (patch.reminderTimes !== undefined) {
      const prevMap = new Map(reminders.map(r => [r.at, r.firedAt]))
      reminders = validateReminders(patch.reminderTimes.map(at => ({ at: Math.round(at), firedAt: prevMap.get(Math.round(at)) ?? null })))
    } else if (patch.remindAt !== undefined) {
      reminders = patch.remindAt == null ? [] : validateReminders([{ at: Math.round(patch.remindAt), firedAt: null }])
    }
    const nextCf = patch.customFields
      ? Object.fromEntries(
          Object.entries({ ...cur.customFields, ...patch.customFields }).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].length > 0)
        )
      : cur.customFields
    const nextTitle = patch.title !== undefined ? patch.title.trim() : cur.title
    if (!nextTitle) throw new Error('任务标题不能为空。')
    const nextRecurrence = patch.recurrence ?? cur.recurrence
    const nextDueAt = patch.dueAt !== undefined ? patch.dueAt : cur.dueAt
    const updated: TaskRecord = {
      ...cur,
      title: nextTitle,
      note: patch.note !== undefined ? (patch.note ?? '') : cur.note,
      projectId: patch.projectId !== undefined ? patch.projectId : cur.projectId,
      priority: patch.priority ?? cur.priority,
      startAt: patch.startAt !== undefined ? patch.startAt : cur.startAt,
      dueAt: nextDueAt,
      remindAt: reminders[0]?.at ?? null,
      reminders,
      recurrence: nextRecurrence,
      repeatRule: patch.repeatRule !== undefined ? patch.repeatRule : cur.repeatRule,
      recurrenceAnchorAt: patch.preserveAnchor ? cur.recurrenceAnchorAt : (nextDueAt ?? cur.recurrenceAnchorAt),
      checklist: patch.checklist !== undefined ? validateTaskChecklist(patch.checklist) : cur.checklist,
      customFields: nextCf,
      updatedAt: now
    }
    data.tasks[idx] = updated
    this.save(data)
    return updated
  }

  setChecklistItemDone(id: string, itemId: string, done: boolean): TaskRecord {
    const data = this.load()
    const idx = data.tasks.findIndex(t => t.id === id)
    if (idx === -1) throw new Error('任务不存在。')
    const cur = data.tasks[idx]
    const items = cur.checklist ?? []
    if (!items.some(c => c.id === itemId)) throw new Error('任务子项不存在。')
    const updated: TaskRecord = {
      ...cur,
      checklist: items.map(c => (c.id === itemId ? { ...c, done } : c)),
      updatedAt: Date.now()
    }
    data.tasks[idx] = updated
    this.save(data)
    return updated
  }

  setStatus(id: string, status: TaskStatus, options?: TaskStatusChangeOptions): TaskRecord {
    const data = this.load()
    const idx = data.tasks.findIndex(t => t.id === id)
    if (idx === -1) throw new Error('任务不存在。')
    const cur = data.tasks[idx]
    const now = Date.now()
    const wasActive = isTaskActive(cur)
    const targetActive = isTaskActiveStatus(status)
    const scope = options?.scope === 'series' ? 'series' : 'single'

    if (targetActive) {
      const updated: TaskRecord = { ...cur, status, completedAt: null, updatedAt: now }
      data.tasks[idx] = updated
      this.save(data)
      return updated
    }

    const isSeriesStop = scope === 'series' && (status === 'abandoned' || status === 'cancelled') && cur.recurrence !== 'none'
    if (isSeriesStop) {
      const seriesId = cur.recurrenceSeriesId
      data.tasks = data.tasks.map(t => {
        if (t.id === id || (seriesId && t.recurrenceSeriesId === seriesId && isTaskActive(t))) {
          return { ...t, status, completedAt: t.completedAt ?? now, updatedAt: now }
        }
        return t
      })
      this.save(data)
      return data.tasks.find(t => t.id === id)!
    }

    const closed: TaskRecord = { ...cur, status, completedAt: wasActive ? now : (cur.completedAt ?? now), updatedAt: now }
    data.tasks[idx] = closed

    // Spawn next recurrence occurrence when closing a single active occurrence
    if (wasActive && cur.recurrence !== 'none' && cur.dueAt != null) {
      const rule = repeatRuleFor(cur.recurrence, cur.repeatRule ?? null)
      const anchor = cur.recurrenceAnchorAt ?? cur.dueAt
      const base = rule?.basis === 'completed' ? now : cur.dueAt
      const nextDue = nextTaskOccurrence(base, cur.recurrence, cur.repeatRule ?? null, anchor, base, cur.recurrenceIndex ?? 1)
      const withinUntil = !rule?.until || (nextDue != null && nextDue <= rule.until)
      const withinCount = !rule?.count || (cur.recurrenceIndex ?? 1) < rule.count
      if (nextDue != null && withinUntil && withinCount) {
        const delta = nextDue - cur.dueAt
        const nextReminders = (cur.reminders ?? []).map(r => ({ at: r.at + delta, firedAt: null }))
        const nextTask: TaskRecord = {
          ...cur,
          id: crypto.randomUUID(),
          status: 'open',
          startAt: cur.startAt != null ? cur.startAt + delta : null,
          dueAt: nextDue,
          remindAt: nextReminders[0]?.at ?? null,
          remindFiredAt: null,
          reminders: nextReminders,
          recurrenceSeriesId: cur.recurrenceSeriesId ?? cur.id,
          recurrenceIndex: (cur.recurrenceIndex ?? 1) + 1,
          checklist: (cur.checklist ?? []).map(c => ({
            ...c,
            done: false,
            ...(c.dueAt != null ? { dueAt: c.dueAt + delta } : {}),
            ...(c.reminders?.length ? { reminders: c.reminders.map(r => ({ at: r.at + delta, firedAt: null })) } : {})
          })),
          createdAt: now,
          updatedAt: now,
          completedAt: null
        }
        data.tasks.unshift(nextTask)
      }
    }

    this.save(data)
    return closed
  }

  complete(id: string): TaskRecord {
    return this.setStatus(id, 'done', { scope: 'single' })
  }

  reopen(id: string): TaskRecord {
    return this.setStatus(id, 'open', { scope: 'single' })
  }

  remove(id: string, options?: { mode?: TaskDeleteMode }): void {
    const data = this.load()
    const target = data.tasks.find(t => t.id === id)
    if (!target) return
    const now = Date.now()
    if (options?.mode === 'series' && target.recurrenceSeriesId) {
      const seriesTasks = data.tasks.filter(t => t.recurrenceSeriesId === target.recurrenceSeriesId && (isTaskActive(t) || t.id === id))
      const ids = new Set(seriesTasks.map(t => t.id))
      data.tasks = data.tasks.filter(t => !ids.has(t.id))
      for (const task of seriesTasks) {
        data.trash.unshift({
          entry: { id: crypto.randomUUID(), kind: 'task', name: task.title, deletedAt: now, taskCount: 1 },
          payload: { task }
        })
      }
    } else {
      data.tasks = data.tasks.filter(t => t.id !== id)
      data.trash.unshift({
        entry: { id: crypto.randomUUID(), kind: 'task', name: target.title, deletedAt: now, taskCount: 1 },
        payload: { task: target }
      })
    }
    this.save(data)
  }

  completeOverdue(ids: string[]): void {
    const data = this.load()
    const idSet = new Set(ids)
    const now = Date.now()
    data.tasks = data.tasks.map(t => (idSet.has(t.id) ? { ...t, status: 'done', completedAt: now, updatedAt: now } : t))
    this.save(data)
  }

  deleteOverdue(ids: string[]): void {
    const data = this.load()
    const idSet = new Set(ids)
    const now = Date.now()
    const removed = data.tasks.filter(t => idSet.has(t.id))
    data.tasks = data.tasks.filter(t => !idSet.has(t.id))
    for (const task of removed) {
      data.trash.unshift({
        entry: { id: crypto.randomUUID(), kind: 'task', name: task.title, deletedAt: now, taskCount: 1 },
        payload: { task }
      })
    }
    this.save(data)
  }

  // ---- Projects & Groups ----

  projects(): TaskProject[] {
    return this.load().projects
  }

  createProject(name: string, groupId?: string | null): TaskProject {
    const clean = name.trim()
    if (!clean) throw new Error('清单名称不能为空。')
    const data = this.load()
    const project: TaskProject = {
      id: crypto.randomUUID(),
      name: clean,
      groupId: groupId ?? data.groups.find(g => g.isDefault)?.id ?? null,
      isFavorite: false,
      excludeFromUnplanned: false,
      icon: null,
      color: null,
      createdAt: Date.now()
    }
    data.projects.push(project)
    this.save(data)
    return project
  }

  patchProject(id: string, patch: Partial<TaskProject> & { archived?: boolean }): TaskProject {
    const data = this.load()
    const idx = data.projects.findIndex(p => p.id === id)
    if (idx === -1) throw new Error('清单不存在。')
    const cur = data.projects[idx]
    const updated: TaskProject = {
      ...cur,
      ...(patch.name !== undefined ? { name: patch.name.trim() || cur.name } : {}),
      ...(patch.groupId !== undefined ? { groupId: patch.groupId } : {}),
      ...(patch.isFavorite !== undefined ? { isFavorite: patch.isFavorite } : {}),
      ...(patch.excludeFromUnplanned !== undefined ? { excludeFromUnplanned: patch.excludeFromUnplanned } : {}),
      ...(patch.defaultTaskKind !== undefined ? { defaultTaskKind: patch.defaultTaskKind, excludeFromUnplanned: patch.defaultTaskKind === 'idea' } : {}),
      ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
      ...(patch.color !== undefined ? { color: patch.color } : {}),
      ...(patch.archived !== undefined ? { archivedAt: patch.archived ? Date.now() : undefined } : {})
    }
    data.projects[idx] = updated
    this.save(data)
    return updated
  }

  applyTaskKindToProject(projectId: string, kind: import('@chopchop/shared').TaskKind): { updated: number } {
    const data = this.load()
    const now = Date.now()
    const endDay = (() => { const d = new Date(now); d.setHours(23, 59, 0, 0); return d.getTime() })()
    let updated = 0
    data.tasks = data.tasks.map(t => {
      if (!isTaskActive(t) || t.projectId !== projectId) return t
      updated += 1
      if (kind === 'idea') {
        return { ...t, kind: 'idea', startAt: null, dueAt: null, remindAt: null, reminders: [], recurrence: 'none', repeatRule: null, updatedAt: now }
      }
      if (kind === 'todo') {
        return { ...t, kind: 'todo', recurrence: 'none', repeatRule: null, updatedAt: now }
      }
      if (kind === 'habit') {
        const dueAt = t.dueAt ?? endDay
        const recurrence = t.recurrence === 'none' ? 'daily' : t.recurrence
        return { ...t, kind: 'habit', startAt: null, dueAt, recurrence, repeatRule: { frequency: 'daily', interval: 1, basis: 'scheduled', missPolicy: 'expire' }, updatedAt: now }
      }
      const dueAt = t.dueAt ?? endDay
      const recurrence = t.recurrence === 'none' ? 'weekly' : t.recurrence
      return { ...t, kind: 'routine', dueAt, recurrence, repeatRule: { frequency: 'weekly', interval: 1, basis: 'scheduled', missPolicy: 'overdue' }, updatedAt: now }
    })
    this.save(data)
    return { updated }
  }

  applyTaskKindToGroup(groupId: string, kind: import('@chopchop/shared').TaskKind): { updated: number } {
    const data = this.load()
    const matchingProjectIds = new Set(
      data.projects
        .filter(p => !p.archivedAt && p.groupId === groupId && (!p.defaultTaskKind || p.defaultTaskKind === kind))
        .map(p => p.id)
    )
    let total = 0
    for (const pid of matchingProjectIds) {
      total += this.applyTaskKindToProject(pid, kind).updated
    }
    return { updated: total }
  }

  deleteProject(id: string): void {
    const data = this.load()
    const project = data.projects.find(p => p.id === id)
    if (!project || project.isDefault) return
    const tasks = data.tasks.filter(t => t.projectId === id)
    data.projects = data.projects.filter(p => p.id !== id)
    data.tasks = data.tasks.filter(t => t.projectId !== id)
    data.trash.unshift({
      entry: { id: crypto.randomUUID(), kind: 'project', name: project.name, deletedAt: Date.now(), taskCount: tasks.length },
      payload: { project, tasks }
    })
    this.save(data)
  }

  groups(): TaskGroup[] {
    return this.load().groups
  }

  createGroup(name: string): TaskGroup {
    const clean = name.trim()
    if (!clean) throw new Error('分组名称不能为空。')
    const data = this.load()
    const group: TaskGroup = { id: crypto.randomUUID(), name: clean, icon: null, color: null }
    data.groups.push(group)
    this.save(data)
    return group
  }

  patchGroup(id: string, patch: Partial<TaskGroup>): TaskGroup {
    const data = this.load()
    const idx = data.groups.findIndex(g => g.id === id)
    if (idx === -1) throw new Error('分组不存在。')
    const cur = data.groups[idx]
    const updated: TaskGroup = {
      ...cur,
      ...(patch.name !== undefined ? { name: patch.name.trim() || cur.name } : {}),
      ...(patch.defaultTaskKind !== undefined ? { defaultTaskKind: patch.defaultTaskKind } : {}),
      ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
      ...(patch.color !== undefined ? { color: patch.color } : {})
    }
    data.groups[idx] = updated
    this.save(data)
    return updated
  }

  deleteGroup(id: string, deleteContents = false): void {
    const data = this.load()
    const group = data.groups.find(g => g.id === id)
    if (!group || group.isDefault) return
    const defaultGroupId = data.groups.find(g => g.isDefault)?.id ?? null
    data.groups = data.groups.filter(g => g.id !== id)
    const groupProjects = data.projects.filter(p => p.groupId === id)
    let removedTasks: TaskRecord[] = []
    if (deleteContents) {
      const pIds = new Set(groupProjects.map(p => p.id))
      removedTasks = data.tasks.filter(t => t.projectId && pIds.has(t.projectId))
      data.projects = data.projects.filter(p => !pIds.has(p.id))
      data.tasks = data.tasks.filter(t => !t.projectId || !pIds.has(t.projectId))
    } else {
      data.projects = data.projects.map(p => (p.groupId === id ? { ...p, groupId: defaultGroupId } : p))
    }
    data.trash.unshift({
      entry: { id: crypto.randomUUID(), kind: 'group', name: group.name, deletedAt: Date.now(), taskCount: removedTasks.length },
      payload: { group, projects: deleteContents ? groupProjects : [], tasks: removedTasks }
    })
    this.save(data)
  }

  // ---- Views & Fields ----

  views(): TaskView[] {
    return this.load().views
  }

  createView(input: TaskViewInput): TaskView {
    const data = this.load()
    const now = Date.now()
    const view: TaskView = {
      id: crypto.randomUUID(),
      name: input.name.trim() || '自定义视图',
      groupId: input.groupId ?? null,
      projectIds: input.projectIds ?? [],
      priorities: input.priorities ?? [],
      dueRange: input.dueRange ?? 'any',
      createdAt: now,
      updatedAt: now
    }
    data.views.push(view)
    this.save(data)
    return view
  }

  updateView(id: string, patch: Partial<TaskViewInput>): TaskView {
    const data = this.load()
    const idx = data.views.findIndex(v => v.id === id)
    if (idx === -1) throw new Error('视图不存在。')
    const cur = data.views[idx]
    const updated: TaskView = {
      ...cur,
      ...(patch.name !== undefined ? { name: patch.name.trim() || cur.name } : {}),
      ...(patch.groupId !== undefined ? { groupId: patch.groupId } : {}),
      ...(patch.projectIds !== undefined ? { projectIds: patch.projectIds } : {}),
      ...(patch.priorities !== undefined ? { priorities: patch.priorities } : {}),
      ...(patch.dueRange !== undefined ? { dueRange: patch.dueRange } : {}),
      updatedAt: Date.now()
    }
    data.views[idx] = updated
    this.save(data)
    return updated
  }

  deleteView(id: string): void {
    const data = this.load()
    data.views = data.views.filter(v => v.id !== id)
    this.save(data)
  }

  fields(): TaskSelectField[] {
    return this.load().fields
  }

  createField(input: TaskSelectFieldInput): TaskSelectField {
    const data = this.load()
    const now = Date.now()
    const field: TaskSelectField = {
      id: crypto.randomUUID(),
      name: input.name.trim() || '自定义字段',
      options: (input.options ?? []).map(name => ({ id: crypto.randomUUID(), name: name.trim() })).filter(o => o.name),
      createdAt: now,
      updatedAt: now
    }
    data.fields.push(field)
    this.save(data)
    return field
  }

  updateField(id: string, patch: TaskSelectFieldUpdateInput): TaskSelectField {
    const data = this.load()
    const idx = data.fields.findIndex(f => f.id === id)
    if (idx === -1) throw new Error('字段不存在。')
    const cur = data.fields[idx]
    const options = patch.options
      ? patch.options
          .map(o => (typeof o === 'string' ? { id: crypto.randomUUID(), name: o.trim() } : { id: o.id || crypto.randomUUID(), name: o.name.trim() }))
          .filter(o => o.name)
      : cur.options
    const updated: TaskSelectField = {
      ...cur,
      name: patch.name !== undefined ? (patch.name.trim() || cur.name) : cur.name,
      options,
      updatedAt: Date.now()
    }
    data.fields[idx] = updated
    this.save(data)
    return updated
  }

  deleteField(id: string): void {
    const data = this.load()
    data.fields = data.fields.filter(f => f.id !== id)
    this.save(data)
  }

  // ---- Trash ----

  trash(): TaskTrashEntry[] {
    return this.load().trash.map(t => t.entry)
  }

  restoreTrash(id: string): void {
    const data = this.load()
    const item = data.trash.find(t => t.entry.id === id)
    if (!item) return
    data.trash = data.trash.filter(t => t.entry.id !== id)
    if (item.payload.group && !data.groups.some(g => g.id === item.payload.group!.id)) {
      data.groups.push(item.payload.group)
    }
    if (item.payload.project && !data.projects.some(p => p.id === item.payload.project!.id)) {
      data.projects.push(item.payload.project)
    }
    for (const p of item.payload.projects ?? []) {
      if (!data.projects.some(x => x.id === p.id)) data.projects.push(p)
    }
    if (item.payload.task && !data.tasks.some(t => t.id === item.payload.task!.id)) {
      data.tasks.unshift(item.payload.task)
    }
    for (const t of item.payload.tasks ?? []) {
      if (!data.tasks.some(x => x.id === t.id)) data.tasks.unshift(t)
    }
    this.save(data)
  }

  purgeTrash(id: string): void {
    const data = this.load()
    data.trash = data.trash.filter(t => t.entry.id !== id)
    this.save(data)
  }

  // ---- Local Backup Export / Import ----

  buildBackupJson(settings: TaskUISettings): string {
    const data = this.load()
    return JSON.stringify({
      format: 'chopchop-tasks',
      version: 1,
      schemaVersion: 14,
      createdAt: Date.now(),
      settings,
      localGuestSnapshot: data,
      tables: {
        task_groups: data.groups.map(g => ({ id: g.id, name: g.name, icon: g.icon ?? null, color: g.color ?? null, created_at: Date.now() })),
        task_projects: data.projects.map(p => ({ id: p.id, name: p.name, group_id: p.groupId ?? null, is_favorite: p.isFavorite ? 1 : 0, exclude_from_unplanned: p.excludeFromUnplanned ? 1 : 0, icon: p.icon ?? null, color: p.color ?? null, archived_at: p.archivedAt ?? null, created_at: p.createdAt })),
        task_fields: data.fields.map(f => ({ id: f.id, name: f.name, options: JSON.stringify(f.options), created_at: f.createdAt, updated_at: f.updatedAt })),
        task_views: data.views.map(v => ({ id: v.id, name: v.name, group_id: v.groupId ?? null, project_ids: JSON.stringify(v.projectIds), priorities: JSON.stringify(v.priorities), due_range: v.dueRange, created_at: v.createdAt, updated_at: v.updatedAt })),
        tasks: data.tasks.map(t => ({
          id: t.id, title: t.title, note: t.note, project_id: t.projectId, priority: t.priority, status: t.status,
          start_at: t.startAt ?? null, due_at: t.dueAt, remind_at: t.remindAt, remind_fired_at: t.remindFiredAt,
          recurrence: t.recurrence, repeat_rule: t.repeatRule ? JSON.stringify(t.repeatRule) : null,
          reminders: JSON.stringify(t.reminders ?? []), checklist: JSON.stringify(t.checklist ?? []),
          custom_fields: JSON.stringify(t.customFields ?? {}), created_at: t.createdAt, updated_at: t.updatedAt, completed_at: t.completedAt
        })),
        task_trash: []
      }
    }, null, 2)
  }

  registerBackupPreview(raw: string): TaskBackupPreview {
    let parsed: {
      format?: string
      createdAt?: number
      tables?: { tasks?: unknown[]; task_projects?: unknown[]; task_trash?: unknown[] }
    }
    try {
      parsed = JSON.parse(raw) as typeof parsed
    } catch {
      throw new Error('备份文件不是有效的 JSON，请选择 ChopChop 导出的备份文件。')
    }
    if ((parsed.format !== 'chopchop-tasks' && parsed.format !== 'chouyu-tasks') || !parsed.tables) {
      throw new Error('请选择有效的 ChopChop 任务备份 JSON 文件。')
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
  }

  restoreFromBackupToken(token: string): TaskUISettings {
    const raw = this.pendingBackups.get(token)
    if (!raw) throw new Error('备份预览已失效，请重新选择备份文件。')
    this.pendingBackups.delete(token)
    const parsed = JSON.parse(raw) as {
      settings?: TaskUISettings
      localGuestSnapshot?: GuestStoreData
      tables?: {
        task_groups?: Record<string, unknown>[]
        task_projects?: Record<string, unknown>[]
        task_fields?: Record<string, unknown>[]
        task_views?: Record<string, unknown>[]
        tasks?: Record<string, unknown>[]
      }
    }
    if (parsed.localGuestSnapshot) {
      this.save(parsed.localGuestSnapshot)
    } else if (parsed.tables) {
      const groups: TaskGroup[] = (parsed.tables.task_groups ?? []).map((g, i) => ({
        id: String(g.id),
        name: String(g.name),
        isDefault: i === 0,
        icon: g.icon != null ? String(g.icon) : null,
        color: g.color != null ? String(g.color) : null
      }))
      const projects: TaskProject[] = (parsed.tables.task_projects ?? []).map((p, i) => ({
        id: String(p.id),
        name: String(p.name),
        groupId: p.group_id != null ? String(p.group_id) : null,
        isDefault: i === 0,
        isFavorite: Number(p.is_favorite) === 1,
        excludeFromUnplanned: Number(p.exclude_from_unplanned) === 1,
        icon: p.icon != null ? String(p.icon) : null,
        color: p.color != null ? String(p.color) : null,
        archivedAt: p.archived_at != null ? Number(p.archived_at) : undefined,
        createdAt: Number(p.created_at ?? Date.now())
      }))
      const tasks: TaskRecord[] = (parsed.tables.tasks ?? []).map(t => ({
        id: String(t.id),
        title: String(t.title ?? ''),
        note: String(t.note ?? ''),
        projectId: t.project_id != null ? String(t.project_id) : null,
        priority: (t.priority === 'high' || t.priority === 'low' ? t.priority : 'medium'),
        status: normalizeTaskStatus(t.status),
        startAt: t.start_at != null ? Number(t.start_at) : null,
        dueAt: t.due_at != null ? Number(t.due_at) : null,
        remindAt: t.remind_at != null ? Number(t.remind_at) : null,
        remindFiredAt: t.remind_fired_at != null ? Number(t.remind_fired_at) : null,
        recurrence: (typeof t.recurrence === 'string' ? t.recurrence : 'none') as TaskRecord['recurrence'],
        repeatRule: typeof t.repeat_rule === 'string' ? JSON.parse(t.repeat_rule) : null,
        reminders: typeof t.reminders === 'string' ? JSON.parse(t.reminders) : [],
        checklist: typeof t.checklist === 'string' ? JSON.parse(t.checklist) : [],
        source: null,
        recurrenceAnchorAt: t.due_at != null ? Number(t.due_at) : null,
        customFields: typeof t.custom_fields === 'string' ? JSON.parse(t.custom_fields) : {},
        createdAt: Number(t.created_at ?? Date.now()),
        updatedAt: Number(t.updated_at ?? Date.now()),
        completedAt: t.completed_at != null ? Number(t.completed_at) : null
      }))
      this.save({
        seeded: true,
        groups: groups.length ? groups : defaultSeed().groups,
        projects: projects.length ? projects : defaultSeed().projects,
        tasks,
        views: [],
        fields: [],
        trash: []
      })
    }
    return parsed.settings ?? { preferences: '{}', layoutOrder: '{}', selection: 'today' }
  }
}
