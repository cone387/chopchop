import { foldOverdueOccurrences, OverdueCount, OverdueDetails } from './OverdueTaskCards'
import TaskList from './TaskList'
import { useTaskDrafts } from './useTaskDrafts'
import { emptyDraft, draftFromTask, toInputDate } from './taskDraftSubmission'
import { useTaskCommands, type TaskToastNotice } from './useTaskCommands'
import { useTaskData } from './useTaskData'
import { ChecklistDisplayContext } from './TaskCardChecklist'
import TaskFieldEditor, { type EditableTaskField } from './TaskFieldEditor'

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import type { DashboardRange, TaskDueRange, TaskGroup, TaskKind, TaskPriority, TaskProject, TaskRecord, TaskSelectField, TaskSelectFieldUpdateInput, TaskSortMode, TaskView, TaskUpdateInput } from '@chopchop/shared'
import { DUE_RANGE_LABELS, PRIORITY_LABELS, TASK_KIND_LABELS, TASK_SORT_LABELS, compareTasks, isTaskActive, isTaskActiveStatus, isTaskClosed, isTaskClosedStatus, isUnplanned, isOverdue, matchesTaskKeyword, matchesTaskSchedule, matchesTaskView, parseTaskLocally, repeatRuleFor, resolveDefaultTaskKind, resolveEffectiveGroupId, sortTasks, taskScheduleBounds } from '@chopchop/shared'
import TasksBoard, { groupTasks, type BoardGroupMode } from './TasksBoard'
import TaskStatsView from './TaskStatsView'
import { useModalFocusTrap } from '../common/useModalFocusTrap'
import TaskEditorDialog, { type TaskDraft as Draft } from './TaskEditorDialog'
import TaskFieldsDialog from './TaskFieldsDialog'
import TaskCollectionDialog from './TaskCollectionDialog'
import TaskDisplayGroupDialog from './TaskDisplayGroupDialog'
import TaskTrashDialog from './TaskTrashDialog'
import TaskBackupDialog from './TaskBackupDialog'
import TaskViewManageDialog from './TaskViewManageDialog'
import ShortcutsHelpModal from './ShortcutsHelpModal'
import type { TaskConversionDraft } from './taskNavigation'
import type { TaskSource } from '@chopchop/shared'
import TaskSourceDialog from './TaskSourceDialog'

import TaskIcon, { type IconName } from './TaskIcon'
import ThemedSelect from '../common/ThemedSelect'
import CollectionIcon from './CollectionIcon'
import useTaskMenus from './useTaskMenus'
import useTaskLayoutOrder from './useTaskLayoutOrder'
import useTaskViewPreferences from './useTaskViewPreferences'
import useSidebarSplit from './useSidebarSplit'
import useSidebarWidth from './useSidebarWidth'
import useSidebarCollapsedGroups from './useSidebarCollapsedGroups'
import { SMART_VIEWS, SMART_ICONS, SMART_DESCRIPTIONS, emptyViewDraft, readInitialSelection, TASK_SELECTION_KEY, type ViewDraft, type NavEntry } from './taskViewConstants'
import { applyTaskOrder, assignTaskToGroup, moveTaskInOrder, recommendedTaskPreferences } from './taskViewPreferences'
import { defaultTaskNavConfig, normalizeTaskNavConfig, parseTaskNavConfig, TASK_VIEW_CONFIG_KEY, type TaskNavConfig } from './taskViewConfig'
import { GROUP_LABELS, taskGroupMove, type BoardColumn } from './taskGrouping'
import { useConfirm } from '../common/ConfirmProvider'
import { playTodayClearedSound } from '../../utils/sound'
import { formatShortcut } from '../../utils/platform'
import { chopchopClient } from '../../api/client'
import './Tasks.css'

import type { TaskSelection as Selection, SmartTaskView as SmartView } from './taskData'

