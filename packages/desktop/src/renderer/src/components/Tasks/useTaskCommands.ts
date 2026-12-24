import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import {
  TASK_STATUS_LABELS,
  isTaskActive,
  isTaskActiveStatus,
  isTaskClosedStatus,
  type TaskDeleteMode,
  type TaskRecord,
  type TaskStatus,
  type TaskStatusScope
} from '@chopchop/shared'
import type { useConfirm } from '../common/ConfirmProvider'
import { playTaskCompleteSound, playTaskReopenSound } from '../../utils/sound'

export interface TaskToastNotice {
  text: string
  undoTaskId?: string
}

interface Options {
  reload(silent?: boolean): void
  changeSeq?: MutableRefObject<number>
  tasks?: TaskRecord[]
  setTasks?: Dispatch<SetStateAction<TaskRecord[]>>
  doneTasks?: TaskRecord[]
  setDoneTasks?: Dispatch<SetStateAction<TaskRecord[]>>
  /** Whether the current view hides completed tasks (triggers collapse-exit animation). */
  exitOnComplete?: boolean
  /** Whether the current view only shows completed tasks (triggers collapse-exit animation on reopen). */
  exitOnReopen?: boolean
  /** Called right when a task completion starts (for Today Zero detection). */
  onTaskCompleted?: (task: TaskRecord, delayMs: number) => void
  onError(message: string): void
  onNotice(message: string | TaskToastNotice): void
  confirm: ReturnType<typeof useConfirm>
}

const COMPLETE_EXIT_MS = 440
const COMPLETE_STAY_MS = 280
const REOPEN_EXIT_MS = 380
const REOPEN_STAY_MS = 240

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function truncateTitle(title: string, max = 18): string {
  const trimmed = title.trim()
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed
}

