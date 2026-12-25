import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { TaskRecord, TaskProject, TaskView, TaskSelectField, TaskGroup, TaskPriority, TaskDueRange } from '@chopchop/shared'
import type { TaskViewPreferences } from './taskViewPreferences'
import { LatestTaskRequest, TaskCalendar, type TaskSelection as Selection } from './taskData'

interface TaskDataQuery extends Pick<TaskViewPreferences, 'groupMode' | 'groupFieldId' | 'customGroups'> {
  selection: Selection
  setSelection: Dispatch<SetStateAction<Selection>>
  query: string
  effectiveStatus: 'open' | 'done' | 'all'
  temporaryPriorities: TaskPriority[]
  temporaryProjects: string[]
  temporaryDue: TaskDueRange
  /** When true, background sync reloads (WS self-echo / reconciliation) wait until active animations and in-flight mutations finish. */
  isSyncDeferred?: () => boolean
  onError(message: string): void
}

export function useTaskData({ selection, setSelection, query, groupMode, groupFieldId, customGroups,
  effectiveStatus, temporaryPriorities, temporaryProjects, temporaryDue, isSyncDeferred, onError }: TaskDataQuery, active: boolean) {
  const [tasks, setTasks] = useState<TaskRecord[]>([])
  const [doneTasks, setDoneTasks] = useState<TaskRecord[]>([])
  const [totalDone, setTotalDone] = useState(0)
  const [matchedDone, setMatchedDone] = useState(0)
  const [doneLimit, setDoneLimit] = useState(50)
  const [loading, setLoading] = useState(false)
  const [hasLoaded, setHasLoaded] = useState(false)
  const hasLoadedRef = useRef(false)
  const requests = useRef(new LatestTaskRequest())
  const changeSeq = useRef(0)
  const pendingSyncRef = useRef(false)
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isSyncDeferredRef = useRef(isSyncDeferred)
  isSyncDeferredRef.current = isSyncDeferred
  const [projects, setProjects] = useState<TaskProject[]>([])
  const [views, setViews] = useState<TaskView[]>([])
  const [fields, setFields] = useState<TaskSelectField[]>([])
  const [quarantineNotice, setQuarantineNotice] = useState('')
  const [groups, setGroups] = useState<TaskGroup[]>([])
  const activeView = selection.startsWith('view:') ? views.find(view => view.id === selection.slice(5)) : undefined
  const filterPriorities = activeView?.priorities ?? temporaryPriorities
  const filterProjects = activeView?.projectIds ?? temporaryProjects
  const filterDue = activeView?.dueRange ?? temporaryDue
  const groupingQuery = JSON.stringify({ mode: groupMode === 'field' && !fields.some(field => field.id === groupFieldId) ? 'priority' : groupMode, fieldId: groupFieldId, groups: customGroups.map(group => ({ id: group.id, taskIds: group.taskIds })) })
  const countsKey = JSON.stringify([selection, query, filterPriorities, filterProjects, filterDue, groupingQuery])
  // Open tasks are returned in full and filtered locally. Only completed
  // tasks need another server page when the selection or filters change.
  const requestKey = effectiveStatus === 'open' ? JSON.stringify(['open', selection.startsWith('project:') ? selection : '', query, filterPriorities, filterProjects, filterDue]) : JSON.stringify([countsKey, doneLimit])
  const loadedRequestKey = useRef('')
  const activeRef = useRef(active)
  activeRef.current = active
  const [doneCountsResult, setDoneCountsResult] = useState<{ key: string; counts: Record<string, number> } | null>(null)
  // Only rely on server-side doneGroupCounts when closed tasks are paginated; when all matching
  // closed tasks are loaded locally, compute live counts directly so optimistic changes never lag or flash.
  const hasMoreDone = effectiveStatus !== 'open' && doneTasks.length < matchedDone
  const doneCounts = hasMoreDone && doneCountsResult?.key === countsKey && Object.keys(doneCountsResult.counts).length > 0
    ? doneCountsResult.counts
    : undefined

  const reload = useCallback((silent = false, deferWhileBusy = false) => {
    if (deferWhileBusy && isSyncDeferredRef.current?.()) {
      pendingSyncRef.current = true
      return
    }
    loadedRequestKey.current = ''
    if (!silent && !hasLoadedRef.current) setLoading(true)
    const includeDone = effectiveStatus !== 'open'
    void requests.current.run(() => Promise.all([window.electronAPI.tasks.list({
      doneLimit, doneQuery: query, donePriorities: activeView ? [] : filterPriorities,
      doneProjectIds: activeView ? [] : filterProjects, doneDueRange: activeView ? 'any' : filterDue,
      doneSelection: selection, doneGrouping: includeDone ? JSON.parse(groupingQuery) : undefined,
      includeDone, includeDoneViewCounts: false
    }), window.electronAPI.tasks.projects(), window.electronAPI.tasks.views(), window.electronAPI.tasks.fields(), window.electronAPI.tasks.groups()]), ([list, projectList, viewList, fieldList, groupList]) => {
      // If a local animation or mutation began while this background sync was in flight,
      // skip applying the potentially stale snapshot and reconcile once the transition settles.
      if (deferWhileBusy && isSyncDeferredRef.current?.()) {
        pendingSyncRef.current = true
        return
      }
      pendingSyncRef.current = false
      loadedRequestKey.current = requestKey
      hasLoadedRef.current = true
      setHasLoaded(true)
      setTasks(list.open)
      setDoneTasks(list.done)
      setTotalDone(list.totalDone ?? list.done.length)
      setMatchedDone(list.matchedDone)
      setDoneCountsResult({ key: countsKey, counts: list.doneGroupCounts })
      setProjects(projectList)
      setViews(viewList)
      setFields(fieldList)
      setGroups(groupList)
      setSelection(current => ((current.startsWith('project:') && !projectList.some(project => project.id === current.slice(8))) ||
        (current.startsWith('view:') && !viewList.some(view => view.id === current.slice(5)))) ? 'today' : current)
      setQuarantineNotice(list.quarantinedAt ? '任务数据文件曾无法读取，已重建空库，原文件已隔离保存。' : '')
    }, reason => onError(String(reason)), () => setLoading(false))
  }, [doneLimit, query, filterPriorities, filterProjects, filterDue, selection, groupingQuery, countsKey, requestKey, effectiveStatus, activeView])

  const reloadRef = useRef(reload)
  reloadRef.current = reload

  const scheduleBackgroundSync = useCallback((delayMs = 180) => {
    if (!activeRef.current) {
      requests.current.invalidate()
      return
    }
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current)
    syncTimerRef.current = setTimeout(() => {
      syncTimerRef.current = null
      if (isSyncDeferredRef.current?.()) {
        pendingSyncRef.current = true
        return
      }
      pendingSyncRef.current = false
      reloadRef.current(true, true)
    }, delayMs)
  }, [])

  const flushPendingSync = useCallback(() => {
    if (!pendingSyncRef.current || !activeRef.current || isSyncDeferredRef.current?.()) return
    pendingSyncRef.current = false
    scheduleBackgroundSync(70)
  }, [scheduleBackgroundSync])

  const requestDeferredSync = useCallback(() => {
    if (isSyncDeferredRef.current?.()) {
      pendingSyncRef.current = true
      return
    }
    scheduleBackgroundSync(70)
  }, [scheduleBackgroundSync])

  const calendarDay = useRef(new TaskCalendar(Date.now()))
  useEffect(() => {
    if (!active) return
    let timer: ReturnType<typeof setTimeout>
    const checkDay = () => {
      const { changed, delay } = calendarDay.current.check(Date.now())
      if (changed) reloadRef.current(true, true)
      clearTimeout(timer)
      timer = setTimeout(checkDay, delay)
    }
    checkDay()
    window.addEventListener('focus', checkDay)
    return () => { clearTimeout(timer); window.removeEventListener('focus', checkDay) }
  }, [active])

  const previousQuery = useRef(query)
  useEffect(() => {
    const typing = previousQuery.current !== query
    previousQuery.current = query
    if (!active || loadedRequestKey.current === requestKey) return
    if (!typing) {
      reload(hasLoadedRef.current)
      return () => { requests.current.invalidate() }
    }
    const timer = setTimeout(() => reload(true), 120)
    return () => { clearTimeout(timer); requests.current.invalidate() }
  }, [active, reload, requestKey])

  // Debounce WebSocket change bursts and defer background sync while local animations/mutations are active.
  useEffect(() => {
    const unsubscribe = window.electronAPI.tasks.onChanged(() => {
      changeSeq.current++
      loadedRequestKey.current = ''
      if (activeRef.current) {
        if (isSyncDeferredRef.current?.()) {
          pendingSyncRef.current = true
          if (syncTimerRef.current) {
            clearTimeout(syncTimerRef.current)
            syncTimerRef.current = null
          }
        } else {
          scheduleBackgroundSync(180)
        }
      } else {
        requests.current.invalidate()
      }
    })
    return () => {
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current)
        syncTimerRef.current = null
      }
      unsubscribe()
    }
  }, [scheduleBackgroundSync])

  useEffect(() => () => { requests.current.invalidate() }, [])
  useEffect(() => { setDoneLimit(50) }, [query, filterPriorities, filterProjects, filterDue, selection])

  return {
    tasks, setTasks, doneTasks, setDoneTasks, totalDone, setTotalDone, matchedDone, setMatchedDone, doneLimit, setDoneLimit,
    loading, hasLoaded, projects, setProjects, views, setViews, fields, groups, setGroups,
    quarantineNotice, activeView, filterPriorities, filterProjects, filterDue, doneCounts,
    changeSeq, reload, reloadRef, flushPendingSync, requestDeferredSync
  }
}