export default function TasksView({ active, focusTaskId, searchRequest, conversionRequest, taskOpenRequest, projectSelectRequest, viewCommand, createRequest, onOpenSearch, onRequestConsumed, onOpenChat, sidebarTitle, sidebarFooter, externalQuery, onExternalQueryChange, externalSidebarCollapsed, hideSidebarHeader, quickAddEnabled = true, onToggleQuickAdd, flattenDefaultGroup = true }: { active: boolean; focusTaskId?: string; searchRequest?: { id: string; done: boolean; query: string; projectId?: string; nonce: number }; conversionRequest?: { id: number; draft: TaskConversionDraft }; taskOpenRequest?: { id: number; taskId: string }; projectSelectRequest?: { id: number; projectId: string }; viewCommand?: { id: number; type: 'select-view' | 'toggle-mode' | 'open-shortcuts'; view?: 'today' | 'unplanned' | 'overdue' | 'stats' | 'all' }; createRequest?: number; onOpenSearch?: () => void; onRequestConsumed?: () => void; onOpenChat?: (id: string) => Promise<void>; sidebarTitle?: ReactNode; sidebarFooter?: ReactNode; externalQuery?: string; onExternalQueryChange?: (value: string) => void; externalSidebarCollapsed?: boolean; hideSidebarHeader?: boolean; quickAddEnabled?: boolean; onToggleQuickAdd?: (enabled: boolean) => void; flattenDefaultGroup?: boolean }) {
  const consumedTaskOpen = useRef<number | undefined>(undefined)
  const consumedProjectSelect = useRef<number | undefined>(undefined)
  const consumedViewCommand = useRef<number | undefined>(undefined)
  const [fieldEdit, setFieldEdit] = useState<{ task: TaskRecord; field: EditableTaskField } | null>(null)
  const editField = (task: TaskRecord, field: EditableTaskField) => { setError(''); setFieldEdit({ task, field }) }
  const [sourcePreview, setSourcePreview] = useState<TaskSource | null>(null)
  const consumedConversion = useRef<number | undefined>(undefined)
  const layoutOrder = useTaskLayoutOrder()
  const confirm = useConfirm()
  const menusRef = useTaskMenus(active)
  const sidebarRef = useRef<HTMLElement>(null)
  const sidebarSplit = useSidebarSplit(sidebarRef)
  const { closedSidebarGroups, toggleSidebarGroup, sidebarGroupError } = useSidebarCollapsedGroups()
  const [internalSidebarCollapsed, setSidebarCollapsed] = useState(false)
  const sidebarCollapsed = externalSidebarCollapsed !== undefined ? externalSidebarCollapsed : internalSidebarCollapsed
  const sidebarToggleRef = useRef<HTMLButtonElement>(null)
  const toggleSidebar = () => {
    setSidebarCollapsed(value => !value)
    requestAnimationFrame(() => sidebarToggleRef.current?.focus())
  }
  const viewNavRef = useRef<HTMLDivElement>(null)
  const [fitCount, setFitCount] = useState(Number.POSITIVE_INFINITY)
  const [selection, setSelection] = useState<Selection>(readInitialSelection)
  const navigationSelection = selection === 'tomorrow' ? 'today' : selection === 'nextWeek' ? 'week' : selection
  const weekPeriod = selection === 'nextWeek' ? 'nextWeek' : 'week'
  useEffect(() => { try { localStorage.setItem(TASK_SELECTION_KEY, navigationSelection) } catch { /* Preferences report storage errors separately. */ } }, [navigationSelection])
  const [internalQuery, setInternalQuery] = useState('')
  const query = externalQuery !== undefined ? externalQuery : internalQuery
  const setQuery = (next: string) => {
    setInternalQuery(next)
    onExternalQueryChange?.(next)
  }
  const { sidebarWidth, resizingSidebar, startSidebarResize, resetSidebarWidth } = useSidebarWidth()
  const [error, setError] = useState('')
  const preferences = useTaskViewPreferences(selection)
  const { mode, listGrouped, hideEmptyGroups, groupMode, groupFieldId, sortMode, hiddenFields, taskOrder, customGroups } = preferences.value
  const [temporaryPriorities, setTemporaryPriorities] = useState<TaskPriority[]>([])
  const [temporaryProjects, setTemporaryProjects] = useState<string[]>([])
  const [temporaryDue, setTemporaryDue] = useState<TaskDueRange>('any')
  const statusFilter = preferences.value.statusFilter
  const effectiveStatus = selection === 'done' ? 'done' : selection === 'stats' ? 'open' : statusFilter
  const isTransitionBusyRef = useRef<() => boolean>(() => false)
  const { tasks, setTasks, doneTasks, setDoneTasks, totalDone, setTotalDone, matchedDone, setDoneLimit, loading, hasLoaded, projects, setProjects,
    views, setViews, fields, groups, setGroups, quarantineNotice, activeView, filterPriorities, filterProjects,
    filterDue, doneCounts, changeSeq, reloadRef, flushPendingSync, requestDeferredSync } = useTaskData({ selection, setSelection, query, groupMode,
    groupFieldId, customGroups, effectiveStatus, temporaryPriorities, temporaryProjects, temporaryDue,
    isSyncDeferred: () => isTransitionBusyRef.current(), onError: setError }, active)
  const [toast, setToast] = useState<(TaskToastNotice & { nonce: number; duration: number }) | null>(null)
  const [toastPaused, setToastPaused] = useState(false)
  const toastRemainingRef = useRef(0)
  const toastStartedAtRef = useRef(0)
  const [highlightedTaskId, setHighlightedTaskId] = useState<string | null>(null)
  const highlightTimerRef = useRef<number | null>(null)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(() => new Set())
  const lastSelectedIdRef = useRef<string | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [todayDoneCount, setTodayDoneCount] = useState(0)
  const [todayCelebration, setTodayCelebration] = useState(false)
  const todayCelebrationTimer = useRef<number | null>(null)

  const flashTask = (id: string) => {
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current)
    setHighlightedTaskId(id)
    requestAnimationFrame(() => {
      taskRefs.current[id]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    })
    highlightTimerRef.current = window.setTimeout(() => {
      highlightTimerRef.current = null
      setHighlightedTaskId(current => (current === id ? null : current))
    }, 1600)
  }

  const showNotice = (value: string | TaskToastNotice) => {
    const notice = typeof value === 'string' ? (value ? { text: value } : null) : value.text ? value : null
    if (!notice) {
      setToast(null)
      return
    }
    const duration = (notice.undoAction || notice.undoTaskId) ? 4400 : 3200
    toastRemainingRef.current = duration
    setToastPaused(false)
    setToast({ ...notice, nonce: Date.now() + Math.random(), duration })
  }
  useEffect(() => {
    if (!toast) return
    if (toastPaused) return
    const waitMs = Math.max(200, toastRemainingRef.current || toast.duration)
    toastStartedAtRef.current = Date.now()
    const timer = window.setTimeout(() => setToast(null), waitMs)
    return () => {
      window.clearTimeout(timer)
      const elapsed = Date.now() - toastStartedAtRef.current
      toastRemainingRef.current = Math.max(0, waitMs - elapsed)
    }
  }, [toast, toastPaused])
  useEffect(() => {
    if (!active || (!toast?.undoAction && !toast?.undoTaskId)) return
    const onUndoKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'z') return
      const target = event.target as HTMLElement | null
      if (target && (target.closest('input, textarea, select, [contenteditable="true"]') || document.querySelector('dialog:modal, .tasks-dialog'))) return
      event.preventDefault()
      const action = toast.undoAction
      const id = toast.undoTaskId
      setToast(null)
      if (action) action()
      else if (id) reopen(id)
    }
    window.addEventListener('keydown', onUndoKey)
    return () => window.removeEventListener('keydown', onUndoKey)
  }, [active, toast])
  useEffect(() => () => {
    if (todayCelebrationTimer.current !== null) window.clearTimeout(todayCelebrationTimer.current)
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current)
  }, [])
  const boardGroupMode: BoardGroupMode = groupMode === 'field' && !fields.some(field => field.id === groupFieldId) ? 'priority' : groupMode
  const isGroupedLayout = mode === 'board' || listGrouped
  const exitOnComplete = effectiveStatus === 'open'
    || (effectiveStatus === 'all' && isGroupedLayout && (boardGroupMode === 'status' || boardGroupMode === 'overdue' || boardGroupMode === 'completed'))
  const exitOnReopen = effectiveStatus === 'done'
    || (effectiveStatus === 'all' && isGroupedLayout && (boardGroupMode === 'status' || boardGroupMode === 'overdue' || boardGroupMode === 'completed'))
  const checkTodayClearedRef = useRef<(completedTask: TaskRecord, delayMs: number) => void>(() => {})
  const {
    actionLock, actionPending, performAction, complete, reopen, setStatus, remove,
    beginExit, trackMutation, isTransitionBusy,
    completingTasks, closingTasks, reopeningTasks, exitingTasks
  } = useTaskCommands({
    reload: (silent?: boolean) => reloadRef.current(silent),
    changeSeq, tasks, setTasks, doneTasks, setDoneTasks, setTotalDone, exitOnComplete, exitOnReopen,
    onTaskCompleted: (task, delayMs) => checkTodayClearedRef.current(task, delayMs),
    onSettled: flushPendingSync,
    onNeedsSync: requestDeferredSync,
    onError: setError, onNotice: showNotice, confirm
  })
  isTransitionBusyRef.current = isTransitionBusy
  const postponeTask = (task: TaskRecord, target: 'tomorrow' | 'nextWeek') => {
    const [dayStart] = taskScheduleBounds(target, Date.now())
    const targetDay = new Date(dayStart)
    const oldDue = task.dueAt !== null ? new Date(task.dueAt) : null
    const nextDue = new Date(
      targetDay.getFullYear(),
      targetDay.getMonth(),
      targetDay.getDate(),
      oldDue ? oldDue.getHours() : 9,
      oldDue ? oldDue.getMinutes() : 0,
      0,
      0
    ).getTime()
    const nextStart = task.startAt != null && task.dueAt !== null
      ? nextDue - (task.dueAt - task.startAt)
      : task.startAt
    const shiftedReminders = task.dueAt !== null && task.reminders?.length
      ? task.reminders.map(r => r.at + (nextDue - task.dueAt!))
      : undefined
    const optimisticUpdated: TaskRecord = {
      ...task,
      dueAt: nextDue,
      startAt: nextStart,
      ...(shiftedReminders ? { reminders: shiftedReminders.map(at => ({ at, firedAt: null })) } : {}),
      updatedAt: Date.now()
    }
    const willLeave = !matchesKeywordAndFilter(optimisticUpdated) || !matchesSelection(optimisticUpdated, selection)

    let finalized = false
    let undone = false
    let serverSaved: TaskRecord | null = null
    let cancelExit = () => {}

    const commitLocal = () => {
      if (undone || finalized) return
      finalized = true
      const record = serverSaved ?? optimisticUpdated
      setTasks(current => current.map(item => (item.id === task.id ? record : item)))
    }

    const request = trackMutation(
      window.electronAPI.tasks.update(task.id, {
        dueAt: nextDue,
        ...(nextStart !== task.startAt ? { startAt: nextStart } : {}),
        ...(shiftedReminders ? { reminderTimes: shiftedReminders } : {}),
        expectedUpdatedAt: task.updatedAt
      })
    )

    const undoPostpone = () => {
      if (undone) return
      undone = true
      cancelExit()
      setTasks(current => current.map(item => (item.id === task.id ? task : item)))
      showNotice('已撤销推迟。')
      const restore = () => window.electronAPI.tasks.update(task.id, {
        dueAt: task.dueAt,
        ...(nextStart !== task.startAt ? { startAt: task.startAt ?? null } : {}),
        ...(shiftedReminders ? { reminderTimes: (task.reminders ?? []).map(r => r.at) } : {})
      })
      void trackMutation(request.then(restore, restore))
        .then(saved => {
          setTasks(current => current.map(item => (item.id === saved.id ? saved : item)))
        })
        .catch(reason => {
          setError(reason instanceof Error ? reason.message : String(reason))
        })
    }

    showNotice({
      text: target === 'tomorrow' ? '已推迟到明天' : '已推迟到下周',
      undoAction: undoPostpone,
      tone: 'info'
    })

    if (willLeave) {
      cancelExit = beginExit([task], 'postpone', commitLocal)
    } else {
      commitLocal()
    }

    void request.then(saved => {
      if (undone) return
      serverSaved = saved
      if (finalized) {
        setTasks(current => current.map(item => (item.id === saved.id ? saved : item)))
      }
    }).catch(reason => {
      if (undone) return
      cancelExit()
      if (finalized) {
        setTasks(current => current.map(item => (item.id === task.id ? task : item)))
      }
      showNotice('')
      setError(reason instanceof Error ? reason.message : String(reason))
    })
  }

  const setTaskPriority = (task: TaskRecord, priority: TaskPriority) => {
    if (task.priority === priority) return
    const prevTasks = tasks
    const prevDone = doneTasks
    const apply = (list: TaskRecord[]) => list.map(item => item.id === task.id ? { ...item, priority, updatedAt: Date.now() } : item)
    if (isTaskClosed(task)) setDoneTasks(apply)
    else setTasks(apply)
    void trackMutation(window.electronAPI.tasks.update(task.id, { priority, expectedUpdatedAt: task.updatedAt }))
      .then(saved => {
        if (isTaskClosed(saved)) setDoneTasks(current => current.map(item => item.id === saved.id ? saved : item))
        else setTasks(current => current.map(item => item.id === saved.id ? saved : item))
      })
      .catch(reason => {
        setTasks(prevTasks)
        setDoneTasks(prevDone)
        setError(reason instanceof Error ? reason.message : String(reason))
      })
  }

  const duplicateTask = (task: TaskRecord) => {
    void trackMutation(window.electronAPI.tasks.create({
      title: `${task.title}（副本）`,
      note: task.note,
      projectId: task.projectId,
      priority: task.priority,
      startAt: task.startAt ?? null,
      dueAt: task.dueAt,
      reminderTimes: (task.reminders ?? []).map(r => r.at),
      recurrence: task.recurrence,
      repeatRule: task.repeatRule ?? null,
      customFields: task.customFields,
      checklist: task.checklist?.map(item => ({ ...item, id: crypto.randomUUID(), done: false }))
    })).then(created => {
      setTasks(current => [created, ...current.filter(item => item.id !== created.id)])
      flashTask(created.id)
      showNotice('已复制任务。')
    }).catch(reason => {
      setError(reason instanceof Error ? reason.message : String(reason))
    })
  }

  const completingMode: 'exit' | 'stay' = exitOnComplete ? 'exit' : 'stay'
  const reopeningMode: 'exit' | 'stay' = exitOnReopen ? 'exit' : 'stay'
  const [navConfig, setNavConfig] = useState<TaskNavConfig>(() => { try { return parseTaskNavConfig(localStorage.getItem(TASK_VIEW_CONFIG_KEY)) } catch { return defaultTaskNavConfig() } })
  const [navStorageError, setNavStorageError] = useState('')
  const nav = normalizeTaskNavConfig(navConfig, views)
  useEffect(() => {
    try { localStorage.setItem(TASK_VIEW_CONFIG_KEY, JSON.stringify(nav)); setNavStorageError('') }
    catch { setNavStorageError('视图导航配置暂时无法保存，重启后可能恢复默认。') }
  }, [nav])
  const [displayGroupDraft, setDisplayGroupDraft] = useState<{ id: string; name: string } | null>(null)
  useEffect(() => { setDisplayGroupDraft(null) }, [selection])
  const setMode = (value: 'list' | 'board') => preferences.set('mode', value)
  const setGroupFieldId = (value: string | null) => preferences.set('groupFieldId', value)
  const setSortMode = (value: TaskSortMode) => preferences.set('sortMode', value)
  const setHiddenFields = (value: string[] | ((current: string[]) => string[])) => preferences.set('hiddenFields', value)
  const [viewDraft, setViewDraft] = useState<ViewDraft | null>(null)
  const viewDialogRef = useRef<HTMLDivElement>(null)
  useModalFocusTrap(viewDialogRef, Boolean(viewDraft))
  const [statsRange, setStatsRange] = useState<DashboardRange>(7)
  const [manageViewsOpen, setManageViewsOpen] = useState(false)
  const [viewFilterSaving, setViewFilterSaving] = useState(false)
  const viewFilterSavePending = useRef(false)
  const saveViewFilters = async (patch: Partial<Pick<TaskView, 'priorities' | 'projectIds' | 'dueRange'>>) => {
    if (!activeView || viewFilterSavePending.current) return
    const id = activeView.id
    viewFilterSavePending.current = true
    setViewFilterSaving(true); setError('')
    try {
      const saved = await window.electronAPI.tasks.updateView(id, patch)
      setViews(current => current.map(view => view.id === id ? saved : view))
      reloadRef.current()
    } catch (reason) { setError(String(reason)) }
    finally { viewFilterSavePending.current = false; setViewFilterSaving(false) }
  }
  const setFilterPriorities = (value: TaskPriority[]) => { if (activeView) void saveViewFilters({ priorities: value }); else setTemporaryPriorities(value) }
  const setFilterProjects = (value: string[]) => { if (activeView) void saveViewFilters({ projectIds: value }); else setTemporaryProjects(value) }
  const setFilterDue = (value: TaskDueRange) => { if (activeView) void saveViewFilters({ dueRange: value }); else setTemporaryDue(value) }
  const setStatusFilter = (value: 'open' | 'done' | 'all') => preferences.set('statusFilter', value)
  const filterCount = Number(filterPriorities.length > 0) + Number(filterProjects.length > 0) + Number(filterDue !== 'any')
  const clearFilters = () => { setTemporaryPriorities([]); setTemporaryProjects([]); setTemporaryDue('any') }
  const clearCurrentFilters = () => { if (activeView) void saveViewFilters({ priorities: [], projectIds: [], dueRange: 'any' }); else clearFilters() }
  const displayFields = fields.filter(field => !hiddenFields.includes(field.id))
  const groupRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const [revealGroupId, setRevealGroupId] = useState<string | null>(null)
  const [groupRenaming, setGroupRenaming] = useState<TaskGroup | null>(null)
  const [projectEditing, setProjectEditing] = useState<TaskProject | null>(null)
  const [newGroup, setNewGroup] = useState<string | null>(null)
  const [projectGroupId, setProjectGroupId] = useState('')
  const [draftIcon, setDraftIcon] = useState<string | null>(null)
  const [draftColor, setDraftColor] = useState<string | null>(null)
  const [draftDefaultTaskKind, setDraftDefaultTaskKind] = useState<TaskKind | null>(null)
  const [applyKindBusy, setApplyKindBusy] = useState(false)
  const [projectBusy, setProjectBusy] = useState(false)
  const [newProject, setNewProject] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; name: string; original: string; favorite: boolean } | null>(null)
  const [fieldsOpen, setFieldsOpen] = useState(false)
  const [trashOpen, setTrashOpen] = useState(false)
  const [backupOpen, setBackupOpen] = useState(false)
  const taskRefs = useRef<Record<string, HTMLLIElement | null>>({})
  useEffect(() => {
    if (!revealGroupId || sidebarCollapsed) return
    const element = groupRefs.current[revealGroupId]
    if (!element) return
    element.scrollIntoView({ block: 'nearest' })
    setRevealGroupId(null)
  }, [revealGroupId, sidebarCollapsed, groups])

  useEffect(() => { if (focusTaskId) { setSelection('all'); setQuery(''); clearFilters(); preferences.update('all', { mode: 'list', statusFilter: 'open' }) } }, [focusTaskId])
  useEffect(() => {
    if (!searchRequest) return
    const targetSelection: Selection = searchRequest.projectId ? `project:${searchRequest.projectId}` : searchRequest.done ? 'done' : 'all'
    setSelection(targetSelection); setQuery(searchRequest.done ? searchRequest.query : ''); clearFilters(); preferences.update(targetSelection, { mode: 'list', statusFilter: searchRequest.done ? 'done' : 'open' })
  }, [searchRequest])
  useEffect(() => {
    if (!active || !focusTaskId) return
    const element = taskRefs.current[focusTaskId]
    if (!element) return
    element.scrollIntoView({ block: 'center' })
    element.focus({ preventScroll: true })
  }, [active, focusTaskId, tasks, doneTasks, selection, searchRequest])

  const now = Date.now()
  useEffect(() => {
    const pushTrayCounts = () => {
      const ts = Date.now()
      const excludedIds = new Set(
        projects.filter(p => p.archivedAt || resolveDefaultTaskKind(p.id, projects, groups) === 'idea').map(p => p.id)
      )
      const archivedIds = new Set(projects.filter(p => p.archivedAt).map(p => p.id))
      let overdueCount = 0
      let unplannedCount = 0
      for (const t of tasks) {
        if (!isTaskActive(t)) continue
        if (t.projectId && archivedIds.has(t.projectId)) continue
        if (isOverdue(t, ts)) {
          overdueCount += 1
        } else if (isUnplanned(t) && (!t.projectId || !excludedIds.has(t.projectId))) {
          unplannedCount += 1
        }
      }
      window.chopchopDesktop?.setTrayTaskCounts?.({ overdueCount, unplannedCount })
    }
    pushTrayCounts()
    const timer = window.setInterval(pushTrayCounts, 30_000)
    return () => window.clearInterval(timer)
  }, [tasks, projects, groups])
  const matchesSelection = (task: TaskRecord, target: Selection): boolean => {
    if (target.startsWith('project:')) return task.projectId === target.slice('project:'.length)
    if (target !== 'done' && projects.some(project => project.id === task.projectId && project.archivedAt)) return false
    if (target.startsWith('view:')) {
      const view = views.find(item => item.id === target.slice('view:'.length))
      return view ? matchesTaskView(task, view, now, projects) : false
    }
    if (target === 'today' || target === 'tomorrow' || target === 'week' || target === 'nextWeek') return matchesTaskSchedule(task, target, now)
    // Other scopes keep their existing date filters when browsing closed tasks.
    if (isTaskClosed(task)) task = { ...task, status: 'open' }
    if (target === 'overdue') return isOverdue(task, now)
    if (target === 'unplanned') {
      if (!isUnplanned(task)) return false
      if (task.projectId && resolveDefaultTaskKind(task.projectId, projects, groups) === 'idea') return false
      return true
    }
    if (target === 'done') return false
    return true
  }
  const keyword = query.trim().toLocaleLowerCase()
  const matchesKeywordAndFilter = (task: TaskRecord): boolean =>
    matchesTaskKeyword(task, keyword) &&
    (Boolean(activeView) || matchesTaskView({ ...task, status: 'open' }, { priorities: filterPriorities, projectIds: filterProjects, dueRange: filterDue }, now))
  const completingList = Object.values(completingTasks)
  const closingList = Object.values(closingTasks).map(entry => entry.task)
  const exitingOpenList = Object.values(exitingTasks).filter(entry => isTaskActive(entry.task)).map(entry => entry.task)
  const exitingDoneList = Object.values(exitingTasks).filter(entry => isTaskClosed(entry.task)).map(entry => entry.task)
  const reopeningList = Object.values(reopeningTasks)
  const openHoldMap = new Map<string, TaskRecord>()
  for (const item of [...completingList, ...closingList, ...exitingOpenList]) openHoldMap.set(item.id, item)
  const doneHoldMap = new Map<string, TaskRecord>()
  for (const item of [...reopeningList, ...exitingDoneList]) doneHoldMap.set(item.id, item)
  const openTasksForView = (openHoldMap.size === 0
    ? tasks
    : [
        ...tasks.map(task => openHoldMap.get(task.id) ?? task),
        ...Array.from(openHoldMap.values()).filter(item => !tasks.some(task => task.id === item.id))
      ]
  ).filter(task => !(task.id in reopeningTasks))
  const doneTasksForView = (doneHoldMap.size === 0
    ? doneTasks
    : [
        ...doneTasks.map(task => doneHoldMap.get(task.id) ?? task),
        ...Array.from(doneHoldMap.values()).filter(item => !doneTasks.some(task => task.id === item.id))
      ]
  ).filter(task => !(task.id in completingTasks) && !(task.id in closingTasks))
  const visible = (effectiveStatus === 'done' ? [] : openTasksForView).filter(task => matchesKeywordAndFilter(task) && matchesSelection(task, selection))
    .sort((a, b) => compareTasks(a, b, now))
  // Recheck the current scope while its paginated history request is still in flight.
  const doneVisible = effectiveStatus !== 'open'
    ? sortTasks(
        doneTasksForView.filter(task => matchesKeywordAndFilter(task) && (selection === 'done' || matchesSelection(task, selection))),
        'completed',
        now
      )
    : []
  const todayRemainingOpen = tasks.filter(task =>
    isTaskActive(task) &&
    !(task.id in completingTasks) &&
    !(task.id in closingTasks) &&
    !(task.id in exitingTasks) &&
    matchesSelection(task, 'today')
  ).length
  checkTodayClearedRef.current = (completedTask, delayMs) => {
    if (selection !== 'today' || query.trim() || filterCount > 0) return
    const remaining = tasks.filter(task =>
      task.id !== completedTask.id &&
      !(task.id in completingTasks) &&
      !(task.id in closingTasks) &&
      !(task.id in exitingTasks) &&
      isTaskActive(task) &&
      matchesSelection(task, 'today')
    ).length
    if (remaining === 0) {
      if (todayCelebrationTimer.current !== null) window.clearTimeout(todayCelebrationTimer.current)
      todayCelebrationTimer.current = window.setTimeout(() => {
        todayCelebrationTimer.current = null
        setTodayCelebration(true)
        playTodayClearedSound()
      }, Math.max(0, delayMs))
    }
  }
  const hasCompleteTodayDoneLocally = selection === 'today' && effectiveStatus !== 'open' && doneTasks.length >= matchedDone
  const localTodayDoneCount = hasCompleteTodayDoneLocally
    ? doneTasks.filter(task => task.status === 'done' && matchesTaskSchedule(task, 'today', now)).length
    : null
  useEffect(() => {
    if (!active || selection !== 'today' || hasCompleteTodayDoneLocally) return
    let cancelled = false
    void window.electronAPI.tasks.statistics(7)
      .then(stat => {
        if (cancelled) return
        const latest = stat.days[stat.days.length - 1]
        setTodayDoneCount(latest?.completed ?? 0)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [active, selection, hasCompleteTodayDoneLocally, tasks.length, doneTasks.length, totalDone])

  useEffect(() => {
    if (selection !== 'today' || todayRemainingOpen > 0) {
      if (todayCelebrationTimer.current !== null) {
        window.clearTimeout(todayCelebrationTimer.current)
        todayCelebrationTimer.current = null
      }
      setTodayCelebration(false)
    }
  }, [selection, todayRemainingOpen])
  const sortedByMode = sortTasks([...visible, ...(selection === 'done' ? [] : doneVisible)], sortMode, now)
  const sorted = sortMode === 'manual' ? applyTaskOrder(sortedByMode, taskOrder) : sortedByMode
  const countFor = (target: Selection) => {
    if (target === 'done') return selection === 'done' && (Boolean(keyword) || filterCount > 0) ? matchedDone : totalDone
    const scope = target === navigationSelection ? selection : target
    return tasks.filter(task => isTaskActive(task) && matchesKeywordAndFilter(task) && matchesSelection(task, scope)).length
  }
  const { draft, setDraft, busy, setBusy, taskDialogRef, submitDraft } = useTaskDrafts({ active, preferences, menusRef,
    fields, projectBusy, selection, effectiveStatus, matchesKeywordAndFilter, matchesSelection,
    onTaskSaved: (saved, { isCreate, statusScope, statusChanged }) => {
      const wasOpen = tasks.some(t => t.id === saved.id)
      const wasDone = doneTasks.some(t => t.id === saved.id)
      if (isTaskActive(saved)) {
        setTasks(current => (current.some(t => t.id === saved.id) ? current.map(t => (t.id === saved.id ? saved : t)) : [saved, ...current]))
        if (wasDone) {
          setDoneTasks(current => current.filter(t => t.id !== saved.id))
          setTotalDone(c => Math.max(0, c - 1))
        }
      } else {
        setDoneTasks(current => (current.some(t => t.id === saved.id) ? current.map(t => (t.id === saved.id ? saved : t)) : [saved, ...current]))
        if (wasOpen) {
          setTasks(current => current.filter(t => t.id !== saved.id))
          setTotalDone(c => c + 1)
        }
      }
      if (isCreate && matchesKeywordAndFilter(saved) && matchesSelection(saved, selection)) {
        flashTask(saved.id)
      }
      if (statusScope === 'series' || (statusChanged && saved.recurrence !== 'none')) {
        requestDeferredSync()
      }
    },
    reload: () => reloadRef.current(true), onError: setError, onNotice: showNotice, confirm })
  useEffect(() => {
    if (!active || (!draft && !viewDraft && !fieldsOpen && !manageViewsOpen)) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || draft || document.querySelector('dialog:modal')) return
      event.preventDefault()
      event.stopPropagation()
      if (!busy && !projectBusy) {
        if (fieldsOpen) setFieldsOpen(false)
        else if (manageViewsOpen) setManageViewsOpen(false)
        else if (viewDraft) setViewDraft(null)
        // The task editor handles Escape and unsaved changes itself.
      }
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [active, draft, viewDraft, fieldsOpen, manageViewsOpen, busy, projectBusy])
  const deleteOverdueSeries = async (seriesId: string, members: TaskRecord[]) => {
    if (!await confirm({ title: '删除逾期记录', message: `将这 ${members.length} 期逾期记录移入回收站？不会计入已完成统计，之后可从回收站恢复。`, confirmLabel: `删除全部 ${members.length} 期` })) return
    const ids = new Set(members.map(task => task.id))
    const prevTasks = tasks
    setTasks(current => current.filter(t => !ids.has(t.id)))
    setDetailSeries(null)
    void trackMutation(window.electronAPI.tasks.deleteOverdue(seriesId, [...ids])).catch(reason => {
      setTasks(prevTasks)
      setError(`删除逾期记录失败：${String(reason)}`)
    })
  }
  const completeOverdueSeries = (seriesId: string, members: TaskRecord[]) => {
    const ids = new Set(members.map(task => task.id))
    const prevTasks = tasks
    const prevDone = doneTasks
    const doneAt = Date.now()
    const completed = members.map(t => ({ ...t, status: 'done' as const, completedAt: doneAt, updatedAt: doneAt }))
    setTasks(current => current.filter(t => !ids.has(t.id)))
    setDoneTasks(current => [...completed, ...current.filter(t => !ids.has(t.id))])
    setTotalDone(c => c + completed.length)
    setDetailSeries(null)
    void trackMutation(window.electronAPI.tasks.completeOverdue(seriesId, [...ids])).catch(reason => {
      setTasks(prevTasks)
      setDoneTasks(prevDone)
      setTotalDone(c => Math.max(0, c - completed.length))
      setError(`完成逾期记录失败：${String(reason)}`)
    })
  }
  const archiveProject = (project: TaskProject) => {
    void performAction(async () => {
      await window.electronAPI.tasks.archiveProject(project.id, true)
      setSelection(current => current === `project:${project.id}` ? 'all' : current)
    })
  }
  const removeProject = async (project: TaskProject) => {
    if (!await confirm({ title: '删除清单', message: `将清单「${project.name}」及其中的全部任务（包括已完成任务）移入回收站？之后可以一起恢复。`, confirmLabel: '删除清单和任务' })) return
    void performAction(async () => {
      await window.electronAPI.tasks.deleteProject(project.id)
      setSelection(current => current === `project:${project.id}` ? 'all' : current)
    })
  }
  const submitProject = (event: FormEvent) => {
    event.preventDefault()
    const name = newProject?.trim()
    if (!name || projectBusy) return
    setProjectBusy(true); setError('')
    const chosenIcon = draftIcon
    const chosenColor = draftColor
    const chosenKind = draftDefaultTaskKind
    void window.electronAPI.tasks.createProject(name, projectGroupId || null)
      .then(async created => {
        if ((chosenIcon || chosenColor) && window.electronAPI.tasks.setProjectAppearance) {
          await window.electronAPI.tasks.setProjectAppearance(created.id, { icon: chosenIcon, color: chosenColor })
        }
        if (chosenKind && window.electronAPI.tasks.setProjectDefaultTaskKind) {
          await window.electronAPI.tasks.setProjectDefaultTaskKind(created.id, chosenKind)
        }
        setNewProject(null); setDraftIcon(null); setDraftColor(null); setDraftDefaultTaskKind(null); reloadRef.current()
      })
      .catch(reason => setError(String(reason))).finally(() => setProjectBusy(false))
  }
  const submitProjectEdit = (event: FormEvent) => {
    event.preventDefault()
    if (!projectEditing || projectBusy) return
    const name = projectEditing.name.trim()
    if (!name) return
    const original = projects.find(p => p.id === projectEditing.id)
    if (!original) { setProjectEditing(null); return }
    const nextGroupId = projectEditing.isDefault ? (original.groupId ?? null) : (projectEditing.groupId ?? null)
    const nextIcon = projectEditing.icon ?? null
    const nextColor = projectEditing.color ?? null
    const nextDefaultKind = projectEditing.defaultTaskKind ?? null
    const prev = projects
    setProjects(current => current.map(item => item.id === projectEditing.id
      ? { ...item, name, groupId: nextGroupId, icon: nextIcon, color: nextColor, defaultTaskKind: nextDefaultKind }
      : item))
    setProjectEditing(null); setError('')
    void (async () => {
      try {
        let saved: TaskProject | null = null
        if (name !== original.name) {
          saved = await window.electronAPI.tasks.renameProject(projectEditing.id, name)
        }
        if (!projectEditing.isDefault && nextGroupId !== (original.groupId ?? null)) {
          saved = await window.electronAPI.tasks.moveProject(projectEditing.id, nextGroupId)
        }
        if ((nextIcon !== (original.icon ?? null) || nextColor !== (original.color ?? null)) && window.electronAPI.tasks.setProjectAppearance) {
          saved = await window.electronAPI.tasks.setProjectAppearance(projectEditing.id, { icon: nextIcon, color: nextColor })
        }
        if (nextDefaultKind !== (original.defaultTaskKind ?? null) && window.electronAPI.tasks.setProjectDefaultTaskKind) {
          saved = await window.electronAPI.tasks.setProjectDefaultTaskKind(projectEditing.id, nextDefaultKind)
        }
        if (saved) setProjects(current => current.map(item => item.id === saved!.id ? saved! : item))
      } catch (reason) {
        setProjects(prev)
        setError(`保存清单失败：${String(reason)}`)
      }
    })()
  }
  const submitGroup = (event: FormEvent) => {
    event.preventDefault()
    if (!newGroup?.trim() || projectBusy) return
    setProjectBusy(true); setError('')
    const chosenIcon = draftIcon
    const chosenColor = draftColor
    const chosenKind = draftDefaultTaskKind
    void window.electronAPI.tasks.createGroup(newGroup.trim())
      .then(async group => {
        let finalGroup = group
        if ((chosenIcon || chosenColor) && window.electronAPI.tasks.setGroupAppearance) {
          finalGroup = await window.electronAPI.tasks.setGroupAppearance(group.id, { icon: chosenIcon, color: chosenColor })
        }
        if (chosenKind && window.electronAPI.tasks.setGroupDefaultTaskKind) {
          finalGroup = await window.electronAPI.tasks.setGroupDefaultTaskKind(group.id, chosenKind)
        }
        setGroups(current => [...current.filter(item => item.id !== finalGroup.id), finalGroup])
        setSidebarCollapsed(false); setRevealGroupId(finalGroup.id)
        setNewGroup(null); setDraftIcon(null); setDraftColor(null); setDraftDefaultTaskKind(null)
        reloadRef.current()
      })
      .catch(reason => setError(String(reason))).finally(() => setProjectBusy(false))
  }

  const submitGroupRename = (event: FormEvent) => {
    event.preventDefault()
    if (!groupRenaming?.name.trim() || projectBusy) return
    const name = groupRenaming.name.trim()
    const original = groups.find(g => g.id === groupRenaming.id)
    if (!original) { setGroupRenaming(null); return }
    const nextIcon = groupRenaming.icon ?? null
    const nextColor = groupRenaming.color ?? null
    const nextDefaultKind = groupRenaming.defaultTaskKind ?? null
    const prev = groups
    setGroups(current => current.map(item => item.id === groupRenaming.id
      ? { ...item, name, icon: nextIcon, color: nextColor, defaultTaskKind: nextDefaultKind }
      : item))
    setGroupRenaming(null); setError('')
    void (async () => {
      try {
        let saved: TaskGroup | null = null
        if (name !== original.name) {
          saved = await window.electronAPI.tasks.renameGroup(groupRenaming.id, name)
        }
        if ((nextIcon !== (original.icon ?? null) || nextColor !== (original.color ?? null)) && window.electronAPI.tasks.setGroupAppearance) {
          saved = await window.electronAPI.tasks.setGroupAppearance(groupRenaming.id, { icon: nextIcon, color: nextColor })
        }
        if (nextDefaultKind !== (original.defaultTaskKind ?? null) && window.electronAPI.tasks.setGroupDefaultTaskKind) {
          saved = await window.electronAPI.tasks.setGroupDefaultTaskKind(groupRenaming.id, nextDefaultKind)
        }
        if (saved) setGroups(current => current.map(item => item.id === saved!.id ? saved! : item))
      } catch (reason) {
        setGroups(prev)
        setError(`保存分组失败：${String(reason)}`)
      }
    })()
  }
  const removeGroup = async (group: TaskGroup) => {
    let deleteContents = true
    if (!await confirm({ title: '删除分组', message: `将分组「${group.name}」移入回收站？勾选下方选项会同时移入其中全部清单（含已归档）和任务（含已完成）。取消勾选则保留清单和任务，并移到默认分组。可从回收站恢复。`, confirmLabel: '删除分组',
      checkbox: { label: '同时删除其中的全部清单和任务', defaultChecked: true, onChange: checked => { deleteContents = checked } }
    })) return
    void performAction(async () => {
      await window.electronAPI.tasks.deleteGroup(group.id, deleteContents)
      if (deleteContents && projects.some(project => project.groupId === group.id && selection === `project:${project.id}`)) setSelection('all')
    })
  }
  const startGroupProject = (group: TaskGroup) => {
    setProjectGroupId(group.id); setNewProject(''); setDraftIcon(null); setDraftColor(null); setDraftDefaultTaskKind(null); setNewGroup(null); setGroupRenaming(null); setProjectEditing(null); setError('')
  }
  const createDraftProject = async (name: string, groupId: string): Promise<TaskProject | null> => {
    if (projectBusy) return null
    setProjectBusy(true); setError('')
    try {
      const project = await window.electronAPI.tasks.createProject(name, groupId)
      setProjects(current => [...current.filter(item => item.id !== project.id), project])
      return project
    } finally { setProjectBusy(false) }
  }

  const submitRename = (event: FormEvent) => {
    event.preventDefault()
    const target = renaming
    setRenaming(null)
    const name = target?.name.trim()
    if (!target || !name || name === target.original) return
    void window.electronAPI.tasks.renameProject(target.id, name).then(() => reloadRef.current()).catch(reason => setError(String(reason)))
  }
  const submitViewDraft = (event: FormEvent) => {
    event.preventDefault()
    if (!viewDraft || busy) return
    const name = viewDraft.name.trim()
    if (!name) { setError('视图名称不能为空。'); return }
    const input = { name, groupId: viewDraft.groupId, projectIds: viewDraft.projectIds, priorities: viewDraft.priorities, dueRange: viewDraft.dueRange }
    setBusy(true); setError('')
    const request = viewDraft.id
      ? window.electronAPI.tasks.updateView(viewDraft.id, input)
      : window.electronAPI.tasks.createView(input)
    void request
      .then(saved => {
        if (!viewDraft.id) {
          preferences.update(`view:${saved.id}`, { sortMode: viewDraft.sortMode ?? 'smart', statusFilter: viewDraft.statusFilter ?? 'open' })
          setViews(current => [...current.filter(view => view.id !== saved.id), saved])
          setSelection(`view:${saved.id}`)
        }
        setViewDraft(null); reloadRef.current()
      })
      .catch(reason => setError(String(reason)))
      .finally(() => setBusy(false))
  }
  const removeView = async (view: TaskView) => {
    if (!await confirm({ title: '删除视图', message: `删除视图「${view.name}」？任务本身不受影响。` })) return
    void performAction(async () => { await window.electronAPI.tasks.deleteView(view.id); setSelection(current => current === `view:${view.id}` ? 'today' : current) })
  }
  const saveField = async (id: string | null, input: TaskSelectFieldUpdateInput): Promise<TaskSelectField> => {
    setBusy(true); setError('')
    try {
      const saved = id
        ? await window.electronAPI.tasks.updateField(id, input)
        : await window.electronAPI.tasks.createField({ name: input.name ?? '', options: input.options?.map(option => typeof option === 'string' ? option : option.name) })
      reloadRef.current()
      return saved
    } catch (reason) {
      setError(String(reason))
      throw reason
    } finally { setBusy(false) }
  }
  const createDraft = (patch: TaskUpdateInput = {}): Draft => {
    const view = selection.startsWith('view:') ? views.find(item => item.id === selection.slice(5)) : undefined
    const candidate = selection.startsWith('project:') ? selection.slice(8) : view?.projectIds.length === 1 ? view.projectIds[0] : ''
    const defaultProjectId = projects.find(project => project.isDefault && !project.archivedAt)?.id ?? projects.find(project => !project.archivedAt)?.id ?? ''
    const baseProjectId = projects.some(project => project.id === candidate && !project.archivedAt) ? candidate : defaultProjectId
    const finalProjectId = patch.projectId ? patch.projectId : baseProjectId
    const viewDueRange = view?.dueRange
    const futurePeriod = selection === 'tomorrow' || selection === 'nextWeek' ? selection : viewDueRange === 'tomorrow' || viewDueRange === 'nextWeek' ? viewDueRange : null
    const defaultDueDate = futurePeriod ? toInputDate(taskScheduleBounds(futurePeriod, Date.now())[0]) : selection === 'today' || selection === 'week' || viewDueRange === 'today' || viewDueRange === 'week' ? toInputDate(Date.now()) : ''
    const priority = filterPriorities.length === 1 ? filterPriorities[0] : view?.priorities.length === 1 ? view.priorities[0] : emptyDraft.priority
    const inheritedKind: TaskKind = patch.kind ?? resolveDefaultTaskKind(finalProjectId || null, projects, groups)
    let dueDate = patch.dueAt != null ? toInputDate(patch.dueAt) : defaultDueDate
    let dueTime = emptyDraft.dueTime
    let recurrence = emptyDraft.recurrence
    let repeatRule = emptyDraft.repeatRule
    if (inheritedKind === 'idea') {
      if (patch.dueAt == null) dueDate = ''
    } else if (inheritedKind === 'habit') {
      if (!dueDate) dueDate = toInputDate(Date.now())
      dueTime = '23:59'
      recurrence = 'daily'
      repeatRule = { ...(repeatRuleFor('daily', null) ?? { frequency: 'daily', interval: 1, basis: 'scheduled' as const }), missPolicy: 'expire' }
    } else if (inheritedKind === 'routine') {
      if (!dueDate) dueDate = toInputDate(Date.now())
      recurrence = 'weekly'
    }
    return {
      ...emptyDraft,
      kind: inheritedKind,
      projectId: finalProjectId,
      dueDate,
      dueTime,
      recurrence,
      repeatRule,
      priority,
      title: patch.title ?? '',
      ...(patch.priority ? { priority: patch.priority } : {}),
      customFields: Object.fromEntries(Object.entries(patch.customFields ?? {}).filter((entry): entry is [string, string] => entry[1] !== null))
    }
  }
  const startCreate = () => { setError(''); setDraft(createDraft()) }
  const [quickAddTitle, setQuickAddTitle] = useState('')
  const [quickAddSmart, setQuickAddSmart] = useState(true)
  const [quickAddBusy, setQuickAddBusy] = useState(false)
  const quickAddInputRef = useRef<HTMLInputElement>(null)
  const quickAddDefaultProjectId = useMemo(() => {
    const view = selection.startsWith('view:') ? views.find(item => item.id === selection.slice(5)) : undefined
    const candidate = selection.startsWith('project:') ? selection.slice(8) : view?.projectIds.length === 1 ? view.projectIds[0] : ''
    const defaultProjectId = projects.find(project => project.isDefault && !project.archivedAt)?.id ?? projects.find(project => !project.archivedAt)?.id ?? ''
    return projects.some(project => project.id === candidate && !project.archivedAt) ? candidate : defaultProjectId
  }, [selection, views, projects])
  const quickAddPreview = useMemo(() => {
    const raw = quickAddTitle.trim()
    if (!quickAddSmart || !raw) return null
    const parsed = parseTaskLocally({
      text: raw,
      defaultProjectId: quickAddDefaultProjectId || null,
      projects: projects.filter(p => !p.archivedAt).map(p => ({ id: p.id, name: p.name }))
    })
    const hasExtras = Boolean(
      parsed.dueAt != null ||
      parsed.priority ||
      (parsed.recurrence && parsed.recurrence !== 'none') ||
      (parsed.projectId && parsed.projectId !== quickAddDefaultProjectId) ||
      parsed.checklist?.length ||
      parsed.reminderTimes?.length
    )
    return hasExtras ? parsed : null
  }, [quickAddSmart, quickAddTitle, quickAddDefaultProjectId, projects])
  const submitQuickAdd = (event: FormEvent) => {
    event.preventDefault()
    const rawText = quickAddTitle.trim()
    if (!rawText || quickAddBusy) return
    const baseDraft = createDraft({ title: rawText })
    if (!baseDraft.projectId) {
      setError('')
      setDraft(baseDraft)
      setQuickAddTitle('')
      setQuickAddSmart(true)
      return
    }
    setQuickAddBusy(true)
    setError('')
    const activeProjectHints = projects.filter(p => !p.archivedAt).map(p => ({ id: p.id, name: p.name }))
    const parsePromise = quickAddSmart
      ? chopchopClient.parseTaskNaturalLanguage({
          text: rawText,
          defaultProjectId: baseDraft.projectId || null,
          projects: activeProjectHints
        })
      : Promise.resolve({ title: rawText, source: 'local' as const, summary: '' })
    void parsePromise
      .then(async parsed => {
        const defaultDueAt = baseDraft.dueDate
          ? new Date(`${baseDraft.dueDate}T${baseDraft.dueTime || '09:00'}`).getTime()
          : null
        const dueAt = 'dueAt' in parsed && parsed.dueAt !== undefined ? parsed.dueAt : defaultDueAt
        const startAt = 'startAt' in parsed ? (parsed.startAt ?? null) : null
        const reminderTimes = 'reminderTimes' in parsed ? (parsed.reminderTimes ?? []) : []
        const saved = await trackMutation(window.electronAPI.tasks.create({
          title: parsed.title || rawText,
          note: ('note' in parsed ? parsed.note : undefined) ?? '',
          projectId: ('projectId' in parsed ? parsed.projectId : undefined) || baseDraft.projectId || null,
          priority: ('priority' in parsed ? parsed.priority : undefined) ?? baseDraft.priority,
          startAt: startAt != null && dueAt != null && startAt > dueAt ? null : startAt,
          dueAt,
          remindAt: reminderTimes[0] ?? null,
          reminderTimes,
          recurrence: ('recurrence' in parsed ? parsed.recurrence : undefined) ?? 'none',
          repeatRule: ('repeatRule' in parsed ? parsed.repeatRule : null) ?? null,
          checklist: (('checklist' in parsed ? parsed.checklist : undefined) ?? []).map(item => ({
            id: crypto.randomUUID(),
            title: item.title,
            done: false,
            dueAt: null,
            reminders: []
          })),
          customFields: Object.fromEntries(fields.map(field => [field.id, baseDraft.customFields[field.id] ?? null]))
        }))
        setQuickAddTitle('')
        setQuickAddSmart(true)
        setTasks(current => [saved, ...current.filter(item => item.id !== saved.id)])
        const hidden = !matchesKeywordAndFilter(saved) || effectiveStatus === 'done' || !matchesSelection(saved, selection)
        if (!hidden) flashTask(saved.id)
        if (hidden) {
          showNotice(parsed.summary ? `已创建（${parsed.summary}），当前视图暂不显示。` : '任务已添加，但当前视图或筛选条件下暂不显示。')
        } else if (parsed.summary) {
          showNotice(parsed.source === 'llm' ? `AI 已解析并创建 · ${parsed.summary}` : `已识别并创建 · ${parsed.summary}`)
        }
        requestAnimationFrame(() => quickAddInputRef.current?.focus())
      })
      .catch(reason => {
        setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => setQuickAddBusy(false))
  }
  const expandQuickAddToDialog = () => {
    const title = quickAddTitle.trim()
    setError('')
    setDraft(createDraft(title ? { title } : {}))
    setQuickAddTitle('')
  }
  useEffect(() => {
    if (!active || !taskOpenRequest || consumedTaskOpen.current === taskOpenRequest.id || !projects.length) return
    consumedTaskOpen.current = taskOpenRequest.id
    onRequestConsumed?.()
    void window.electronAPI.tasks.get(taskOpenRequest.taskId).then(task => {
      if (!task) { showNotice('任务已删除或不在当前数据中，可到回收站查看。'); return }
      setSelection(task.projectId ? `project:${task.projectId}` : 'all')
      setQuery(''); clearFilters(); setError(''); setDraft(draftFromTask(task))
      flashTask(task.id)
    }).catch(reason => setError(String(reason)))
  }, [active, taskOpenRequest, projects.length])
  useEffect(() => {
    if (!active || !viewCommand || consumedViewCommand.current === viewCommand.id) return
    consumedViewCommand.current = viewCommand.id
    onRequestConsumed?.()
    if (viewCommand.type === 'select-view' && viewCommand.view) {
      setSelection(viewCommand.view)
      if (viewCommand.view === 'overdue' || viewCommand.view === 'unplanned') {
        setQuery('')
        clearFilters()
        preferences.update(viewCommand.view, { statusFilter: 'open' })
      }
    } else if (viewCommand.type === 'toggle-mode') {
      if (selection !== 'done' && selection !== 'stats') {
        setMode(mode === 'list' ? 'board' : 'list')
      }
    } else if (viewCommand.type === 'open-shortcuts') {
      setShortcutsOpen(true)
    }
  }, [active, viewCommand, selection, mode])
  useEffect(() => {
    if (!active || !projectSelectRequest || consumedProjectSelect.current === projectSelectRequest.id) return
    consumedProjectSelect.current = projectSelectRequest.id
    onRequestConsumed?.()
    setSelection(`project:${projectSelectRequest.projectId}`)
    setQuery(''); clearFilters(); setError('')
  }, [active, projectSelectRequest])
  useEffect(() => {
    if (!active || !conversionRequest || consumedConversion.current === conversionRequest.id || !projects.length) return
    consumedConversion.current = conversionRequest.id
    onRequestConsumed?.()
    const value = conversionRequest.draft
    setError(''); setDraft({ ...emptyDraft, projectId: projects.find(project => project.isDefault && !project.archivedAt)?.id ?? projects.find(project => !project.archivedAt)?.id ?? '', title: value.title.slice(0, 200), note: value.note.slice(0, 2000), source: value.source })
  }, [active, conversionRequest, projects])
  const removeField = async (field: TaskSelectField) => {
    if (busy) return
    setBusy(true); setError('')
    try {
      await window.electronAPI.tasks.deleteField(field.id)
      if (groupFieldId === field.id) setGroupFieldId(null)
      reloadRef.current()
    } catch (reason) { setError(String(reason)) }
    finally { setBusy(false) }
  }

  const startNewGroup = () => { setNewGroup(''); setDraftIcon(null); setDraftColor(null); setDraftDefaultTaskKind(null); setNewProject(null); setGroupRenaming(null); setProjectEditing(null); setError('') }
  const startDisplayGroup = () => { setDisplayGroupDraft({ id: '', name: '' }); setError('') }
  const saveDisplayGroup = (name: string): string | void => {
    if (!displayGroupDraft) return
    if (customGroups.some(group => group.id !== displayGroupDraft.id && group.name === name)) return '当前视图已有同名分组。'
    const id = displayGroupDraft.id || crypto.randomUUID()
    preferences.update(selection, current => ({ ...current, listGrouped: true, groupMode: 'custom', groupFieldId: null,
      customGroups: displayGroupDraft.id ? current.customGroups.map(group => group.id === id ? { ...group, name } : group) : [...current.customGroups, { id, name, taskIds: [] }]
    }))
    setDisplayGroupDraft(null)
  }
  const deleteDisplayGroup = async (id: string) => {
    const group = customGroups.find(item => item.id === id)
    if (!group) return
    const scope = selection
    if (!await confirm({ title: '删除任务分组', message: `删除「${group.name}」？组内任务会保留并移到当前视图的“未分组”。`, confirmLabel: '删除分组' })) return
    preferences.update(scope, current => ({ ...current, customGroups: current.customGroups.filter(item => item.id !== id) }))
  }
  const renameDisplayGroup = (id: string) => {
    const group = customGroups.find(item => item.id === id)
    if (boardGroupMode === 'custom' && group) setDisplayGroupDraft({ id, name: group.name })
  }
  const renderDisplayGroupActions = (id: string) => {
    const group = customGroups.find(item => item.id === id)
    if (boardGroupMode !== 'custom' || !group) return null
    return <details className="tasks-item-menu tasks-display-group-menu">
      <summary aria-label={`管理任务分组 ${group.name}`} title="管理任务分组"><TaskIcon name="more" /></summary>
      <div className="tasks-item-menu-popover">
        <button type="button" onClick={() => renameDisplayGroup(id)}>重命名分组</button>
        <button type="button" className="tasks-item-menu-danger" onClick={() => void deleteDisplayGroup(id)}>删除分组</button>
      </div>
    </details>
  }
  const consumedCreate = useRef(0)
  useEffect(() => {
    if (!createRequest || createRequest === consumedCreate.current) return
    consumedCreate.current = createRequest
    startCreate()
  }, [createRequest])

  const openProject = (id: string) => setSelection(`project:${id}`)
  const groupingValue = (mode === 'list' || selection === 'done') && !listGrouped ? 'none' : boardGroupMode === 'field' ? `field:${groupFieldId ?? ''}` : boardGroupMode

  const applyGrouping = (value: string) => {
    setDisplayGroupDraft(null)
    preferences.update(selection, value === 'none' ? { listGrouped: false } : {
      listGrouped: true,
      groupMode: value.startsWith('field:') ? 'field' : value as BoardGroupMode,
      groupFieldId: value.startsWith('field:') ? value.slice('field:'.length) : null,
      ...(value === 'status' ? { statusFilter: 'all' as const } : {})
    })
  }
  const restoreRecommendedGrouping = () => {
    const recommended = recommendedTaskPreferences(selection)
    preferences.update(selection, { listGrouped: recommended.listGrouped, groupMode: recommended.groupMode,
      groupFieldId: null, sortMode: recommended.sortMode, statusFilter: recommended.statusFilter, taskOrder: [] })
    layoutOrder.save(JSON.stringify([selection, recommended.groupMode, null]), [])
    setCollapsedGroups({}); clearFilters()
  }
  const closeCollectionDialog = () => { setNewGroup(null); setNewProject(null); setGroupRenaming(null); setProjectEditing(null); setDraftIcon(null); setDraftColor(null); setDraftDefaultTaskKind(null); setError('') }
  const collectionDialogOpen = newGroup !== null || newProject !== null || groupRenaming !== null || projectEditing !== null

  const orderedTasks = selection === 'done' ? (sortMode === 'manual' ? applyTaskOrder(doneVisible, taskOrder) : sortTasks(doneVisible, sortMode, now)) : sorted
  const { cards: listTasks, counts: overdueCounts, series } = foldOverdueOccurrences(orderedTasks, tasks, now, focusTaskId)
  const [detailSeries, setDetailSeries] = useState<string | null>(null)
  const detailMembers = detailSeries ? series.get(detailSeries) : undefined
  if (detailSeries && (!detailMembers || detailMembers.length < 2)) setDetailSeries(null)
  const renderOverdueCount = (task: TaskRecord) => {
    const count = overdueCounts.get(task.id)
    return count ? <OverdueCount count={count} onClick={() => setDetailSeries(task.recurrenceSeriesId!)} /> : null
  }
  const columnOrderScope = JSON.stringify([selection, boardGroupMode, boardGroupMode === 'field' ? groupFieldId : null])
  const orderedGroups = layoutOrder.sort('sidebar:groups', groups, group => group.id)
  const sidebarGroupIds = orderedGroups.map(group => group.id)
  const orderedProjects = orderedGroups.flatMap(group => layoutOrder.sort(`sidebar:projects:${group.id}`, projects.filter(project => resolveEffectiveGroupId(project, groups) === group.id).sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault))), project => project.id))
  const groupingProjects = [...orderedProjects, ...projects.filter(project => !orderedProjects.some(item => item.id === project.id))]
  const listColumns = layoutOrder.sort(columnOrderScope, groupTasks(listTasks, groupingProjects, fields, boardGroupMode, groupFieldId, now, customGroups, doneCounts, weekPeriod), column => column.key)
    .filter(column => !hideEmptyGroups || (boardGroupMode === 'custom' && Boolean(column.key)) || column.totalCount > 0 || column.tasks.length > 0)
    .map(column => boardGroupMode === 'status' && isTaskClosedStatus(column.key) && sortMode !== 'manual' ? { ...column, tasks: sortTasks(column.tasks, 'completed', now) } : column)
  const columnIds = listColumns.map(column => column.key)
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})
  const [favoriteSaving, setFavoriteSaving] = useState<string[]>([])
  const favoritePending = useRef(new Set<string>())
  const favoriteProjects = orderedProjects.filter(project => project.isFavorite && !project.archivedAt)
  const toggleFavorite = async (project: TaskProject) => {
    if (favoritePending.current.has(project.id)) return
    favoritePending.current.add(project.id)
    setFavoriteSaving([...favoritePending.current])
    const prev = projects
    const nextFav = !project.isFavorite
    setProjects(current => current.map(item => item.id === project.id ? { ...item, isFavorite: nextFav } : item))
    try {
      const saved = await window.electronAPI.tasks.favoriteProject(project.id, nextFav)
      setProjects(current => current.map(item => item.id === saved.id ? saved : item))
    } catch (reason) {
      setProjects(prev)
      setError(`喜欢状态保存失败：${String(reason)}`)
    } finally { favoritePending.current.delete(project.id); setFavoriteSaving([...favoritePending.current]) }
  }

  const applyCollectionTaskKind = async () => {
    if (applyKindBusy) return
    if (projectEditing) {
      const parentGroup = projectEditing.groupId ? groups.find(g => g.id === projectEditing.groupId) : undefined
      const effectiveKind: TaskKind = projectEditing.defaultTaskKind ?? parentGroup?.defaultTaskKind ?? 'todo'
      const kindLabel = TASK_KIND_LABELS[effectiveKind]
      const extraWarn = effectiveKind === 'idea'
        ? '转为愿望模式会清空这些任务已有的截止时间、提醒与重复规则。'
        : effectiveKind === 'habit'
          ? '转为习惯模式会补齐每日打卡周期与今日截止时间。'
          : effectiveKind === 'routine'
            ? '转为周期必办模式会补齐重复周期与截止时间。'
            : '转为待办模式会移除重复规则，保留已有日期与提醒。'
      if (!await confirm({
        title: `应用「${kindLabel}」到现有任务`,
        message: `将清单「${projectEditing.name}」下所有未完成任务统一转换为「${kindLabel}」？${extraWarn}`,
        confirmLabel: '确认应用'
      })) return
      setApplyKindBusy(true); setError('')
      try {
        const original = projects.find(p => p.id === projectEditing.id)
        const nextDefaultKind = projectEditing.defaultTaskKind ?? null
        if (original && nextDefaultKind !== (original.defaultTaskKind ?? null) && window.electronAPI.tasks.setProjectDefaultTaskKind) {
          const saved = await window.electronAPI.tasks.setProjectDefaultTaskKind(projectEditing.id, nextDefaultKind)
          setProjects(current => current.map(item => item.id === saved.id ? saved : item))
        }
        const res = await window.electronAPI.tasks.applyProjectDefaultTaskKind?.(projectEditing.id, effectiveKind)
        reloadRef.current()
        showNotice(`已将 ${res?.updated ?? 0} 条未完成任务转为「${kindLabel}」。`)
      } catch (reason) {
        setError(`应用失败：${String(reason)}`)
      } finally {
        setApplyKindBusy(false)
      }
      return
    }
    if (groupRenaming) {
      const effectiveKind: TaskKind = groupRenaming.defaultTaskKind ?? 'todo'
      const kindLabel = TASK_KIND_LABELS[effectiveKind]
      const extraWarn = effectiveKind === 'idea'
        ? '转为愿望模式会清空这些任务已有的截止时间、提醒与重复规则。'
        : effectiveKind === 'habit'
          ? '转为习惯模式会补齐每日打卡周期与今日截止时间。'
          : effectiveKind === 'routine'
            ? '转为周期必办模式会补齐重复周期与截止时间。'
            : '转为待办模式会移除重复规则，保留已有日期与提醒。'
      if (!await confirm({
        title: `应用「${kindLabel}」到分组下现有任务`,
        message: `将分组「${groupRenaming.name}」下所有跟随分组默认的未完成任务统一转换为「${kindLabel}」（单独设置了其他模式的清单不受影响）？${extraWarn}`,
        confirmLabel: '确认应用'
      })) return
      setApplyKindBusy(true); setError('')
      try {
        const original = groups.find(g => g.id === groupRenaming.id)
        const nextDefaultKind = groupRenaming.defaultTaskKind ?? null
        if (original && nextDefaultKind !== (original.defaultTaskKind ?? null) && window.electronAPI.tasks.setGroupDefaultTaskKind) {
          const saved = await window.electronAPI.tasks.setGroupDefaultTaskKind(groupRenaming.id, nextDefaultKind)
          setGroups(current => current.map(item => item.id === saved.id ? saved : item))
        }
        const res = await window.electronAPI.tasks.applyGroupDefaultTaskKind?.(groupRenaming.id, effectiveKind)
        reloadRef.current()
        showNotice(`已将 ${res?.updated ?? 0} 条未完成任务转为「${kindLabel}」。`)
      } catch (reason) {
        setError(`应用失败：${String(reason)}`)
      } finally {
        setApplyKindBusy(false)
      }
    }
  }

  const projectStats = new Map<string, { open: number; overdue: number; unplanned: number }>()
  for (const task of tasks) {
    const key = task.projectId ?? '__inbox__'
    const stat = projectStats.get(key) ?? { open: 0, overdue: 0, unplanned: 0 }
    stat.open += 1
    if (isOverdue(task, now)) stat.overdue += 1
    else if (isUnplanned(task)) stat.unplanned += 1
    projectStats.set(key, stat)
  }

  const renderProject = (project: TaskProject, favorite = false) => {
    const id = `project:${project.id}` as Selection
    const effectiveGroupId = resolveEffectiveGroupId(project, groups) ?? ''
    const projectScope = `sidebar:projects:${effectiveGroupId}`
    const projectIds = layoutOrder.sort(projectScope, projects.filter(item => !item.archivedAt && (resolveEffectiveGroupId(item, groups) ?? '') === effectiveGroupId).sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault))), item => item.id).map(item => item.id)
    const stats = projectStats.get(project.isDefault ? '__inbox__' : project.id) ?? projectStats.get(project.id) ?? { open: 0, overdue: 0, unplanned: 0 }
    const isIdeaProject = resolveDefaultTaskKind(project.id, projects, groups) === 'idea'
    const unplannedCount = isIdeaProject ? 0 : stats.unplanned
    const badgeTooltip = (() => {
      const details: string[] = []
      if (stats.overdue > 0) details.push(`${stats.overdue} 条已超时`)
      if (unplannedCount > 0) details.push(`${unplannedCount} 条待规划`)
      return details.length ? `共 ${stats.open} 条待办（${details.join('，')}）` : `${stats.open} 条待办`
    })()
    return <li key={project.id} {...(favorite ? {} : layoutOrder.drop(projectScope, project.id, projectIds))} data-project-id={favorite ? undefined : project.id} data-favorite-project-id={favorite ? project.id : undefined} className={`tasks-nav-row${project.isDefault ? ' tasks-inbox-row' : ''}`} data-selected={selection === id || undefined}>
      {renaming?.id === project.id && renaming.favorite === favorite
        ? <form className="tasks-new-project-form" onSubmit={submitRename}>
            <input value={renaming.name} autoFocus aria-label={`重命名 ${project.name}`} placeholder="清单名称"
              onChange={e => setRenaming({ ...renaming, name: e.target.value })}
              onKeyDown={e => { if (e.key === 'Escape') setRenaming(null) }} />
            <button type="button" className="tasks-new-project-cancel" aria-label={`取消重命名 ${project.name}`} onClick={() => setRenaming(null)}>取消</button>
          </form>
        : <>

            <button type="button" className="tasks-project-select" {...(favorite ? {} : layoutOrder.handle(projectScope, project.id, projectIds))} aria-current={selection === id || undefined} onClick={() => setSelection(id)}>
              {project.isDefault && !project.icon && !project.color
                ? <TaskIcon name="inbox" />
                : <CollectionIcon icon={project.icon} color={project.color} fallback="list" size={16} />}
              <span className="tasks-nav-label">{project.name}</span>
              <span className="tasks-project-badges">
                {isIdeaProject && <span className="tasks-wishlist-tag" title="愿望模式：未排期任务不计入「待规划」">愿望</span>}
                {stats.open > 0 && (
                  stats.overdue > 0 ? (
                    <span className="tasks-count-pill tasks-count-pill--overdue" title={badgeTooltip}>
                      <span className="tasks-count-num">{stats.overdue > 99 ? '99+' : stats.overdue}</span>
                      <span className="tasks-count-den">/{stats.open}</span>
                    </span>
                  ) : unplannedCount > 0 ? (
                    <span className="tasks-count-pill tasks-count-pill--unplanned" title={badgeTooltip}>
                      <span className="tasks-count-num">{unplannedCount > 99 ? '99+' : unplannedCount}</span>
                      <span className="tasks-count-den">/{stats.open}</span>
                    </span>
                  ) : (
                    <span className="tasks-count" title={badgeTooltip}>{stats.open}</span>
                  )
                )}
              </span>
            </button>
            <details className="tasks-project-menu">
              <summary aria-label={`管理清单 ${project.name}`} title="管理清单"><TaskIcon name="more" /></summary>
              <div className="tasks-item-menu-popover">
                <button type="button" aria-label={`编辑 ${project.name}`} onClick={() => { setProjectEditing({ ...project }); setGroupRenaming(null); setNewGroup(null); setNewProject(null); setError('') }}><TaskIcon name="edit" />编辑</button>
                <button type="button" disabled={favoriteSaving.includes(project.id)} aria-label={`${project.isFavorite ? '取消喜欢' : '标记为喜欢'} ${project.name}`} onClick={() => void toggleFavorite(project)}><TaskIcon name="heart" />{project.isFavorite ? '取消喜欢' : '标记为喜欢'}</button>
                {!project.isDefault && <><div className="tasks-move-project-row"><span>移至分组</span><ThemedSelect
                  className="tasks-move-project-select"
                  size="sm"
                  ariaLabel={`移动清单 ${project.name} 到分组`}
                  value={project.groupId ?? ''}
                  options={groups.map(group => ({ value: group.id, label: group.name }))}
                  onChange={val => void window.electronAPI.tasks.moveProject(project.id, val || null).then(() => reloadRef.current()).catch(reason => setError(String(reason)))}
                /></div>
                <button type="button" aria-label={`归档 ${project.name}`} onClick={() => archiveProject(project)}><TaskIcon name="archive" />归档清单</button>
                <button type="button" className="tasks-item-menu-danger" aria-label={`删除清单 ${project.name}`} onClick={() => removeProject(project)}><TaskIcon name="trash" />删除清单</button></>}
              </div>
            </details>
          </>}
    </li>
  }
  const periodOptions: { id: SmartView; label: string }[] | null = navigationSelection === 'today'
    ? [{ id: 'today', label: '今天' }, { id: 'tomorrow', label: '明天' }]
    : navigationSelection === 'week' ? [{ id: 'week', label: '本周' }, { id: 'nextWeek', label: '下周' }] : null
  const periodBounds = periodOptions ? taskScheduleBounds(selection as 'today' | 'tomorrow' | 'week' | 'nextWeek', now) : null
  const periodDate = (at: number) => new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' }).format(at)
  const selectionTitle = periodOptions?.find(view => view.id === selection)?.label ?? SMART_VIEWS.find(view => view.id === selection)?.label
    ?? (selection.startsWith('project:') ? projects.find(project => project.id === selection.slice(8))?.name : views.find(view => view.id === selection.slice(5))?.name)
    ?? '任务'

  const navEntries: NavEntry[] = nav.order.flatMap(key => {
    if (key.startsWith('view:')) {
      const custom = views.find(item => `view:${item.id}` === key)
      return custom ? [{ key: key as Selection, label: custom.name, icon: 'filter' as IconName, custom }] : []
    }
    const smart = SMART_VIEWS.find(item => item.id === key)
    return smart ? [{ key: smart.id as Selection, label: smart.label, icon: SMART_ICONS[smart.id] }] : []
  })
  const visibleNavEntries = navEntries.filter(entry => !nav.hidden.includes(entry.key))
  const hiddenNavEntries = navEntries.filter(entry => nav.hidden.includes(entry.key))
  const shownNavEntries = visibleNavEntries.slice(0, fitCount)
  const overflowNavEntries = visibleNavEntries.slice(fitCount)
  const collapsedNavKeys = new Set([...nav.hidden, ...overflowNavEntries.map(entry => entry.key)])
  const hiddenViewSelected = collapsedNavKeys.has(selection.startsWith('view:') ? selection : navigationSelection)

  useEffect(() => {
    const sidebar = sidebarRef.current
    if (!sidebar || !active || sidebarCollapsed) return
    const update = () => {
      if (window.innerWidth <= 640) { setFitCount(3); return }
      const list = viewNavRef.current?.querySelector<HTMLElement>('ul')
      const row = viewNavRef.current?.querySelector<HTMLElement>('ul > li')
      const more = viewNavRef.current?.querySelector<HTMLElement>('.tasks-more-views')
      const rowHeight = (row?.offsetHeight ?? 38) + (parseFloat(getComputedStyle(list ?? document.body).rowGap) || 0)
      const moreHeight = more?.offsetHeight || 44
      const headerHeight = sidebar.querySelector('header')?.getBoundingClientRect().height ?? 44
      const budget = sidebarSplit.height ?? Math.min(sidebar.clientHeight * .52, sidebar.clientHeight - headerHeight - 120)
      setFitCount(Math.max(1, Math.floor((budget - moreHeight) / rowHeight)))
    }
    const observer = new ResizeObserver(update)
    observer.observe(sidebar)
    update()
    return () => observer.disconnect()
  }, [active, sidebarCollapsed, sidebarSplit.height, sidebarRef, visibleNavEntries.length])

  const taskGroupKey = (id: string) => listColumns.find(column => column.tasks.some(task => task.id === id))?.key
  const canMoveToColumn = (id: string, column: BoardColumn) => {
    const task = listTasks.find(item => item.id === id)
    return !actionPending && !!task && taskGroupMove(task, boardGroupMode, column, taskGroupKey(id) === column.key) !== null
  }
  const canReorderListTask = (id: string, target: string) => id !== target && listTasks.some(task => task.id === id)
    && (!listGrouped || listColumns.some(column => column.key === taskGroupKey(target) && canMoveToColumn(id, column)))
  const persistTaskMove = async (id: string, patch: TaskUpdateInput, target: string | null, after: boolean, groupId?: string) => {
    if (actionLock.current) return
    const task = listTasks.find(item => item.id === id)
    if (!task || id === target) return
    const column = groupId === undefined ? undefined : groupTasks(listTasks, groupingProjects, fields, boardGroupMode, groupFieldId, now, customGroups, undefined, weekPeriod).find(item => item.key === groupId)
    const plan = column ? taskGroupMove(task, boardGroupMode, column, taskGroupKey(id) === groupId) : { patch }
    if (!plan) return

    const prevTasks = tasks
    const prevDone = doneTasks
    const visibleIds = listTasks.map(item => item.id)

    // Optimistically apply move & column order immediately
    const nextStatus = plan.status ?? task.status
    const nextCustomFields = plan.patch.customFields
      ? Object.fromEntries(Object.entries({ ...task.customFields, ...plan.patch.customFields }).filter(([, v]) => typeof v === 'string' && v)) as Record<string, string>
      : task.customFields
    const optimistic: TaskRecord = {
      ...task,
      ...(plan.patch.priority !== undefined ? { priority: plan.patch.priority } : {}),
      ...(plan.patch.projectId !== undefined ? { projectId: plan.patch.projectId } : {}),
      ...(plan.patch.dueAt !== undefined ? { dueAt: plan.patch.dueAt } : {}),
      ...(plan.patch.startAt !== undefined ? { startAt: plan.patch.startAt } : {}),
      customFields: nextCustomFields,
      status: nextStatus,
      completedAt: isTaskClosedStatus(nextStatus) ? (task.completedAt ?? Date.now()) : null,
      updatedAt: Date.now()
    }
    const mutatesRecord = (plan.status && plan.status !== task.status) || Object.keys(plan.patch).length > 0
    if (mutatesRecord) {
      setTasks(current => [...current.filter(item => item.id !== id), ...(isTaskActive(optimistic) ? [optimistic] : [])])
      setDoneTasks(current => [...current.filter(item => item.id !== id), ...(isTaskClosed(optimistic) ? [optimistic] : [])])
    }
    preferences.update(selection, current => ({ ...current, sortMode: 'manual',
      taskOrder: moveTaskInOrder(current.sortMode === 'manual' ? current.taskOrder : visibleIds, visibleIds, id, target, after),
      customGroups: boardGroupMode === 'custom' && groupId !== undefined ? assignTaskToGroup(current.customGroups, id, groupId) : current.customGroups
    }))

    actionLock.current = true
    try {
      let saved = task
      if (plan.status && plan.status !== task.status) {
        saved = await trackMutation(window.electronAPI.tasks.setStatus(id, plan.status, { scope: 'single' }))
      } else if (Object.keys(plan.patch).length) {
        saved = await trackMutation(window.electronAPI.tasks.update(id, plan.patch))
      }
      if (saved && saved !== task && 'id' in saved) {
        setTasks(current => [...current.filter(item => item.id !== id), ...(isTaskActive(saved) ? [saved] : [])])
        setDoneTasks(current => [...current.filter(item => item.id !== id), ...(isTaskClosed(saved) ? [saved] : [])])
      }
    } catch (reason) {
      setTasks(prevTasks)
      setDoneTasks(prevDone)
      throw reason
    } finally { actionLock.current = false }
  }
  const moveListTask = (id: string, target: string | null, after: boolean, groupId?: string) => {
    void persistTaskMove(id, {}, target, after, listGrouped ? groupId : undefined).catch(reason => setError(`移动失败：${String(reason)}`))
  }

  const loadMoreRef = useRef<HTMLDivElement>(null)
  const hasMoreDone = effectiveStatus !== 'open' && doneTasks.length < matchedDone
  useEffect(() => {
    const sentinel = loadMoreRef.current
    if (!sentinel || !hasMoreDone || !active) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setDoneLimit(limit => limit + 50)
      }
    }, { rootMargin: '280px' })
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasMoreDone, active, setDoneLimit, doneTasks.length])

  const isStatsMode = selection === 'stats'
  const isBoardMode = !isStatsMode && selection !== 'done' && mode === 'board'

  // Clear multi-selection when switching views or leaving list mode
  useEffect(() => {
    setSelectedTaskIds(new Set())
    lastSelectedIdRef.current = null
  }, [selection, isBoardMode, isStatsMode])

  // Prune selected IDs that are no longer visible
  useEffect(() => {
    if (selectedTaskIds.size === 0) return
    const visibleSet = new Set(listTasks.map(t => t.id))
    let changed = false
    const next = new Set<string>()
    selectedTaskIds.forEach(id => {
      if (visibleSet.has(id)) next.add(id)
      else changed = true
    })
    if (changed) setSelectedTaskIds(next)
  }, [listTasks, selectedTaskIds])

  const clearSelection = () => {
    setSelectedTaskIds(new Set())
    lastSelectedIdRef.current = null
  }

  const toggleTaskSelection = (id: string) => {
    setSelectedTaskIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    lastSelectedIdRef.current = id
  }

  const rangeSelectTask = (id: string) => {
    const ids = listTasks.map(t => t.id)
    const targetIdx = ids.indexOf(id)
    if (targetIdx === -1) return
    const anchorIdx = lastSelectedIdRef.current ? ids.indexOf(lastSelectedIdRef.current) : -1
    if (anchorIdx === -1) {
      toggleTaskSelection(id)
      return
    }
    const [from, to] = anchorIdx < targetIdx ? [anchorIdx, targetIdx] : [targetIdx, anchorIdx]
    setSelectedTaskIds(prev => {
      const next = new Set(prev)
      for (let i = from; i <= to; i += 1) next.add(ids[i])
      return next
    })
    lastSelectedIdRef.current = id
  }

  const selectAllVisible = () => {
    if (selectedTaskIds.size === listTasks.length) {
      clearSelection()
    } else {
      setSelectedTaskIds(new Set(listTasks.map(t => t.id)))
    }
  }

  const selectedRecords = useMemo(
    () => listTasks.filter(t => selectedTaskIds.has(t.id)),
    [listTasks, selectedTaskIds]
  )

  const bulkComplete = () => {
    if (bulkBusy) return
    const openTargets = selectedRecords.filter(t => isTaskActive(t))
    if (openTargets.length === 0) return
    const ids = new Set(openTargets.map(t => t.id))
    const hasRecurring = openTargets.some(t => t.recurrence !== 'none')
    const prevTasks = tasks
    const prevDone = doneTasks
    const doneAt = Date.now()
    const optimisticDone = openTargets.map(t => ({ ...t, status: 'done' as const, completedAt: doneAt, updatedAt: doneAt }))

    clearSelection()
    setError('')
    showNotice(`已批量完成 ${openTargets.length} 项任务。`)

    const commitLocal = () => {
      setTasks(current => current.filter(t => !ids.has(t.id)))
      setDoneTasks(current => [...optimisticDone, ...current.filter(t => !ids.has(t.id))])
      setTotalDone(c => c + optimisticDone.length)
    }
    const cancelExit = exitOnComplete ? beginExit(openTargets, 'remove', commitLocal) : (commitLocal(), () => {})

    setBulkBusy(true)
    void trackMutation(Promise.all(openTargets.map(t => window.electronAPI.tasks.complete(t.id))))
      .then(() => {
        if (hasRecurring) requestDeferredSync()
      })
      .catch(reason => {
        cancelExit()
        setTasks(prevTasks)
        setDoneTasks(prevDone)
        setTotalDone(c => Math.max(0, c - optimisticDone.length))
        setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => setBulkBusy(false))
  }

  const bulkPostponeTomorrow = () => {
    if (bulkBusy) return
    const openTargets = selectedRecords.filter(t => isTaskActive(t))
    if (openTargets.length === 0) return
    const [dayStart] = taskScheduleBounds('tomorrow', Date.now())
    const targetDay = new Date(dayStart)
    const prevTasks = tasks
    const updatedMap = new Map<string, { optimistic: TaskRecord; patch: TaskUpdateInput }>()
    for (const task of openTargets) {
      const oldDue = task.dueAt !== null ? new Date(task.dueAt) : null
      const nextDue = new Date(
        targetDay.getFullYear(),
        targetDay.getMonth(),
        targetDay.getDate(),
        oldDue ? oldDue.getHours() : 9,
        oldDue ? oldDue.getMinutes() : 0,
        0,
        0
      ).getTime()
      const nextStart = task.startAt != null && task.dueAt !== null ? nextDue - (task.dueAt - task.startAt) : task.startAt
      updatedMap.set(task.id, {
        optimistic: { ...task, dueAt: nextDue, startAt: nextStart, updatedAt: Date.now() },
        patch: {
          dueAt: nextDue,
          ...(nextStart !== task.startAt ? { startAt: nextStart } : {}),
          expectedUpdatedAt: task.updatedAt
        }
      })
    }
    const leavingTargets = openTargets.filter(task => {
      const opt = updatedMap.get(task.id)!.optimistic
      return !matchesKeywordAndFilter(opt) || !matchesSelection(opt, selection)
    })

    clearSelection()
    setError('')
    showNotice(`已将 ${openTargets.length} 项任务推迟到明天。`)

    let finalized = false
    let serverSavedById: Map<string, TaskRecord> | null = null
    const commitLocal = () => {
      finalized = true
      setTasks(current => current.map(t => serverSavedById?.get(t.id) ?? updatedMap.get(t.id)?.optimistic ?? t))
    }
    const cancelExit = leavingTargets.length > 0
      ? beginExit(leavingTargets, 'postpone', commitLocal)
      : (commitLocal(), () => {})

    setBulkBusy(true)
    void trackMutation(Promise.all(openTargets.map(task => window.electronAPI.tasks.update(task.id, updatedMap.get(task.id)!.patch))))
      .then(savedList => {
        const byId = new Map(savedList.map(s => [s.id, s]))
        serverSavedById = byId
        if (finalized) {
          setTasks(current => current.map(t => byId.get(t.id) ?? t))
        }
      })
      .catch(reason => {
        cancelExit()
        setTasks(prevTasks)
        setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => setBulkBusy(false))
  }

  const bulkSetPriority = (priority: TaskPriority) => {
    if (bulkBusy || selectedRecords.length === 0) return
    const targets = selectedRecords
    const ids = new Set(targets.map(t => t.id))
    const prevTasks = tasks
    const prevDone = doneTasks
    const nowTs = Date.now()

    clearSelection()
    setError('')
    setTasks(current => current.map(t => (ids.has(t.id) ? { ...t, priority, updatedAt: nowTs } : t)))
    setDoneTasks(current => current.map(t => (ids.has(t.id) ? { ...t, priority, updatedAt: nowTs } : t)))
    showNotice(`已将 ${targets.length} 项任务设为${PRIORITY_LABELS[priority]}优先级。`)

    setBulkBusy(true)
    void trackMutation(Promise.all(targets.map(t => window.electronAPI.tasks.update(t.id, { priority, expectedUpdatedAt: t.updatedAt }))))
      .then(savedList => {
        const byId = new Map(savedList.map(s => [s.id, s]))
        setTasks(current => current.map(t => byId.get(t.id) ?? t))
        setDoneTasks(current => current.map(t => byId.get(t.id) ?? t))
      })
      .catch(reason => {
        setTasks(prevTasks)
        setDoneTasks(prevDone)
        setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => setBulkBusy(false))
  }

  const bulkMoveProject = (projectId: string) => {
    if (bulkBusy || !projectId || selectedRecords.length === 0) return
    const targets = selectedRecords
    const ids = new Set(targets.map(t => t.id))
    const prevTasks = tasks
    const prevDone = doneTasks
    const targetName = projects.find(p => p.id === projectId)?.name ?? '目标清单'
    const nowTs = Date.now()
    const leavingTargets = targets.filter(task => {
      const opt = { ...task, projectId, updatedAt: nowTs }
      return !matchesKeywordAndFilter(opt) || !matchesSelection(opt, selection)
    })

    clearSelection()
    setError('')
    showNotice(`已将 ${targets.length} 项任务移至「${targetName}」。`)

    let finalized = false
    let serverSavedById: Map<string, TaskRecord> | null = null
    const commitLocal = () => {
      finalized = true
      setTasks(current => current.map(t => serverSavedById?.get(t.id) ?? (ids.has(t.id) ? { ...t, projectId, updatedAt: nowTs } : t)))
      setDoneTasks(current => current.map(t => serverSavedById?.get(t.id) ?? (ids.has(t.id) ? { ...t, projectId, updatedAt: nowTs } : t)))
    }
    const cancelExit = leavingTargets.length > 0
      ? beginExit(leavingTargets, 'postpone', commitLocal)
      : (commitLocal(), () => {})

    setBulkBusy(true)
    void trackMutation(Promise.all(targets.map(t => window.electronAPI.tasks.update(t.id, { projectId, expectedUpdatedAt: t.updatedAt }))))
      .then(savedList => {
        const byId = new Map(savedList.map(s => [s.id, s]))
        serverSavedById = byId
        if (finalized) {
          setTasks(current => current.map(t => byId.get(t.id) ?? t))
          setDoneTasks(current => current.map(t => byId.get(t.id) ?? t))
        }
      })
      .catch(reason => {
        cancelExit()
        setTasks(prevTasks)
        setDoneTasks(prevDone)
        setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => setBulkBusy(false))
  }

  const bulkRemove = async () => {
    if (bulkBusy || selectedRecords.length === 0) return
    const targets = selectedRecords
    if (!await confirm({
      title: '批量删除任务',
      message: `确定将已选中的 ${targets.length} 项任务移入回收站吗？可从回收站恢复。`,
      confirmLabel: `删除 ${targets.length} 项`
    })) return
    const ids = new Set(targets.map(t => t.id))
    const removedDoneCount = targets.filter(t => isTaskClosed(t)).length
    const prevTasks = tasks
    const prevDone = doneTasks

    clearSelection()
    setError('')
    showNotice(`已将 ${targets.length} 项任务移入回收站。`)

    const cancelExit = beginExit(targets, 'remove', () => {
      setTasks(current => current.filter(t => !ids.has(t.id)))
      setDoneTasks(current => current.filter(t => !ids.has(t.id)))
      if (removedDoneCount > 0) setTotalDone(c => Math.max(0, c - removedDoneCount))
    })

    setBulkBusy(true)
    void trackMutation(Promise.all(targets.map(t => window.electronAPI.tasks.remove(t.id))))
      .catch(reason => {
        cancelExit()
        setTasks(prevTasks)
        setDoneTasks(prevDone)
        if (removedDoneCount > 0) setTotalDone(c => c + removedDoneCount)
        setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => setBulkBusy(false))
  }

  // Global single-key efficiency shortcuts when not typing in an input or dialog
  useEffect(() => {
    if (!active) return
    const onGlobalKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target && target.closest('input, textarea, select, [contenteditable="true"]')) return
      const modalOpen = Boolean(
        draft || viewDraft || fieldsOpen || trashOpen || backupOpen || manageViewsOpen ||
        collectionDialogOpen || fieldEdit || sourcePreview || displayGroupDraft || shortcutsOpen ||
        document.querySelector('dialog:modal, .cc-search-modal')
      )
      if (event.key === 'Escape' && selectedTaskIds.size > 0 && !modalOpen) {
        event.preventDefault()
        clearSelection()
        return
      }
      if (modalOpen) return
      if (event.key === '?') {
        event.preventDefault()
        setShortcutsOpen(true)
      } else if (event.key === '/') {
        event.preventDefault()
        onOpenSearch?.()
      } else if (event.key.toLowerCase() === 'n') {
        event.preventDefault()
        if (quickAddEnabled && !isStatsMode && !isBoardMode && selection !== 'done' && quickAddInputRef.current) {
          quickAddInputRef.current.focus()
        } else {
          startCreate()
        }
      } else if (event.key.toLowerCase() === 'v') {
        if (!isStatsMode && selection !== 'done') {
          event.preventDefault()
          setMode(mode === 'list' ? 'board' : 'list')
        }
      } else if ((event.key.toLowerCase() === 'j' || event.key.toLowerCase() === 'k') && !target?.closest('.tasks-item[data-task-id]')) {
        const items = Array.from(document.querySelectorAll<HTMLLIElement>('.tasks-item[data-task-id]'))
        if (items.length > 0) {
          event.preventDefault()
          const chosen = event.key.toLowerCase() === 'j' ? items[0] : items[items.length - 1]
          chosen.focus()
        }
      }
    }
    window.addEventListener('keydown', onGlobalKey)
    return () => window.removeEventListener('keydown', onGlobalKey)
  }, [active, draft, viewDraft, fieldsOpen, trashOpen, backupOpen, manageViewsOpen, collectionDialogOpen, fieldEdit, sourcePreview, displayGroupDraft, shortcutsOpen, selectedTaskIds.size, quickAddEnabled, isStatsMode, isBoardMode, selection, mode, onOpenSearch])

  const todayCompletingCount = Object.values(completingTasks).filter(task => matchesSelection(task, 'today')).length
  const effectiveTodayDone = (localTodayDoneCount ?? todayDoneCount) + todayCompletingCount
  const todayTotalForProgress = todayRemainingOpen + effectiveTodayDone
  const todayProgressPct = todayTotalForProgress > 0 ? Math.min(100, Math.round((effectiveTodayDone / todayTotalForProgress) * 100)) : 0
  const canCreateDisplayGroup = !isStatsMode && ((mode === 'list' && !listGrouped) || boardGroupMode === 'custom')
  const listIsEmpty = !isStatsMode && (selection === 'done' ? doneVisible.length : sorted.length) === 0
  const headingIcon: IconName = selection in SMART_ICONS
    ? SMART_ICONS[selection as SmartView]
    : selection.startsWith('view:')
    ? 'filter'
    : selection.startsWith('project:') && projects.find(project => project.id === selection.slice(8))?.isDefault
    ? 'inbox'
    : 'task'

  return <ChecklistDisplayContext.Provider value={{
    scope: selection,
    expanded: preferences.value.expandChecklist,
    onTaskUpdated: updated => {
      setTasks(current => current.map(t => (t.id === updated.id ? updated : t)))
      setDoneTasks(current => current.map(t => (t.id === updated.id ? updated : t)))
    }
  }}><div className="tasks-view" ref={menusRef}>
    <aside id="tasks-sidebar" className="tasks-sidebar" aria-label="任务视图筛选" hidden={sidebarCollapsed} ref={sidebarRef} style={{ '--sidebar-width': `${sidebarWidth}px` } as CSSProperties}>
      {!hideSidebarHeader && <header className="tasks-sidebar-title">{sidebarTitle ?? <span>任务</span>}<button ref={sidebarCollapsed ? undefined : sidebarToggleRef} type="button" className="tasks-sidebar-toggle" aria-label="收起任务侧栏" title="收起任务侧栏" aria-expanded="true" aria-controls="tasks-sidebar" onClick={toggleSidebar}><TaskIcon name="sidebar" /></button></header>}
      <div ref={viewNavRef} className="tasks-sidebar-view-nav" role="region" aria-label="视图选择" style={sidebarSplit.height === null ? undefined : { maxHeight: sidebarSplit.height }}>
        <ul role="list" className="tasks-smart-views">
          {shownNavEntries.map(entry => {
            const count = entry.key === 'stats' ? 0 : countFor(entry.key)
            return <li key={entry.key}>
              <button type="button" data-view-selection={entry.key} aria-current={navigationSelection === entry.key || selection === entry.key || undefined} onClick={() => setSelection(entry.key)}>
                <TaskIcon name={entry.icon} />
                <span className="tasks-nav-label">{entry.label}</span>
                {entry.key === 'stats'
                  ? null
                  : entry.key === 'overdue' && count > 0
                  ? <span className="tasks-overdue-bubble" title={`${count} 条已超时`}>{count}</span>
                  : entry.key === 'unplanned' && count > 0
                  ? <span className="tasks-unplanned-badge" title={`${count} 条待规划`}>{count}</span>
                  : <span className="tasks-count">{count}</span>}
              </button>
            </li>
          })}
        </ul>
        <details className="tasks-tool-menu tasks-more-views">
          <summary aria-label="更多" title={hiddenViewSelected ? `${selectionTitle} · 更多` : '更多'} data-active={hiddenViewSelected || undefined}><TaskIcon name="more" /><span className="tasks-nav-label">{hiddenViewSelected ? selectionTitle : '更多'}</span><TaskIcon name="chevron" /></summary>
          <div className="tasks-item-menu-popover tasks-more-views-popover" role="group" aria-label="更多视图选择">
            <button type="button" className="tasks-more-view-manage" onClick={() => setManageViewsOpen(true)}><TaskIcon name="fields" />管理视图</button>
            {[...hiddenNavEntries, ...overflowNavEntries].map(entry => entry.custom
              ? <div className="tasks-more-view-row" key={entry.key}>
                <button type="button" data-view-selection={entry.key} aria-current={selection === entry.key || undefined} onClick={() => setSelection(entry.key)} title={entry.label}><TaskIcon name={entry.icon} /><span className="tasks-nav-label">{entry.label}</span><span className="tasks-count">{countFor(entry.key)}</span></button>
                <button type="button" className="tasks-more-view-action" aria-label={`编辑视图 ${entry.label}`} title="编辑视图" onClick={() => setViewDraft({ id: entry.custom!.id, groupId: entry.custom!.groupId ?? null, name: entry.custom!.name, projectIds: [...entry.custom!.projectIds], priorities: [...entry.custom!.priorities], dueRange: entry.custom!.dueRange })}><TaskIcon name="edit" /></button>
                <button type="button" className="tasks-more-view-action tasks-item-menu-danger" aria-label={`删除视图 ${entry.label}`} title="删除视图" onClick={() => removeView(entry.custom!)}><TaskIcon name="trash" /></button>
              </div>
              : <button key={entry.key} type="button" data-view-selection={entry.key} aria-current={navigationSelection === entry.key || selection === entry.key || undefined} onClick={() => setSelection(entry.key)}><TaskIcon name={entry.icon} /><span className="tasks-nav-label">{entry.label}</span>{entry.key !== 'stats' && <span className="tasks-count">{countFor(entry.key)}</span>}</button>)}
            <button type="button" className="tasks-more-view-create" onClick={() => setViewDraft({ ...emptyViewDraft })}><TaskIcon name="plus" />新建自定义视图</button>
          </div>
        </details>
      </div>
      <div className="tasks-sidebar-divider" {...sidebarSplit.dividerProps} />
      <div className="tasks-sidebar-projects" role="region" aria-label="分组和清单列表">
        {favoriteProjects.length > 0 && <section className="tasks-favorites" aria-label="我喜欢">
          <div className="tasks-favorites-label">我喜欢</div>
          <ul role="list" aria-label="我喜欢的清单">{favoriteProjects.map(project => renderProject(project, true))}</ul>
        </section>}
        {(() => {
          const defaultGroup = orderedGroups.find(g => g.isDefault) ?? null
          const flatProjects = flattenDefaultGroup && defaultGroup
            ? layoutOrder.sort(
                `sidebar:projects:${defaultGroup.id}`,
                projects
                  .filter(project => !project.archivedAt && resolveEffectiveGroupId(project, groups) === defaultGroup.id)
                  .sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault))),
                project => project.id
              )
            : []
          const visibleGroups = flattenDefaultGroup && defaultGroup
            ? orderedGroups.filter(g => g.id !== defaultGroup.id)
            : orderedGroups
          return <>
            {flatProjects.length > 0 && (
              <section className="tasks-flat-default" aria-label="默认清单">
                <ul role="list" className="tasks-flat-default-list">{flatProjects.map(project => renderProject(project))}</ul>
              </section>
            )}
            {visibleGroups.map(group => <div {...layoutOrder.drop('sidebar:groups', group.id, sidebarGroupIds)} className="tasks-group-shell" key={group.id} data-group-id={group.id} ref={element => { groupRefs.current[group.id] = element }}>
          <details className="tasks-project-group" open={!closedSidebarGroups.includes(`group:${group.id}`)}>
            <summary {...layoutOrder.handle('sidebar:groups', group.id, sidebarGroupIds)} onClick={event => { event.preventDefault(); toggleSidebarGroup(`group:${group.id}`) }} aria-label={`折叠或展开分组 ${group.name}`}><span className="tasks-disclosure-icon"><TaskIcon name="disclosure" /></span><CollectionIcon icon={group.icon} color={group.color} fallback="folder" size={14} className="tasks-group-icon" /><span className="tasks-group-name">{group.name}</span></summary>
            <ul role="list">{layoutOrder.sort(`sidebar:projects:${group.id}`, projects.filter(project => !project.archivedAt && resolveEffectiveGroupId(project, groups) === group.id).sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault))), project => project.id).map(project => renderProject(project))}</ul>
            {!projects.some(project => !project.archivedAt && resolveEffectiveGroupId(project, groups) === group.id) && <button type="button" className="tasks-empty-group-add" onClick={() => startGroupProject(group)}><TaskIcon name="plus" />添加第一个清单</button>}
          </details>
          <div className="tasks-group-actions">
            <details className="tasks-project-menu">
              <summary aria-label={`管理分组 ${group.name}`} title="管理分组"><TaskIcon name="more" /></summary>
              <div className="tasks-item-menu-popover">
                <button type="button" onClick={() => { setGroupRenaming({ ...group }); setProjectEditing(null); setNewGroup(null); setNewProject(null); setError('') }}><TaskIcon name="edit" />编辑</button>
                {!group.isDefault && <button type="button" className="tasks-item-menu-danger" onClick={() => removeGroup(group)}><TaskIcon name="trash" />删除分组</button>}
              </div>
            </details>
            {group.isDefault ? <details className="tasks-tool-menu tasks-add-list-menu">
              <summary aria-label="新建分组或清单" title="新建分组或清单"><TaskIcon name="plus" /></summary>
              <div className="tasks-item-menu-popover">
                <button type="button" onClick={startNewGroup}><TaskIcon name="folder" />新建清单分组</button>
                <button type="button" onClick={() => startGroupProject(group)}><TaskIcon name="task" />新建清单</button>
              </div>
            </details> : <button type="button" className="tasks-group-add" aria-label={`在 ${group.name} 中新建清单`} title="新建清单" onClick={() => startGroupProject(group)}><TaskIcon name="plus" /></button>}
          </div>
        </div>)}
          </>
        })()}
        {projects.some(project => project.archivedAt) && <details className="tasks-archived" open={!closedSidebarGroups.includes('archived')}>
          <summary onClick={event => { event.preventDefault(); toggleSidebarGroup('archived') }} title="归档清单保留数据，退出日常视图并暂停提醒；点击名称查看"><span className="tasks-disclosure-icon"><TaskIcon name="disclosure" /></span><span>已归档清单</span></summary>
          <ul role="list">{projects.filter(project => project.archivedAt).map(project => <li key={project.id} className="tasks-nav-row tasks-archived-row">
            <button type="button" className="tasks-project-select" aria-current={selection === `project:${project.id}` || undefined} onClick={() => setSelection(`project:${project.id}`)}><span className="tasks-nav-label" title={project.name}>{project.name}</span></button>
            <details className="tasks-project-menu">
              <summary aria-label={`管理已归档清单 ${project.name}`} title="管理已归档清单"><TaskIcon name="more" /></summary>
              <div className="tasks-item-menu-popover">
                <button type="button" aria-label={`恢复清单 ${project.name}`} onClick={() => void performAction(() => window.electronAPI.tasks.archiveProject(project.id, false))}><TaskIcon name="archive" />恢复清单</button>
                <button type="button" className="tasks-item-menu-danger" aria-label={`删除清单 ${project.name}`} onClick={() => removeProject(project)}><TaskIcon name="trash" />删除清单</button>
              </div>
            </details>
          </li>)}</ul>
        </details>}
        {orderedGroups.length > 0 && (
          <div className="tasks-sidebar-create-bar">
            <button
              type="button"
              className="tasks-sidebar-create-btn"
              onClick={() => startGroupProject(orderedGroups.find(g => g.isDefault) ?? orderedGroups[0])}
            >
              <TaskIcon name="plus" />
              <span>新建清单</span>
            </button>
            <button
              type="button"
              className="tasks-sidebar-create-group-btn"
              aria-label="新建清单分组"
              title="新建清单分组"
              onClick={startNewGroup}
            >
              <TaskIcon name="folder" />
            </button>
          </div>
        )}
      </div>
      {sidebarFooter}
    </aside>
    {!sidebarCollapsed && (
      <div
        className={`cc-sidebar-resizer ${resizingSidebar ? 'active' : ''}`}
        role="separator"
        aria-orientation="vertical"
        aria-label="拖动调整侧栏宽度"
        title="拖动调整宽度，双击恢复默认"
        onPointerDown={startSidebarResize}
        onDoubleClick={resetSidebarWidth}
      />
    )}

    <section className="tasks-main" aria-label="任务列表" data-view-mode={isBoardMode ? 'board' : 'list'} data-hide-priority={hiddenFields.includes('priority') || undefined} data-hide-project={hiddenFields.includes('project') || undefined} data-hide-start={hiddenFields.includes('start') || undefined} data-hide-due={hiddenFields.includes('due') || undefined}>
      {layoutOrder.storageError && <p role="status" className="tasks-notice">{layoutOrder.storageError}</p>}
      {preferences.storageError && <p role="status" className="tasks-notice">{preferences.storageError}</p>}
      {sidebarGroupError && <p role="status" className="tasks-notice">{sidebarGroupError}</p>}
      {sidebarSplit.storageError && <p role="status" className="tasks-notice">{sidebarSplit.storageError}</p>}
      {navStorageError && <p role="status" className="tasks-notice">{navStorageError}</p>}
      {quarantineNotice && <p role="alert" className="tasks-quarantine">{quarantineNotice}</p>}
      {error && !draft && !viewDraft && !fieldsOpen && !collectionDialogOpen && <p role="alert" className="tasks-error">{error}</p>}
      <header className="tasks-page-heading tasks-page-heading-compact">
        <div className="tasks-heading-left">
          {sidebarCollapsed && !hideSidebarHeader && <button ref={sidebarToggleRef} type="button" className="tasks-sidebar-toggle" aria-label="展开任务侧栏" title="展开任务侧栏" aria-expanded="false" aria-controls="tasks-sidebar" onClick={toggleSidebar}><TaskIcon name="sidebar" /></button>}
          <span className="tasks-heading-icon">
            {(() => {
              const activeProject = selection.startsWith('project:') ? projects.find(p => p.id === selection.slice(8)) : null
              if (activeProject && (!activeProject.isDefault || activeProject.icon || activeProject.color)) {
                return <CollectionIcon icon={activeProject.icon} color={activeProject.color} fallback="list" size={18} />
              }
              return <TaskIcon name={headingIcon} />
            })()}
          </span>
          <h1>{periodOptions ? <span className="tasks-period-switch" role="group" aria-label="任务时间范围">
            {periodOptions.map(period => <button key={period.id} type="button" data-task-period={period.id} aria-pressed={selection === period.id} onClick={() => setSelection(period.id)}>{period.label}</button>)}
          </span> : selectionTitle}</h1>
          {periodBounds && (
            <span className="tasks-period-date-chip">
              {periodDate(periodBounds[0])}{navigationSelection === 'week' ? ` — ${periodDate(periodBounds[1] - 1)}` : ''}
            </span>
          )}
          {selection === 'today' && !isStatsMode && todayTotalForProgress > 0 && (
            <div
              className={`tasks-today-progress${todayProgressPct === 100 ? ' is-complete' : ''}`}
              title={`今日已完成 ${effectiveTodayDone} / ${todayTotalForProgress} 项（${todayProgressPct}%）`}
              aria-label={`今日完成进度：${effectiveTodayDone} / ${todayTotalForProgress}，${todayProgressPct}%`}
            >
              <span className="tasks-today-progress-track" aria-hidden="true">
                <span className="tasks-today-progress-fill" style={{ width: `${todayProgressPct}%` }} />
              </span>
              <span className="tasks-today-progress-text">
                {effectiveTodayDone}/{todayTotalForProgress}
              </span>
            </div>
          )}
          {selection in SMART_DESCRIPTIONS && (
            <span className="tasks-info-tip" tabIndex={0} aria-label={SMART_DESCRIPTIONS[selection as SmartView]}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 16v-4" />
                <path d="M12 8h.01" />
              </svg>
              <span className="tasks-info-tip-popover" role="tooltip">{SMART_DESCRIPTIONS[selection as SmartView]}</span>
            </span>
          )}
          <details className="tasks-tool-menu tasks-heading-menu">
            <summary aria-label="任务视图选项" title="任务视图选项"><TaskIcon name="more" /></summary>
            <div className="tasks-item-menu-popover">
              <button type="button" onClick={e => { setViewDraft({ ...emptyViewDraft }); e.currentTarget.closest('details')?.removeAttribute('open') }}>新建自定义视图</button>
              <button type="button" onClick={e => { setFieldsOpen(true); e.currentTarget.closest('details')?.removeAttribute('open') }}>管理字段</button>
              <button type="button" onClick={e => { setTrashOpen(true); e.currentTarget.closest('details')?.removeAttribute('open') }}>回收站</button>
              <button type="button" onClick={e => { setBackupOpen(true); e.currentTarget.closest('details')?.removeAttribute('open') }}>备份与恢复</button>
              <button type="button" onClick={e => { setShortcutsOpen(true); e.currentTarget.closest('details')?.removeAttribute('open') }}>快捷键速查 (?)</button>
            </div>
          </details>
          <span className="tasks-loading-status" role="status" data-loading={loading || undefined}>{loading ? '加载中…' : ''}</span>
        </div>
        {isStatsMode ? (
          <div className="tasks-tabs-inline" role="group" aria-label="统计范围">
            <button type="button" className="tasks-tab-inline" aria-pressed={statsRange === 7} onClick={() => setStatsRange(7)}>近 7 天</button>
            <button type="button" className="tasks-tab-inline" aria-pressed={statsRange === 30} onClick={() => setStatsRange(30)}>近 30 天</button>
          </div>
        ) : selection !== 'done' && (
          <div className="tasks-tabs-inline" role="group" aria-label="展示方式">
            <button type="button" className="tasks-tab-inline" aria-pressed={mode === 'list'} onClick={() => setMode('list')}><TaskIcon name="list" />列表</button>
            <button type="button" className="tasks-tab-inline" aria-pressed={mode === 'board'} onClick={() => setMode('board')}><TaskIcon name="board" />看板</button>
          </div>
        )}
      </header>
      {!isStatsMode && <div className="tasks-toolbar">
        <div className="tasks-toolbar-group">
          <div className="tasks-create-split">
            <button type="button" className="tasks-create" onClick={startCreate}><TaskIcon name="plus" />新建任务</button>
            {canCreateDisplayGroup && <details className="tasks-tool-menu tasks-create-options">
              <summary aria-label="新建任务选项" title="新建任务选项"><TaskIcon name="chevron" /></summary>
              <div className="tasks-item-menu-popover">
                <button type="button" onClick={startCreate}><TaskIcon name="task" />新建任务</button>
                <button type="button" onClick={startDisplayGroup}><TaskIcon name="group" />新建分组</button>
              </div>
            </details>}
          </div>
          {selection !== 'done' && <details className="tasks-tool-menu">
            <summary aria-label="任务完成状态" title={`状态：${effectiveStatus === 'open' ? '未结束' : effectiveStatus === 'done' ? '已结束（完成/放弃/取消）' : '全部任务'}`} data-active={effectiveStatus !== 'open' || undefined}><TaskIcon name="done" /><span>{effectiveStatus === 'open' ? '未结束' : effectiveStatus === 'done' ? '已结束' : '全部任务'}</span></summary>
            <div className="tasks-item-menu-popover tasks-tool-popover">{(['open', 'done', 'all'] as const).map(status => <button type="button" key={status} aria-current={effectiveStatus === status || undefined} onClick={() => setStatusFilter(status)}>{status === 'open' ? '未结束' : status === 'done' ? '已结束' : '全部任务'}</button>)}</div>
          </details>}
          <details className="tasks-tool-menu tasks-filter-menu">
            <summary aria-label="筛选任务" title="筛选任务" data-active={filterCount > 0 || undefined}><TaskIcon name="filter" /><span>筛选</span>{filterCount > 0 && <span className="tasks-tool-badge">{filterCount}</span>}</summary>
            <div className="tasks-item-menu-popover tasks-tool-popover tasks-filter-popover" role="group" aria-label="筛选优先级">
              <p className="tasks-tool-title">筛选 · 同时满足以下条件</p><p className="tasks-tool-title">优先级（可多选）</p>
              {(['high', 'medium', 'low'] as TaskPriority[]).map(priority => (
                <label key={priority} className="tasks-view-check">
                  <input type="checkbox" disabled={viewFilterSaving} checked={filterPriorities.includes(priority)}
                    onChange={e => setFilterPriorities(e.target.checked ? [...filterPriorities, priority] : filterPriorities.filter(item => item !== priority))} />
                  {PRIORITY_LABELS[priority]}
                </label>
              ))}
              <div className="tasks-filter-row"><span>清单</span><ThemedSelect
                size="sm"
                ariaLabel="筛选清单"
                disabled={viewFilterSaving}
                value={filterProjects[0] ?? ''}
                options={[
                  { value: '', label: '不限' },
                  ...projects
                    .filter(project => !activeView?.groupId || project.groupId === activeView.groupId)
                    .map(project => ({ value: project.id, label: `${project.name}${project.archivedAt ? '（已归档）' : ''}` }))
                ]}
                onChange={val => setFilterProjects(val ? [val] : [])}
              /></div>
              <div className="tasks-filter-row"><span>截止范围</span><ThemedSelect
                size="sm"
                ariaLabel="筛选截止范围"
                disabled={viewFilterSaving}
                value={filterDue}
                options={(Object.keys(DUE_RANGE_LABELS) as TaskDueRange[]).map(id => ({ value: id, label: DUE_RANGE_LABELS[id] }))}
                onChange={val => setFilterDue(val as TaskDueRange)}
              /></div>
              {viewFilterSaving && <p className="tasks-tool-title" role="status">正在保存筛选…</p>}
              <p className="tasks-tool-title">此处只筛选截止日期；「今天／明天／本周／下周」按任务执行区间筛选。</p>
              {filterCount > 0 && <button type="button" onClick={clearCurrentFilters} disabled={viewFilterSaving}>清除筛选</button>}
              {(filterCount > 0 || activeView || sortMode !== 'smart') && <button type="button" disabled={viewFilterSaving} onClick={() => setViewDraft({ ...emptyViewDraft, sortMode, statusFilter: effectiveStatus, groupId: activeView?.groupId ?? null, projectIds: filterProjects, priorities: filterPriorities, dueRange: filterDue })}>保存为新视图</button>}
            </div>
          </details>
          {selection !== 'done' && <details className="tasks-tool-menu">
            <summary aria-label="排序方式" title={`排序：${TASK_SORT_LABELS[sortMode]}`} data-active={sortMode !== 'smart' || undefined}><TaskIcon name="sort" /><span>排序：{TASK_SORT_LABELS[sortMode]}</span></summary>
            <div className="tasks-item-menu-popover tasks-tool-popover" role="group" aria-label="排序方式">
              {(Object.keys(TASK_SORT_LABELS) as TaskSortMode[]).map(id => (
                <button key={id} type="button" aria-current={sortMode === id || undefined}
                  onClick={e => { setSortMode(id); e.currentTarget.closest('details')?.removeAttribute('open') }}>
                  {TASK_SORT_LABELS[id]}
                </button>
              ))}
            </div>
          </details>}
          <details className="tasks-tool-menu tasks-grouping-menu"><summary aria-label="任务分组" title="任务展示分组"><TaskIcon name="group" /><span>分组：{(mode === 'list' || selection === 'done') && !listGrouped ? '不分组' : boardGroupMode === 'field' ? fields.find(field => field.id === groupFieldId)?.name : boardGroupMode === 'week' && selection === 'nextWeek' ? '下周日期' : GROUP_LABELS[boardGroupMode]}</span></summary><div className="tasks-item-menu-popover tasks-tool-popover" role="group" aria-label="看板分组方式">
            {[
              ...((mode === 'list' || selection === 'done') ? [{ value: 'none', label: '不分组' }] : []),
              { value: 'custom', label: '自定义分组' },
              { value: 'priority', label: '按优先级' },
              { value: 'due', label: '按截止时间' },
              { value: 'project', label: '按清单' },
              { value: 'status', label: '按完成状态' },
              ...(navigationSelection === 'week' ? [{ value: 'week', label: selection === 'nextWeek' ? '按下周日期' : '按本周日期' }] : []),
              ...(selection === 'overdue' ? [{ value: 'overdue', label: '按逾期时长' }] : []),
              { value: 'completed', label: '按完成日期' },
              ...fields.map(field => ({ value: `field:${field.id}`, label: `按${field.name}` }))
            ].map(option => <button type="button" key={option.value} data-grouping-value={option.value} aria-pressed={groupingValue === option.value} onClick={() => applyGrouping(option.value)}>{option.label}</button>)}
            {(mode === 'board' || listGrouped) && (
              <label className="tasks-checklist-default tasks-grouping-toggle" data-menu-keep-open>
                <input type="checkbox" checked={hideEmptyGroups} onChange={event => preferences.set('hideEmptyGroups', event.target.checked)} />
                隐藏空分组
              </label>
            )}
            {selection in SMART_DESCRIPTIONS && <button type="button" onClick={restoreRecommendedGrouping}>恢复推荐分组与排序</button>}
          </div></details>
          <details className="tasks-tool-menu tasks-field-menu">
            <summary aria-label="字段配置" title="字段配置"><TaskIcon name="fields" /><span>字段配置</span></summary>
            <div className="tasks-item-menu-popover tasks-tool-popover tasks-field-popover">
              <p className="tasks-tool-title">字段配置</p>
              <label className="tasks-checklist-default"><input type="checkbox" checked={preferences.value.expandChecklist} onChange={event => preferences.set('expandChecklist', event.target.checked)} />子任务默认展开</label>
              {onToggleQuickAdd && (
                <label className="tasks-checklist-default" data-menu-keep-open>
                  <input type="checkbox" checked={quickAddEnabled} onChange={event => onToggleQuickAdd(event.target.checked)} />
                  顶部快速添加输入框
                </label>
              )}
              <button type="button" className="tasks-fields-toggle" onClick={event => { setFieldsOpen(true); event.currentTarget.closest('details')?.removeAttribute('open') }}><TaskIcon name="plus" />管理自定义字段</button>
              <div className="tasks-field-visibility-list" role="group" aria-label="字段显示与隐藏">
                <div className="tasks-field-visibility-row"><span>任务名称</span><button type="button" disabled aria-label="任务名称始终显示" title="任务名称始终显示"><TaskIcon name="eye" /></button></div>
                {[{ id: 'start', name: '开始时间' }, { id: 'due', name: '截止时间' }, { id: 'priority', name: '优先级' }, { id: 'project', name: '所属清单' }, { id: 'note', name: '备注' }, ...fields].map(field => {
                  const visible = !hiddenFields.includes(field.id)
                  return <div className="tasks-field-visibility-row" key={field.id} data-hidden={!visible || undefined}>
                    <span>{field.name}</span>
                    <button type="button" data-menu-keep-open role="switch" aria-checked={visible} aria-label={`显示${field.name}`} title={`${visible ? '隐藏' : '显示'}${field.name}`}
                      onClick={() => setHiddenFields(current => current.includes(field.id) ? current.filter(id => id !== field.id) : [...current, field.id])}>
                      <TaskIcon name={visible ? 'eye' : 'eyeOff'} />
                    </button>
                  </div>
                })}
              </div>
            </div>
          </details>
        </div>

      </div>}

      {!isStatsMode && query && <div className="tasks-search-context">搜索结果：{query}<button type="button" aria-label="清除任务搜索条件" onClick={() => setQuery('')}>清除</button></div>}
      {!isStatsMode && !isBoardMode && selection !== 'done' && quickAddEnabled && hasLoaded && (
        <div className="tasks-quick-add-wrap">
          <form className={`tasks-quick-add${quickAddBusy ? ' is-parsing' : ''}`} onSubmit={submitQuickAdd}>
            <span className="tasks-quick-add-icon" aria-hidden="true"><TaskIcon name="plus" /></span>
            <input
              ref={quickAddInputRef}
              type="text"
              className="tasks-quick-add-input"
              value={quickAddTitle}
              disabled={quickAddBusy}
              onChange={e => {
                const next = e.target.value
                setQuickAddTitle(next)
                if (!next.trim() && !quickAddSmart) setQuickAddSmart(true)
              }}
              onKeyDown={e => {
                if (e.key === 'Escape' && quickAddTitle) {
                  e.preventDefault()
                  setQuickAddTitle('')
                  setQuickAddSmart(true)
                }
              }}
              placeholder={`在「${selectionTitle}」输入待办，支持自然语言（如：明天下午3点开周会 高优），回车创建…`}
              aria-label={`在${selectionTitle}中快速添加任务`}
            />
            {quickAddBusy ? (
              <span className="tasks-quick-add-status" role="status">
                {chopchopClient.isAiConfigured() && quickAddSmart ? 'AI 解析中…' : '创建中…'}
              </span>
            ) : quickAddTitle.trim() ? (
              <div className="tasks-quick-add-actions">
                <button
                  type="button"
                  className="tasks-quick-add-expand"
                  title="展开完整表单（设置时间、提醒、子任务）"
                  onClick={expandQuickAddToDialog}
                >
                  展开详情
                </button>
                <button type="submit" className="tasks-quick-add-submit" disabled={quickAddBusy}>
                  添加
                </button>
              </div>
            ) : (
              <kbd className="tasks-quick-add-kbd">Enter</kbd>
            )}
          </form>
          {quickAddTitle.trim() && (quickAddPreview?.summary || !quickAddSmart) && (
            <div className="tasks-quick-add-preview" role="status">
              {quickAddSmart && quickAddPreview?.summary ? (
                <>
                  <span className="tasks-quick-add-spark" aria-hidden="true">✦</span>
                  <span className="tasks-quick-add-preview-text">
                    智能识别：<strong>{quickAddPreview.title || quickAddTitle.trim()}</strong> · {quickAddPreview.summary}
                  </span>
                  <button
                    type="button"
                    className="tasks-quick-add-preview-toggle"
                    onClick={() => setQuickAddSmart(false)}
                  >
                    按原文创建
                  </button>
                </>
              ) : (
                <>
                  <span className="tasks-quick-add-preview-text is-muted">已关闭本次智能识别，回车将按原文直接创建</span>
                  <button
                    type="button"
                    className="tasks-quick-add-preview-toggle"
                    onClick={() => setQuickAddSmart(true)}
                  >
                    重新开启识别
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
      {todayCelebration && selection === 'today' && !(listIsEmpty && !isBoardMode) && !draft && hasLoaded && (
        <div className="tasks-today-cleared-banner" role="status">
          <span className="tasks-today-cleared-badge" aria-hidden="true">
            <svg className="tasks-chopchop-mark" viewBox="0 0 64 64" fill="none">
              <defs>
                <linearGradient id="cc-celebrate-banner-g" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#EA1C24" />
                  <stop offset="100%" stopColor="#C20C0C" />
                </linearGradient>
              </defs>
              <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#cc-celebrate-banner-g)" />
              <path className="tasks-chopchop-slash s-left" d="M21 44L31 20" stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" />
              <path className="tasks-chopchop-slash s-right" d="M33 44L43 20" stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" />
            </svg>
            <span className="tasks-celebrate-spark s1" />
            <span className="tasks-celebrate-spark s2" />
            <span className="tasks-celebrate-spark s3" />
            <span className="tasks-celebrate-spark s4" />
            <span className="tasks-celebrate-spark s5" />
            <span className="tasks-celebrate-spark s6" />
          </span>
          <div className="tasks-today-cleared-copy">
            <span className="tasks-today-cleared-tag">今日清零</span>
            <strong>今天的待办，麻溜清空！</strong>
            <span>一个接一个，今天全部搞定。好好歇会儿，或者顺手规划明天。</span>
          </div>
          <div className="tasks-today-cleared-actions">
            <button type="button" className="tasks-empty-action" onClick={() => setSelection('tomorrow')}>查看明天</button>
            <button type="button" className="tasks-today-cleared-close" aria-label="收起庆祝提示" onClick={() => setTodayCelebration(false)}>×</button>
          </div>
        </div>
      )}
      {listIsEmpty && !isBoardMode && !draft && hasLoaded && !(listGrouped && boardGroupMode === 'custom' && customGroups.length > 0) && (todayCelebration && selection === 'today' && filterCount === 0 && !query.trim()
        ? <div className="tasks-empty tasks-empty-celebrate" role="status">
            <span className="tasks-empty-icon-celebrate" aria-hidden="true">
              <svg className="tasks-chopchop-mark tasks-chopchop-mark-lg" viewBox="0 0 64 64" fill="none">
                <defs>
                  <linearGradient id="cc-celebrate-empty-g" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#EA1C24" />
                    <stop offset="100%" stopColor="#C20C0C" />
                  </linearGradient>
                </defs>
                <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#cc-celebrate-empty-g)" />
                <path className="tasks-chopchop-slash s-left" d="M21 44L31 20" stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" />
                <path className="tasks-chopchop-slash s-right" d="M33 44L43 20" stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" />
              </svg>
              <span className="tasks-confetti c1" />
              <span className="tasks-confetti c2" />
              <span className="tasks-confetti c3" />
              <span className="tasks-confetti c4" />
              <span className="tasks-confetti c5" />
              <span className="tasks-confetti c6" />
              <span className="tasks-confetti c7" />
              <span className="tasks-confetti c8" />
              <span className="tasks-confetti c9" />
              <span className="tasks-confetti c10" />
            </span>
            <span className="tasks-today-cleared-tag">今日清零</span>
            <h2>今天的待办，麻溜清空！</h2>
            <p>一个接一个，今天全部搞定。好好歇会儿，或者顺手规划明天的安排。</p>
            <div className="tasks-empty-actions">
              <button type="button" className="tasks-empty-action tasks-empty-action-chopchop" onClick={startCreate}><TaskIcon name="plus" />新建任务</button>
              <button type="button" className="tasks-empty-action" onClick={() => setSelection('tomorrow')}>查看明天</button>
            </div>
          </div>
        : <div className="tasks-empty">
        <span className="tasks-empty-icon"><TaskIcon name={selection === 'unplanned' ? 'unplanned' : 'task'} /></span>
        {filterCount > 0
          ? <><h2>当前条件下没有匹配的任务</h2><p>{query.trim() ? '可以调整筛选条件或搜索关键词。' : '可以在工具栏中调整筛选条件。'}</p><div className="tasks-empty-actions"><button type="button" className="tasks-empty-action" disabled={viewFilterSaving} onClick={clearCurrentFilters}>清除筛选</button>{query.trim() && <button type="button" className="tasks-empty-action" onClick={() => setQuery('')}>清空搜索</button>}</div></>
          : effectiveStatus === 'done'
          ? <><h2>{query.trim() ? '没有匹配的已完成任务' : '还没有已完成的任务'}</h2><p>{query.trim() ? '试试其他关键词，或清空搜索。' : '完成的任务会保留在这里，可随时恢复。'}</p>{query.trim() && <div className="tasks-empty-actions"><button type="button" className="tasks-empty-action" onClick={() => setQuery('')}>清空搜索</button></div>}</>
          : <><h2>{query.trim() ? '没有匹配的任务' : periodOptions ? `${selectionTitle}没有匹配的任务` : selection === 'unplanned' ? '没有待规划的任务' : selection.startsWith('project:') ? '这个清单还没有任务' : selection.startsWith('view:') ? '这个视图还没有匹配的任务' : '这里没有待办任务'}</h2><p>{query.trim() ? '试试其他关键词，或清空搜索。' : selection === 'unplanned' ? '未设置开始时间和截止时间的任务会显示在这里。' : '点击「新建任务」，记录下一件要做的事。'}</p><div className="tasks-empty-actions">{query.trim() ? <button type="button" className="tasks-empty-action" onClick={() => setQuery('')}>清空搜索</button> : <button type="button" className="tasks-empty-action tasks-empty-action-primary" onClick={startCreate}><TaskIcon name="plus" />新建任务</button>}</div></>}
      </div>)}

      {collectionDialogOpen && <TaskCollectionDialog
        title={projectEditing ? '编辑清单' : groupRenaming ? '编辑分组' : newProject !== null ? '新建清单' : '新建清单分组'}
        name={projectEditing?.name ?? groupRenaming?.name ?? newProject ?? newGroup ?? ''}
        onNameChange={name => {
          if (projectEditing) setProjectEditing({ ...projectEditing, name })
          else if (groupRenaming) setGroupRenaming({ ...groupRenaming, name })
          else if (newProject !== null) setNewProject(name)
          else setNewGroup(name)
        }}
        groups={projectEditing && !projectEditing.isDefault ? groups : newProject !== null ? groups : undefined}
        groupId={projectEditing ? (projectEditing.groupId ?? '') : projectGroupId}
        onGroupChange={id => {
          if (projectEditing) setProjectEditing({ ...projectEditing, groupId: id || null })
          else setProjectGroupId(id)
        }}
        defaultTaskKind={projectEditing ? (projectEditing.defaultTaskKind ?? null) : groupRenaming ? (groupRenaming.defaultTaskKind ?? null) : draftDefaultTaskKind}
        onDefaultTaskKindChange={kind => {
          if (projectEditing) setProjectEditing({ ...projectEditing, defaultTaskKind: kind })
          else if (groupRenaming) setGroupRenaming({ ...groupRenaming, defaultTaskKind: kind })
          else setDraftDefaultTaskKind(kind)
        }}
        inheritedKindLabel={(() => {
          const isProjectDialog = Boolean(projectEditing || newProject !== null)
          if (!isProjectDialog) return undefined
          const targetGroupId = projectEditing ? (projectEditing.groupId ?? null) : (projectGroupId || null)
          const parentGroup = targetGroupId ? groups.find(g => g.id === targetGroupId) : undefined
          const inherited = parentGroup?.defaultTaskKind ?? 'todo'
          return TASK_KIND_LABELS[inherited]
        })()}
        onApplyDefaultTaskKind={(projectEditing || groupRenaming) ? () => void applyCollectionTaskKind() : undefined}
        applyBusy={applyKindBusy}
        icon={projectEditing ? (projectEditing.icon ?? null) : groupRenaming ? (groupRenaming.icon ?? null) : draftIcon}
        color={projectEditing ? (projectEditing.color ?? null) : groupRenaming ? (groupRenaming.color ?? null) : draftColor}
        fallbackIcon={groupRenaming || newGroup !== null ? 'folder' : 'list'}
        onIconChange={icon => {
          if (projectEditing) setProjectEditing({ ...projectEditing, icon })
          else if (groupRenaming) setGroupRenaming({ ...groupRenaming, icon })
          else setDraftIcon(icon)
        }}
        onColorChange={color => {
          if (projectEditing) setProjectEditing({ ...projectEditing, color })
          else if (groupRenaming) setGroupRenaming({ ...groupRenaming, color })
          else setDraftColor(color)
        }}
        busy={projectBusy} error={error} editing={Boolean(projectEditing || groupRenaming)}
        nameLabel={projectEditing || newProject !== null ? '清单名称' : '分组名称'}
        onSubmit={projectEditing ? submitProjectEdit : groupRenaming ? submitGroupRename : newProject !== null ? submitProject : submitGroup}
        onClose={closeCollectionDialog} />}

      {fieldEdit && <TaskFieldEditor task={fieldEdit.task} field={fieldEdit.field} onClose={() => setFieldEdit(null)} onSaved={saved => {
        setTasks(current => current.map(task => task.id === saved.id ? saved : task))
        setDoneTasks(current => current.map(task => task.id === saved.id ? saved : task))
        showNotice(matchesKeywordAndFilter(saved) && matchesSelection(saved, selection) ? '修改已保存。' : '修改已保存，该任务已移出当前视图。')
      }} />}
      {draft && <TaskEditorDialog active={active} draft={draft} projects={projects} groups={groups} displayGroups={customGroups} fields={fields} busy={busy || projectBusy} error={error} dialogRef={taskDialogRef} onChange={setDraft} onCreateProject={createDraftProject} onClose={() => { if (!busy && !projectBusy) setDraft(null) }} onSubmit={submitDraft} />}

      {viewDraft && <div className="tasks-dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setViewDraft(null) }}>
        <div ref={viewDialogRef} className="tasks-dialog tasks-view-dialog" role="dialog" aria-modal="true" aria-labelledby="tasks-view-dialog-title" onMouseDown={event => event.stopPropagation()}>
          <header className="tasks-dialog-header">
            <h2 id="tasks-view-dialog-title">{viewDraft.id ? '编辑视图' : '新建视图'}</h2>
            <button type="button" aria-label="关闭视图弹窗" onClick={() => setViewDraft(null)}>×</button>
          </header>
          <form className="tasks-form" onSubmit={submitViewDraft} aria-label={viewDraft.id ? '编辑视图' : '新建视图'}>
            {error && <p role="alert" className="tasks-error">{error}</p>}
            <label className="tasks-view-property">
              <span className="tasks-view-property-name">名称：</span>
              <input value={viewDraft.name} onChange={e => setViewDraft({ ...viewDraft, name: e.target.value })}
                autoFocus aria-label="视图名称" placeholder="例如：高优跟进" />
            </label>
            <fieldset className="tasks-view-filters">
              <legend>视图范围</legend>
              <div className="tasks-view-property">
                <span className="tasks-view-property-name">分组：</span>
                <ThemedSelect
                  ariaLabel="视图分组"
                  value={viewDraft.groupId ?? ''}
                  options={[
                    { value: '', label: '不限' },
                    ...groups.map(group => ({ value: group.id, label: group.name })),
                    ...(viewDraft.groupId && !groups.some(group => group.id === viewDraft.groupId)
                      ? [{ value: viewDraft.groupId, label: '已删除分组' }]
                      : [])
                  ]}
                  onChange={val => {
                    const groupId = val || null
                    setViewDraft({ ...viewDraft, groupId, projectIds: viewDraft.projectIds.filter(id => projects.some(project => project.id === id && !project.archivedAt && (!groupId || project.groupId === groupId))) })
                  }}
                />
              </div>
              <div className="tasks-view-property">
                <span className="tasks-view-property-name">清单：</span>
                <ThemedSelect
                  ariaLabel="视图清单"
                  value={viewDraft.projectIds.length > 1 ? '__existing_multiple__' : viewDraft.projectIds[0] ?? ''}
                  options={[
                    { value: '', label: '不限' },
                    ...(viewDraft.projectIds.length > 1
                      ? [{ value: '__existing_multiple__', label: `已选 ${viewDraft.projectIds.length} 个清单（保留原筛选）` }]
                      : []),
                    ...projects
                      .filter(project => !project.archivedAt && (!viewDraft.groupId || project.groupId === viewDraft.groupId))
                      .map(project => ({ value: project.id, label: project.name })),
                    ...(viewDraft.projectIds.length === 1 && !projects.some(project => project.id === viewDraft.projectIds[0] && !project.archivedAt && (!viewDraft.groupId || project.groupId === viewDraft.groupId))
                      ? [{ value: viewDraft.projectIds[0], label: '原清单（当前不可用）' }]
                      : [])
                  ]}
                  onChange={val => {
                    if (val !== '__existing_multiple__') setViewDraft({ ...viewDraft, projectIds: val ? [val] : [] })
                  }}
                />
              </div>
            </fieldset>
            <p className="tasks-tool-title">筛选和排序在视图工具栏中调整，会自动保存到当前视图。</p>
            <div className="tasks-form-actions">
              <button type="button" onClick={() => setViewDraft(null)}>取消</button>
              <button type="submit" disabled={busy}>{viewDraft.id ? '保存' : '创建'}</button>
            </div>
          </form>
        </div>
      </div>}

      {fieldsOpen && <TaskFieldsDialog fields={fields} busy={busy} error={error} onSave={saveField} onDelete={removeField} onClose={() => setFieldsOpen(false)} />}
      {trashOpen && <TaskTrashDialog onClose={() => setTrashOpen(false)} onChanged={() => reloadRef.current()} />}
      {backupOpen && <TaskBackupDialog onClose={() => setBackupOpen(false)} />}
      {manageViewsOpen && <TaskViewManageDialog
        entries={navEntries.map(({ key, label, icon, custom }) => ({ key: key as string, label, icon, custom }))}
        hidden={nav.hidden}
        onClose={() => setManageViewsOpen(false)}
        onToggle={key => setNavConfig(current => {
          const base = normalizeTaskNavConfig(current, views)
          return { ...base, hidden: base.hidden.includes(key) ? base.hidden.filter(item => item !== key) : [...base.hidden, key] }
        })}
        onReorder={next => setNavConfig(current => normalizeTaskNavConfig({ ...current, order: next }, views))}
        onEditView={view => { setManageViewsOpen(false); setViewDraft({ id: view.id, groupId: view.groupId ?? null, name: view.name, projectIds: [...view.projectIds], priorities: [...view.priorities], dueRange: view.dueRange }) }}
        onDeleteView={view => { void removeView(view) }}
      />}
      {detailMembers && detailMembers.length >= 2 && <OverdueDetails onCompleteAll={() => completeOverdueSeries(detailSeries!, detailMembers)} onDeleteAll={() => void deleteOverdueSeries(detailSeries!, detailMembers)} members={detailMembers} busy={actionPending} completingTasks={completingTasks} error={error} onClose={() => setDetailSeries(null)} onComplete={complete} onDelete={id => void remove(id)} onEdit={task => setDraft(draftFromTask(task))} />}
      {sourcePreview && <TaskSourceDialog source={sourcePreview} onClose={() => setSourcePreview(null)} onChat={onOpenChat} />}

      {!isStatsMode && (mode === 'board' || listGrouped) && boardGroupMode === 'week' && <p className="tasks-view-description">跨天任务单独展示；单日任务可拖到其他日期改期，跨天任务请编辑起止时间。</p>}
      {!isStatsMode && (mode === 'board' || listGrouped) && (boardGroupMode === 'overdue' || boardGroupMode === 'completed') && <p className="tasks-view-description">分组由实际日期自动计算，可在组内拖动排序。</p>}
      {displayGroupDraft && <TaskDisplayGroupDialog key={displayGroupDraft.id} initialName={displayGroupDraft.name} editing={Boolean(displayGroupDraft.id)} onSave={saveDisplayGroup} onCancel={() => setDisplayGroupDraft(null)} />}
      {!hasLoaded ? (
        <div className="tasks-skeleton-list" role="status" aria-busy="true" aria-label="正在加载任务">
          <span className="sr-only">正在加载任务…</span>
          {[72, 56, 84, 64, 48].map((widthPct, idx) => (
            <div key={idx} className="tasks-skeleton-card" aria-hidden="true">
              <span className="tasks-skeleton-circle" />
              <div className="tasks-skeleton-lines">
                <span className="tasks-skeleton-line is-title" style={{ width: `${widthPct}%` }} />
                <span className="tasks-skeleton-line is-meta" style={{ width: `${Math.max(28, widthPct - 24)}%` }} />
              </div>
            </div>
          ))}
        </div>
      ) : isStatsMode
        ? <TaskStatsView tasks={tasks} doneTasks={doneTasks} totalDone={totalDone} projects={projects} range={statsRange} onSelectProject={openProject} onSelectView={setSelection} />
        : isBoardMode
        ? <TasksBoard renderOverdueCount={renderOverdueCount} active={active} weekPeriod={weekPeriod} orderScope={selection} tasks={listTasks} projects={groupingProjects} fields={displayFields} sortMode={sortMode} doneCounts={doneCounts} groupingFields={fields} customGroups={customGroups} renderGroupActions={renderDisplayGroupActions} onRenameGroup={renameDisplayGroup} onNewGroup={startDisplayGroup} savedOrder={layoutOrder.orders[columnOrderScope] ?? []} onOrder={keys => layoutOrder.save(columnOrderScope, keys)} hideNote={hiddenFields.includes('note')} hideEmptyGroups={hideEmptyGroups} groupMode={boardGroupMode} groupFieldId={groupFieldId}
            onOpenProject={openProject}
            onSource={setSourcePreview}
            onRemove={remove}
            onEdit={task => setDraft(draftFromTask(task))}
            onComplete={complete}
            onReopen={reopen}
            onSetStatus={(id, status, scope) => void setStatus(id, status, scope)}
            onPostpone={postponeTask}
            onPriority={setTaskPriority}
            onDuplicate={duplicateTask}
            completingTasks={completingTasks}
            completingMode={completingMode}
            closingTasks={closingTasks}
            reopeningTasks={reopeningTasks}
            reopeningMode={reopeningMode}
            exitingTasks={exitingTasks}
            highlightedTaskId={highlightedTaskId}
            onCreate={(patch, groupId) => { setError(''); setDraft({ ...createDraft(patch), ...(boardGroupMode === 'status' && isTaskActiveStatus(groupId) ? { status: groupId } : {}), displayGroupId: boardGroupMode === 'custom' ? groupId : '' }) }}
            onEditField={editField} onMove={persistTaskMove} />
        : (!listIsEmpty || (listGrouped && boardGroupMode === 'custom' && customGroups.length > 0)) && <TaskList model={{ renderOverdueCount, listGrouped, listColumns, listTasks, selection, columnOrderScope, columnIds, layoutOrder, boardGroupMode, groupFieldId, collapsedGroups, setCollapsedGroups, focusTaskId, highlightedTaskId, selectedTaskIds, onToggleSelect: toggleTaskSelection, onRangeSelect: rangeSelectTask, taskRefs, actionPending, complete, reopen, setStatus, remove, onPostpone: postponeTask, onPriority: setTaskPriority, onDuplicate: duplicateTask, completingTasks, completingMode, closingTasks, reopeningTasks, reopeningMode, exitingTasks, hiddenFields, projects, displayFields, editField, openProject, setSourcePreview, canMoveToColumn, canReorderListTask, moveListTask, taskGroupKey, renameDisplayGroup, renderDisplayGroupActions, onEdit: task => setDraft(draftFromTask(task)) }} />}
      {hasMoreDone && <div ref={loadMoreRef} className="tasks-load-more-sentinel" aria-hidden="true" />}
    </section>
    {selectedRecords.length > 0 && !isBoardMode && !isStatsMode && (
      <div className="tasks-bulk-dock" role="toolbar" aria-label="批量操作栏">
        <span className="tasks-bulk-count">已选 <strong>{selectedRecords.length}</strong> 项</span>
        <button type="button" className="tasks-bulk-btn" disabled={bulkBusy} onClick={selectAllVisible}>
          {selectedTaskIds.size === listTasks.length ? '取消全选' : '全选'}
        </button>
        <span className="tasks-bulk-sep" aria-hidden="true" />
        {selectedRecords.some(t => isTaskActive(t)) && (
          <>
            <button type="button" className="tasks-bulk-btn is-primary" disabled={bulkBusy} onClick={bulkComplete}>
              完成
            </button>
            <button type="button" className="tasks-bulk-btn" disabled={bulkBusy} onClick={bulkPostponeTomorrow}>
              推迟明天
            </button>
          </>
        )}
        <div className="tasks-bulk-priority" role="group" aria-label="批量修改优先级">
          {(['high', 'medium', 'low'] as const).map(p => (
            <button
              key={p}
              type="button"
              className="tasks-bulk-priority-btn"
              disabled={bulkBusy}
              title={`批量设为${PRIORITY_LABELS[p]}优先级`}
              onClick={() => bulkSetPriority(p)}
            >
              <span className="tasks-priority-dot" data-priority={p} />
              {PRIORITY_LABELS[p]}
            </button>
          ))}
        </div>
        <ThemedSelect
          className="tasks-bulk-select"
          size="sm"
          ariaLabel="批量移至清单"
          disabled={bulkBusy}
          value=""
          placeholder="移至清单…"
          options={[
            { value: '', label: '移至清单…' },
            ...projects.filter(p => !p.archivedAt).map(p => ({ value: p.id, label: p.name }))
          ]}
          onChange={val => { if (val) bulkMoveProject(val) }}
        />
        <button type="button" className="tasks-bulk-btn is-danger" disabled={bulkBusy} onClick={() => void bulkRemove()}>
          删除
        </button>
        <button type="button" className="tasks-bulk-close" aria-label="退出多选 (Esc)" title="退出多选 (Esc)" onClick={clearSelection}>
          ×
        </button>
      </div>
    )}
    <ShortcutsHelpModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    {toast && <div
      key={toast.nonce}
      role="status"
      className="tasks-toast"
      data-has-undo={(toast.undoAction || toast.undoTaskId) ? 'true' : undefined}
      data-tone={toast.tone ?? (toast.undoTaskId ? 'done' : undefined)}
      data-paused={toastPaused || undefined}
      onMouseEnter={() => setToastPaused(true)}
      onMouseLeave={() => setToastPaused(false)}
    >
      {(toast.tone === 'done' || (!toast.tone && toast.undoTaskId)) && <span className="tasks-toast-check" aria-hidden="true">✓</span>}
      {toast.tone === 'abandoned' && <span className="tasks-toast-check is-abandoned" aria-hidden="true">×</span>}
      {toast.tone === 'cancelled' && <span className="tasks-toast-check is-cancelled" aria-hidden="true">–</span>}
      <span className="tasks-toast-text">{toast.text}</span>
      {(toast.undoAction || toast.undoTaskId) && <button type="button" className="tasks-toast-undo" title={`撤销 (${formatShortcut('Z')})`} onClick={() => { const action = toast.undoAction; const id = toast.undoTaskId; setToast(null); if (action) action(); else if (id) reopen(id) }}>撤销</button>}
      <button type="button" className="tasks-toast-close" aria-label="关闭提示" onClick={() => setToast(null)}>×</button>
      <span
        className="tasks-toast-progress"
        aria-hidden="true"
        style={{
          animationDuration: `${toast.duration}ms`,
          animationPlayState: toastPaused ? 'paused' : 'running'
        }}
      />
    </div>}
  </div></ChecklistDisplayContext.Provider>
}