/** Single-task commands with optimistic local state updates and smooth complete/reopen transitions. */
export function useTaskCommands({
  reload,
  changeSeq,
  tasks,
  setTasks,
  doneTasks,
  setDoneTasks,
  exitOnComplete = true,
  exitOnReopen = false,
  onTaskCompleted,
  onError,
  onNotice,
  confirm
}: Options) {
  const actionLock = useRef(false)
  const [actionPending, setActionPending] = useState(false)
  const pendingIds = useRef(new Set<string>())
  const inFlightComplete = useRef(new Map<string, Promise<unknown>>())
  const inFlightReopen = useRef(new Map<string, Promise<unknown>>())
  const [completingTasks, setCompletingTasks] = useState<Record<string, TaskRecord>>({})
  const [reopeningTasks, setReopeningTasks] = useState<Record<string, TaskRecord>>({})
  const completionTimers = useRef(new Map<string, number>())
  const reopenTimers = useRef(new Map<string, number>())
  const exitOnCompleteRef = useRef(exitOnComplete)
  exitOnCompleteRef.current = exitOnComplete
  const exitOnReopenRef = useRef(exitOnReopen)
  exitOnReopenRef.current = exitOnReopen
  const onTaskCompletedRef = useRef(onTaskCompleted)
  onTaskCompletedRef.current = onTaskCompleted

  useEffect(() => () => {
    for (const timer of completionTimers.current.values()) window.clearTimeout(timer)
    completionTimers.current.clear()
    for (const timer of reopenTimers.current.values()) window.clearTimeout(timer)
    reopenTimers.current.clear()
  }, [])

  const clearCompleting = (id: string) => {
    const timer = completionTimers.current.get(id)
    if (timer !== undefined) {
      window.clearTimeout(timer)
      completionTimers.current.delete(id)
    }
    setCompletingTasks(prev => {
      if (!(id in prev)) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  const clearReopening = (id: string) => {
    const timer = reopenTimers.current.get(id)
    if (timer !== undefined) {
      window.clearTimeout(timer)
      reopenTimers.current.delete(id)
    }
    setReopeningTasks(prev => {
      if (!(id in prev)) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  const performAction = async (operation: () => Promise<unknown>) => {
    if (actionLock.current) return
    actionLock.current = true
    setActionPending(true)
    onError('')
    onNotice('')
    const seqBefore = changeSeq?.current ?? 0
    try {
      await operation()
      if (!changeSeq || changeSeq.current === seqBefore) reload(true)
    } catch (reason) {
      onNotice('')
      onError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      actionLock.current = false
      setActionPending(false)
    }
  }

  const complete = (id: string) => {
    if (pendingIds.current.has(id) || completionTimers.current.has(id)) return
    const reopeningTarget = reopeningTasks[id]
    if (reopeningTarget) clearReopening(id)
    const inflightReopen = inFlightReopen.current.get(id)
    const target = tasks?.find(t => t.id === id) ?? (reopeningTarget ? { ...reopeningTarget, status: 'open' as const, completedAt: null } : undefined)
    if (!target || !setTasks || !setDoneTasks) {
      void performAction(() => window.electronAPI.tasks.complete(id))
      return
    }
    pendingIds.current.add(id)
    onError('')
    playTaskCompleteSound()
    const label = truncateTitle(target.title)
    onNotice({ text: `已完成「${label}」`, undoTaskId: id })

    const now = Date.now()
    const optimisticDone: TaskRecord = { ...target, status: 'done', completedAt: now, updatedAt: now }
    const delayMs = prefersReducedMotion() ? 0 : (exitOnCompleteRef.current ? COMPLETE_EXIT_MS : COMPLETE_STAY_MS)
    onTaskCompletedRef.current?.(target, delayMs)

    const finalizeLocalMove = () => {
      setTasks(prev => prev.filter(t => t.id !== id))
      setDoneTasks(prev => [optimisticDone, ...prev.filter(t => t.id !== id)])
    }

    if (delayMs > 0) {
      setCompletingTasks(prev => ({ ...prev, [id]: target }))
      const timer = window.setTimeout(() => {
        completionTimers.current.delete(id)
        setCompletingTasks(prev => {
          if (!(id in prev)) return prev
          const next = { ...prev }
          delete next[id]
          return next
        })
        finalizeLocalMove()
      }, delayMs)
      completionTimers.current.set(id, timer)
    } else {
      finalizeLocalMove()
    }

    const runComplete = () => window.electronAPI.tasks.complete(id)
    const request = (inflightReopen ? inflightReopen.then(runComplete, runComplete) : runComplete())
      .then(result => {
        // Server may return { completed, next } for completion-based recurring tasks
        const payload = result as unknown as { completed?: TaskRecord; next?: TaskRecord } | TaskRecord
        if (payload && typeof payload === 'object' && 'next' in payload && payload.next) {
          const spawned = payload.next
          setTasks(prev => [spawned, ...prev.filter(t => t.id !== spawned.id)])
          onNotice({ text: `已完成「${label}」，已生成下一期`, undoTaskId: id })
        }
      })
      .catch(reason => {
        clearCompleting(id)
        setTasks(prev => [target, ...prev.filter(t => t.id !== id)])
        setDoneTasks(prev => prev.filter(t => t.id !== id))
        onNotice('')
        onError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => {
        inFlightComplete.current.delete(id)
        pendingIds.current.delete(id)
      })
    inFlightComplete.current.set(id, request)
  }

  const reopen = (id: string) => {
    const animatingTarget = completingTasks[id]
    if (animatingTarget) clearCompleting(id)
    if (reopenTimers.current.has(id)) return
    const inflight = inFlightComplete.current.get(id)
    if (pendingIds.current.has(id) && !animatingTarget && !inflight) return
    const target = doneTasks?.find(t => t.id === id) ?? (animatingTarget ? { ...animatingTarget, status: 'done' as const } : undefined)
    if (!target || !setTasks || !setDoneTasks) {
      void performAction(() => window.electronAPI.tasks.reopen(id))
      return
    }
    pendingIds.current.add(id)
    onError('')
    playTaskReopenSound()
    const label = truncateTitle(target.title)
    onNotice(`已恢复「${label}」`)

    const now = Date.now()
    const optimisticOpen: TaskRecord = { ...target, status: 'open', completedAt: null, updatedAt: now }
    // If the user clicked Undo while the task was still mid-completion animation, snap back immediately
    const delayMs = (animatingTarget || prefersReducedMotion())
      ? 0
      : (exitOnReopenRef.current ? REOPEN_EXIT_MS : REOPEN_STAY_MS)

    const finalizeLocalRestore = () => {
      setDoneTasks(prev => prev.filter(t => t.id !== id))
      setTasks(prev => [optimisticOpen, ...prev.filter(t => t.id !== id)])
    }

    if (delayMs > 0) {
      setReopeningTasks(prev => ({ ...prev, [id]: target }))
      const timer = window.setTimeout(() => {
        reopenTimers.current.delete(id)
        setReopeningTasks(prev => {
          if (!(id in prev)) return prev
          const next = { ...prev }
          delete next[id]
          return next
        })
        finalizeLocalRestore()
      }, delayMs)
      reopenTimers.current.set(id, timer)
    } else {
      finalizeLocalRestore()
    }

    const runReopen = () => window.electronAPI.tasks.reopen(id)
    const request = (inflight ? inflight.then(runReopen, runReopen) : runReopen())
      .catch(reason => {
        clearReopening(id)
        setDoneTasks(prev => [target, ...prev.filter(t => t.id !== id)])
        setTasks(prev => prev.filter(t => t.id !== id))
        onNotice('')
        onError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => {
        inFlightReopen.current.delete(id)
        pendingIds.current.delete(id)
      })
    inFlightReopen.current.set(id, request)
  }

  const setStatus = async (id: string, nextStatus: TaskStatus, requestedScope?: TaskStatusScope) => {
    const openTarget = tasks?.find(t => t.id === id)
    const doneTarget = doneTasks?.find(t => t.id === id)
    const target = openTarget ?? doneTarget
    if (!target) {
      await performAction(() => window.electronAPI.tasks.setStatus(id, nextStatus, requestedScope ? { scope: requestedScope } : undefined))
      return
    }
    if (target.status === nextStatus && requestedScope !== 'series') return
    if (nextStatus === 'done' && isTaskActive(target) && requestedScope !== 'series') {
      complete(id)
      return
    }
    if (nextStatus === 'open' && !isTaskActive(target)) {
      reopen(id)
      return
    }

    let scope: TaskStatusScope = requestedScope ?? 'single'
    const isClosingAbandonOrCancel = nextStatus === 'abandoned' || nextStatus === 'cancelled'
    const actionLabel = nextStatus === 'abandoned' ? '放弃' : '取消'
    if (isClosingAbandonOrCancel && target.recurrence !== 'none' && isTaskActive(target)) {
      if (requestedScope === 'series') {
        const ok = await confirm({
          title: `${actionLabel}整个重复系列`,
          message: `将该重复系列所有未结束的期次标记为「${TASK_STATUS_LABELS[nextStatus]}」，并停止后续自动生成？`,
          confirmLabel: `${actionLabel}整个系列`
        })
        if (!ok) return
      } else if (requestedScope === undefined) {
        let onlyThis = true
        const ok = await confirm({
          title: `${actionLabel}重复任务`,
          message: `将任务标记为「${TASK_STATUS_LABELS[nextStatus]}」？`,
          confirmLabel: `确认${actionLabel}`,
          checkbox: {
            label: `仅${actionLabel}这一次（后续重复照常继续）`,
            defaultChecked: true,
            onChange: checked => { onlyThis = checked }
          }
        })
        if (!ok) return
        scope = onlyThis ? 'single' : 'series'
      }
    }

    if (pendingIds.current.has(id)) return
    clearCompleting(id)
    clearReopening(id)
    if (!setTasks || !setDoneTasks) {
      await performAction(() => window.electronAPI.tasks.setStatus(id, nextStatus, { scope }))
      return
    }

    pendingIds.current.add(id)
    onError('')
    const prevTasks = tasks
    const prevDone = doneTasks
    const now = Date.now()
    const targetActive = isTaskActiveStatus(nextStatus)
    const label = truncateTitle(target.title)

    if (isTaskClosedStatus(nextStatus)) {
      const closedAt = isTaskActive(target) ? now : (target.completedAt ?? now)
      if (scope === 'series' && target.recurrenceSeriesId) {
        const sid = target.recurrenceSeriesId
        const affected = (tasks ?? []).filter(t => t.recurrenceSeriesId === sid || t.id === id)
        const affectedIds = new Set(affected.map(t => t.id))
        const closedList = affected.map(t => ({ ...t, status: nextStatus, completedAt: t.completedAt ?? now, updatedAt: now }))
        setTasks(prev => prev.filter(t => !affectedIds.has(t.id)))
        setDoneTasks(prev => [...closedList, ...prev.filter(t => !affectedIds.has(t.id))])
      } else {
        const closedTask: TaskRecord = { ...target, status: nextStatus, completedAt: closedAt, updatedAt: now }
        setTasks(prev => prev.filter(t => t.id !== id))
        setDoneTasks(prev => [closedTask, ...prev.filter(t => t.id !== id)])
      }
      onNotice(scope === 'series'
        ? `已将「${label}」整个系列标记为${TASK_STATUS_LABELS[nextStatus]}`
        : { text: `已将「${label}」标记为${TASK_STATUS_LABELS[nextStatus]}`, undoTaskId: id })
    } else if (targetActive) {
      const updatedTask: TaskRecord = { ...target, status: nextStatus, completedAt: null, updatedAt: now }
      if (doneTarget) {
        setDoneTasks(prev => prev.filter(t => t.id !== id))
        setTasks(prev => [updatedTask, ...prev.filter(t => t.id !== id)])
      } else {
        setTasks(prev => prev.map(t => (t.id === id ? updatedTask : t)))
      }
      onNotice(`已将「${label}」设为${TASK_STATUS_LABELS[nextStatus]}`)
    }

    try {
      await window.electronAPI.tasks.setStatus(id, nextStatus, { scope })
      if (scope === 'series' || target.recurrence !== 'none') reload(true)
    } catch (reason) {
      if (prevTasks) setTasks(prevTasks)
      if (prevDone) setDoneTasks(prevDone)
      onNotice('')
      onError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      pendingIds.current.delete(id)
    }
  }

  const remove = async (id: string, requestedMode?: TaskDeleteMode) => {
    const openTarget = tasks?.find(t => t.id === id)
    const doneTarget = doneTasks?.find(t => t.id === id)
    const target = openTarget ?? doneTarget
    const isRecurringOpen = Boolean(openTarget && openTarget.recurrence !== 'none')
    let mode: TaskDeleteMode = requestedMode ?? 'default'

    if (requestedMode === 'series') {
      if (!await confirm({ title: '删除整个重复系列', message: '将该重复系列的所有未完成期次一并移入回收站？之后可以恢复。', confirmLabel: '删除整个系列', tone: 'danger' })) return
    } else if (requestedMode === 'single') {
      if (!await confirm({ title: '仅删除这一次', message: '将本期移入回收站，后续重复计划照常继续？', confirmLabel: '仅删除本次', tone: 'danger' })) return
    } else if (isRecurringOpen) {
      let keepSeries = true
      const ok = await confirm({
        title: '删除重复任务',
        message: '将本期任务移入回收站？之后可以恢复。',
        confirmLabel: '删除',
        tone: 'danger',
        checkbox: {
          label: '仅删除这一次（后续重复照常继续）',
          defaultChecked: true,
          onChange: checked => { keepSeries = checked }
        }
      })
      if (!ok) return
      mode = keepSeries ? 'single' : 'default'
    } else {
      if (!await confirm({ title: '删除任务', message: '将这个任务移入回收站？之后可以恢复。' })) return
    }

    if (pendingIds.current.has(id)) return
    clearCompleting(id)
    clearReopening(id)
    if (!target || !setTasks || !setDoneTasks) {
      void performAction(() => window.electronAPI.tasks.remove(id, { mode }))
      return
    }
    pendingIds.current.add(id)
    onError('')
    onNotice('')
    const prevTasks = tasks
    const prevDone = doneTasks
    if (mode === 'series' && target.recurrenceSeriesId) {
      const sid = target.recurrenceSeriesId
      setTasks(prev => prev.filter(t => t.recurrenceSeriesId !== sid))
      if (doneTarget) setDoneTasks(prev => prev.filter(t => t.id !== id))
    } else {
      if (openTarget) setTasks(prev => prev.filter(t => t.id !== id))
      if (doneTarget) setDoneTasks(prev => prev.filter(t => t.id !== id))
    }

    void window.electronAPI.tasks.remove(id, { mode })
      .then(() => {
        if (mode === 'single' || mode === 'series') reload(true)
      })
      .catch(reason => {
        if (prevTasks) setTasks(prevTasks)
        if (prevDone) setDoneTasks(prevDone)
        onError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => {
        pendingIds.current.delete(id)
      })
  }

  return { actionLock, actionPending, setActionPending, performAction, complete, reopen, setStatus, remove, completingTasks, reopeningTasks }
}
