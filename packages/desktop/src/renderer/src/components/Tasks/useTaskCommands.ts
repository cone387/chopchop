import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import {
  TASK_STATUS_LABELS,
  isTaskActive,
  isTaskActiveStatus,
  isTaskClosedStatus,
  type TaskActiveStatus,
  type TaskDeleteMode,
  type TaskRecord,
  type TaskStatus,
  type TaskStatusScope
} from '@chopchop/shared'
import type { useConfirm } from '../common/ConfirmProvider'
import { playTaskCloseSound, playTaskCompleteSound, playTaskReopenSound } from '../../utils/sound'

export interface TaskToastNotice {
  text: string
  undoTaskId?: string
  undoAction?: () => void
  tone?: 'done' | 'abandoned' | 'cancelled' | 'info'
}

export interface ClosingTaskEntry {
  task: TaskRecord
  targetStatus: 'abandoned' | 'cancelled'
}

export interface ExitingTaskEntry {
  task: TaskRecord
  reason: 'remove' | 'postpone'
}

interface Options {
  reload(silent?: boolean): void
  changeSeq?: MutableRefObject<number>
  tasks?: TaskRecord[]
  setTasks?: Dispatch<SetStateAction<TaskRecord[]>>
  doneTasks?: TaskRecord[]
  setDoneTasks?: Dispatch<SetStateAction<TaskRecord[]>>
  setTotalDone?: Dispatch<SetStateAction<number>>
  /** Whether closing a task removes it from its current view or group (triggers collapse-exit animation). */
  exitOnComplete?: boolean
  /** Whether reopening a task removes it from its current view or group (triggers collapse-exit animation). */
  exitOnReopen?: boolean
  /** Called right when a task completion starts (for Today Zero detection). */
  onTaskCompleted?: (task: TaskRecord, delayMs: number) => void
  /** Called once all active animations and in-flight optimistic mutations have settled. */
  onSettled?: () => void
  /** Request a silent background sync after animations/mutations settle (e.g. recurring task rollover). */
  onNeedsSync?: () => void
  onError(message: string): void
  onNotice(message: string | TaskToastNotice): void
  confirm: ReturnType<typeof useConfirm>
}

const COMPLETE_EXIT_MS = 420
const COMPLETE_STAY_MS = 260
const CLOSE_EXIT_MS = 340
const CLOSE_STAY_MS = 220
const REOPEN_EXIT_MS = 340
const REOPEN_STAY_MS = 220
const REMOVE_EXIT_MS = 260
const POSTPONE_EXIT_MS = 280

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function truncateTitle(title: string, max = 18): string {
  const trimmed = title.trim()
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed
}

/** Single-task commands with optimistic local state updates, quiet-gate mutation tracking, and smooth transitions. */
export function useTaskCommands({
  reload,
  changeSeq,
  tasks,
  setTasks,
  doneTasks,
  setDoneTasks,
  setTotalDone,
  exitOnComplete = true,
  exitOnReopen = false,
  onTaskCompleted,
  onSettled,
  onNeedsSync,
  onError,
  onNotice,
  confirm
}: Options) {
  const actionLock = useRef(false)
  const [actionPending, setActionPending] = useState(false)
  const pendingIds = useRef(new Set<string>())
  const inFlightCount = useRef(0)
  const inFlightClose = useRef(new Map<string, Promise<unknown>>())
  const inFlightReopen = useRef(new Map<string, Promise<unknown>>())
  const cancelCloseMap = useRef(new Map<string, () => void>())

  const [completingTasks, setCompletingTasks] = useState<Record<string, TaskRecord>>({})
  const [closingTasks, setClosingTasks] = useState<Record<string, ClosingTaskEntry>>({})
  const [reopeningTasks, setReopeningTasks] = useState<Record<string, TaskRecord>>({})
  const [exitingTasks, setExitingTasks] = useState<Record<string, ExitingTaskEntry>>({})

  const completionTimers = useRef(new Map<string, number>())
  const closingTimers = useRef(new Map<string, number>())
  const reopenTimers = useRef(new Map<string, number>())
  const exitTimers = useRef(new Map<string, number>())

  const exitOnCompleteRef = useRef(exitOnComplete)
  exitOnCompleteRef.current = exitOnComplete
  const exitOnReopenRef = useRef(exitOnReopen)
  exitOnReopenRef.current = exitOnReopen
  const onTaskCompletedRef = useRef(onTaskCompleted)
  onTaskCompletedRef.current = onTaskCompleted
  const onSettledRef = useRef(onSettled)
  onSettledRef.current = onSettled
  const onNeedsSyncRef = useRef(onNeedsSync)
  onNeedsSyncRef.current = onNeedsSync

  const isTransitionBusy = useCallback(() => (
    inFlightCount.current > 0 ||
    completionTimers.current.size > 0 ||
    closingTimers.current.size > 0 ||
    reopenTimers.current.size > 0 ||
    exitTimers.current.size > 0
  ), [])

  const notifySettledIfIdle = useCallback(() => {
    if (!isTransitionBusy()) {
      onSettledRef.current?.()
    }
  }, [isTransitionBusy])

  const trackMutation = useCallback(<T,>(promise: Promise<T>): Promise<T> => {
    inFlightCount.current += 1
    return promise.finally(() => {
      inFlightCount.current = Math.max(0, inFlightCount.current - 1)
      notifySettledIfIdle()
    })
  }, [notifySettledIfIdle])

  useEffect(() => () => {
    for (const timer of completionTimers.current.values()) window.clearTimeout(timer)
    completionTimers.current.clear()
    for (const timer of closingTimers.current.values()) window.clearTimeout(timer)
    closingTimers.current.clear()
    for (const timer of reopenTimers.current.values()) window.clearTimeout(timer)
    reopenTimers.current.clear()
    for (const timer of exitTimers.current.values()) window.clearTimeout(timer)
    exitTimers.current.clear()
  }, [])

  const clearCompleting = (id: string) => {
    const timer = completionTimers.current.get(id)
    if (timer !== undefined) {
      window.clearTimeout(timer)
      completionTimers.current.delete(id)
    }
    cancelCloseMap.current.delete(id)
    setCompletingTasks(prev => {
      if (!(id in prev)) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  const clearClosing = (ids: string[]) => {
    for (const id of ids) {
      const timer = closingTimers.current.get(id)
      if (timer !== undefined) {
        window.clearTimeout(timer)
        closingTimers.current.delete(id)
      }
      cancelCloseMap.current.delete(id)
    }
    setClosingTasks(prev => {
      let changed = false
      const next = { ...prev }
      for (const id of ids) {
        if (id in next) {
          delete next[id]
          changed = true
        }
      }
      return changed ? next : prev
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

  const clearExiting = (ids: string[]) => {
    for (const id of ids) {
      const timer = exitTimers.current.get(id)
      if (timer !== undefined) {
        window.clearTimeout(timer)
        exitTimers.current.delete(id)
      }
    }
    setExitingTasks(prev => {
      let changed = false
      const next = { ...prev }
      for (const id of ids) {
        if (id in next) {
          delete next[id]
          changed = true
        }
      }
      return changed ? next : prev
    })
  }

  /** Smoothly collapses one or more task rows out of the current list/board, then commits the local mutation. */
  const beginExit = useCallback((
    targets: TaskRecord[],
    reason: 'remove' | 'postpone',
    onFinalize: () => void,
    durationMs = reason === 'postpone' ? POSTPONE_EXIT_MS : REMOVE_EXIT_MS
  ): (() => void) => {
    if (!targets.length) {
      onFinalize()
      return () => {}
    }
    const delayMs = prefersReducedMotion() ? 0 : durationMs
    if (delayMs <= 0) {
      onFinalize()
      return () => {}
    }
    const ids = targets.map(t => t.id)
    let settled = false
    setExitingTasks(prev => {
      const next = { ...prev }
      for (const t of targets) next[t.id] = { task: t, reason }
      return next
    })
    const timer = window.setTimeout(() => {
      if (settled) return
      settled = true
      for (const id of ids) exitTimers.current.delete(id)
      setExitingTasks(prev => {
        let changed = false
        const next = { ...prev }
        for (const id of ids) {
          if (id in next) {
            delete next[id]
            changed = true
          }
        }
        return changed ? next : prev
      })
      onFinalize()
      notifySettledIfIdle()
    }, delayMs)
    for (const id of ids) exitTimers.current.set(id, timer)

    return () => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      clearExiting(ids)
      notifySettledIfIdle()
    }
  }, [notifySettledIfIdle])

  const performAction = async (operation: () => Promise<unknown>) => {
    if (actionLock.current) return
    actionLock.current = true
    setActionPending(true)
    onError('')
    onNotice('')
    const seqBefore = changeSeq?.current ?? 0
    try {
      await trackMutation(operation())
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
    if (pendingIds.current.has(id) || completionTimers.current.has(id) || closingTimers.current.has(id) || exitTimers.current.has(id)) return
    const reopeningTarget = reopeningTasks[id]
    if (reopeningTarget) clearReopening(id)
    const inflightReopen = inFlightReopen.current.get(id)
    const target = tasks?.find(t => t.id === id) ?? (reopeningTarget ? { ...reopeningTarget, status: 'open' as const, completedAt: null } : undefined)
    if (!target || !setTasks || !setDoneTasks) {
      void performAction(() => window.electronAPI.tasks.complete(id))
      return
    }
    const prevStatus: TaskActiveStatus = isTaskActiveStatus(target.status) ? target.status : 'open'
    pendingIds.current.add(id)
    onError('')
    playTaskCompleteSound()
    const label = truncateTitle(target.title)
    onNotice({
      text: `已完成「${label}」`,
      undoTaskId: id,
      undoAction: () => reopen(id, prevStatus),
      tone: 'done'
    })

    const now = Date.now()
    const optimisticDone: TaskRecord = { ...target, status: 'done', completedAt: now, updatedAt: now }
    const delayMs = prefersReducedMotion() ? 0 : (exitOnCompleteRef.current ? COMPLETE_EXIT_MS : COMPLETE_STAY_MS)
    onTaskCompletedRef.current?.(target, delayMs)

    let serverCompleted: TaskRecord | null = null
    let serverNext: TaskRecord | null = null
    let finalized = false
    let cancelled = false

    const finalizeLocalMove = () => {
      if (cancelled || finalized) return
      finalized = true
      const finalDone = serverCompleted ?? optimisticDone
      setTasks(prev => {
        const filtered = prev.filter(t => t.id !== id)
        return serverNext ? [serverNext, ...filtered.filter(t => t.id !== serverNext!.id)] : filtered
      })
      setDoneTasks(prev => [finalDone, ...prev.filter(t => t.id !== id)])
      setTotalDone?.(c => c + 1)
    }

    cancelCloseMap.current.set(id, () => {
      cancelled = true
      clearCompleting(id)
    })

    if (delayMs > 0) {
      setCompletingTasks(prev => ({ ...prev, [id]: target }))
      const timer = window.setTimeout(() => {
        completionTimers.current.delete(id)
        cancelCloseMap.current.delete(id)
        setCompletingTasks(prev => {
          if (!(id in prev)) return prev
          const next = { ...prev }
          delete next[id]
          return next
        })
        finalizeLocalMove()
        notifySettledIfIdle()
      }, delayMs)
      completionTimers.current.set(id, timer)
    } else {
      finalizeLocalMove()
    }

    const runComplete = () => window.electronAPI.tasks.complete(id)
    const request = trackMutation(
      (inflightReopen ? inflightReopen.then(runComplete, runComplete) : runComplete())
        .then(result => {
          if (cancelled) return
          // Server may return { completed, next } for completion-based recurring tasks
          const payload = result as unknown as { completed?: TaskRecord; next?: TaskRecord } | TaskRecord
          const completedRec = payload && typeof payload === 'object' && 'completed' in payload && payload.completed
            ? payload.completed
            : (payload && typeof payload === 'object' && 'id' in payload ? payload as TaskRecord : null)
          const spawned = payload && typeof payload === 'object' && 'next' in payload && payload.next ? payload.next : null

          if (completedRec) serverCompleted = completedRec
          if (spawned) {
            serverNext = spawned
            onNotice({
              text: `已完成「${label}」，已生成下一期`,
              undoTaskId: id,
              undoAction: () => reopen(id, prevStatus),
              tone: 'done'
            })
          }
          if (finalized) {
            if (completedRec) {
              setDoneTasks(prev => prev.map(t => (t.id === completedRec.id ? completedRec : t)))
            }
            if (spawned) {
              setTasks(prev => [spawned, ...prev.filter(t => t.id !== spawned.id)])
            }
          }
        })
        .catch(reason => {
          if (cancelled) return
          clearCompleting(id)
          if (finalized) {
            setTasks(prev => [target, ...prev.filter(t => t.id !== id)])
            setDoneTasks(prev => prev.filter(t => t.id !== id))
            setTotalDone?.(c => Math.max(0, c - 1))
          }
          onNotice('')
          onError(reason instanceof Error ? reason.message : String(reason))
        })
        .finally(() => {
          inFlightClose.current.delete(id)
          pendingIds.current.delete(id)
        })
    )
    inFlightClose.current.set(id, request)
  }

  const reopen = (id: string, targetStatus: TaskActiveStatus = 'open') => {
    const animatingComplete = completingTasks[id]
    const animatingClose = closingTasks[id]?.task
    const animatingTarget = animatingComplete ?? animatingClose
    const cancelPendingClose = cancelCloseMap.current.get(id)
    if (cancelPendingClose) cancelPendingClose()
    if (reopenTimers.current.has(id)) return
    const inflight = inFlightClose.current.get(id)
    if (pendingIds.current.has(id) && !animatingTarget && !inflight) return
    const existingOpen = tasks?.find(t => t.id === id)
    const doneTarget = doneTasks?.find(t => t.id === id)
    const target = doneTarget ?? (animatingTarget ? { ...animatingTarget, status: (closingTasks[id]?.targetStatus ?? 'done') as TaskStatus } : undefined)
    if (!target || !setTasks || !setDoneTasks) {
      void performAction(() => targetStatus === 'open'
        ? window.electronAPI.tasks.reopen(id)
        : window.electronAPI.tasks.setStatus(id, targetStatus, { scope: 'single' }))
      return
    }
    pendingIds.current.add(id)
    onError('')
    playTaskReopenSound()
    const label = truncateTitle(target.title)
    onNotice(targetStatus === 'open' ? `已恢复「${label}」` : `已恢复「${label}」为${TASK_STATUS_LABELS[targetStatus]}`)

    const now = Date.now()
    const optimisticOpen: TaskRecord = { ...target, status: targetStatus, completedAt: null, updatedAt: now }
    // If Undo was triggered while the task was still mid-exit animation, snap back in place immediately.
    const snappedMidExit = Boolean(animatingTarget && existingOpen)
    const delayMs = (animatingTarget || prefersReducedMotion())
      ? 0
      : (exitOnReopenRef.current ? REOPEN_EXIT_MS : REOPEN_STAY_MS)

    let serverReopened: TaskRecord | null = null
    let finalized = false

    const finalizeLocalRestore = () => {
      if (finalized) return
      finalized = true
      const restored = serverReopened ?? optimisticOpen
      setDoneTasks(prev => prev.filter(t => t.id !== id))
      setTasks(prev => (
        prev.some(t => t.id === id)
          ? prev.map(t => (t.id === id ? restored : t))
          : [restored, ...prev]
      ))
      if (!snappedMidExit && doneTarget) {
        setTotalDone?.(c => Math.max(0, c - 1))
      }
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
        notifySettledIfIdle()
      }, delayMs)
      reopenTimers.current.set(id, timer)
    } else {
      finalizeLocalRestore()
    }

    const runReopen = () => targetStatus === 'open'
      ? window.electronAPI.tasks.reopen(id)
      : window.electronAPI.tasks.setStatus(id, targetStatus, { scope: 'single' })
    const request = trackMutation(
      (inflight ? inflight.then(runReopen, runReopen) : runReopen())
        .then(saved => {
          if (saved && typeof saved === 'object' && 'id' in saved) {
            serverReopened = saved
            if (finalized) {
              setTasks(prev => prev.map(t => (t.id === saved.id ? saved : t)))
            }
          }
        })
        .catch(reason => {
          clearReopening(id)
          if (finalized && doneTarget) {
            setDoneTasks(prev => [doneTarget, ...prev.filter(t => t.id !== id)])
            setTasks(prev => prev.filter(t => t.id !== id))
            setTotalDone?.(c => c + 1)
          }
          onNotice('')
          onError(reason instanceof Error ? reason.message : String(reason))
        })
        .finally(() => {
          inFlightReopen.current.delete(id)
          pendingIds.current.delete(id)
        })
    )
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
    if (isTaskActiveStatus(nextStatus) && !isTaskActive(target)) {
      reopen(id, nextStatus)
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

    if (pendingIds.current.has(id) || completionTimers.current.has(id) || closingTimers.current.has(id) || exitTimers.current.has(id)) return
    clearCompleting(id)
    clearReopening(id)
    if (!setTasks || !setDoneTasks) {
      await performAction(() => window.electronAPI.tasks.setStatus(id, nextStatus, { scope }))
      return
    }

    const now = Date.now()
    const label = truncateTitle(target.title)

    // 1) Active -> Active (open <-> in_progress <-> waiting): smooth in-place update
    if (isTaskActiveStatus(nextStatus)) {
      pendingIds.current.add(id)
      onError('')
      const prevTasks = tasks
      const updatedTask: TaskRecord = { ...target, status: nextStatus, completedAt: null, updatedAt: now }
      setTasks(prev => prev.map(t => (t.id === id ? updatedTask : t)))
      onNotice(`已将「${label}」设为${TASK_STATUS_LABELS[nextStatus]}`)
      try {
        const saved = await trackMutation(window.electronAPI.tasks.setStatus(id, nextStatus, { scope }))
        if (saved && typeof saved === 'object' && 'id' in saved) {
          setTasks(prev => prev.map(t => (t.id === saved.id ? saved : t)))
        }
      } catch (reason) {
        if (prevTasks) setTasks(prevTasks)
        onNotice('')
        onError(reason instanceof Error ? reason.message : String(reason))
      } finally {
        pendingIds.current.delete(id)
      }
      return
    }

    // 2) Closed -> Closed (e.g. done <-> abandoned <-> cancelled): in-place update without exit collapse
    if (!isTaskActive(target) && isTaskClosedStatus(nextStatus)) {
      pendingIds.current.add(id)
      onError('')
      const prevDone = doneTasks
      const updatedClosed: TaskRecord = { ...target, status: nextStatus, completedAt: target.completedAt ?? now, updatedAt: now }
      setDoneTasks(prev => prev.map(t => (t.id === id ? updatedClosed : t)))
      onNotice(`已将「${label}」改为${TASK_STATUS_LABELS[nextStatus]}`)
      try {
        const saved = await trackMutation(window.electronAPI.tasks.setStatus(id, nextStatus, { scope }))
        if (saved && typeof saved === 'object' && 'id' in saved) {
          setDoneTasks(prev => prev.map(t => (t.id === saved.id ? saved : t)))
        }
      } catch (reason) {
        if (prevDone) setDoneTasks(prevDone)
        onNotice('')
        onError(reason instanceof Error ? reason.message : String(reason))
      } finally {
        pendingIds.current.delete(id)
      }
      return
    }

    // 3) Active -> Closed (abandoned / cancelled): smooth closing transition matching complete()
    const targetCloseStatus = nextStatus as 'abandoned' | 'cancelled'
    const prevStatus: TaskActiveStatus = isTaskActiveStatus(target.status) ? target.status : 'open'
    const affected = scope === 'series' && target.recurrenceSeriesId
      ? (tasks ?? []).filter(t => t.recurrenceSeriesId === target.recurrenceSeriesId || t.id === id)
      : [target]
    const affectedIds = affected.map(t => t.id)
    const affectedSet = new Set(affectedIds)

    for (const aid of affectedIds) pendingIds.current.add(aid)
    onError('')
    playTaskCloseSound()
    onNotice(scope === 'series'
      ? { text: `已将「${label}」整个系列标记为${TASK_STATUS_LABELS[targetCloseStatus]}`, tone: targetCloseStatus }
      : {
          text: `已将「${label}」标记为${TASK_STATUS_LABELS[targetCloseStatus]}`,
          undoTaskId: id,
          undoAction: () => reopen(id, prevStatus),
          tone: targetCloseStatus
        })

    const delayMs = prefersReducedMotion() ? 0 : (exitOnCompleteRef.current ? CLOSE_EXIT_MS : CLOSE_STAY_MS)
    const optimisticClosedList = affected.map(t => ({
      ...t,
      status: targetCloseStatus,
      completedAt: t.completedAt ?? now,
      updatedAt: now
    }))

    let serverSaved: TaskRecord | null = null
    let finalized = false
    let cancelled = false

    const finalizeLocalClose = () => {
      if (cancelled || finalized) return
      finalized = true
      const closedList = optimisticClosedList.map(item => (serverSaved && item.id === serverSaved.id ? serverSaved : item))
      setTasks(prev => prev.filter(t => !affectedSet.has(t.id)))
      setDoneTasks(prev => [...closedList, ...prev.filter(t => !affectedSet.has(t.id))])
      setTotalDone?.(c => c + closedList.length)
    }

    if (scope !== 'series') {
      cancelCloseMap.current.set(id, () => {
        cancelled = true
        clearClosing(affectedIds)
      })
    }

    if (delayMs > 0) {
      setClosingTasks(prev => {
        const next = { ...prev }
        for (const item of affected) next[item.id] = { task: item, targetStatus: targetCloseStatus }
        return next
      })
      const timer = window.setTimeout(() => {
        for (const aid of affectedIds) {
          closingTimers.current.delete(aid)
          cancelCloseMap.current.delete(aid)
        }
        setClosingTasks(prev => {
          let changed = false
          const next = { ...prev }
          for (const aid of affectedIds) {
            if (aid in next) {
              delete next[aid]
              changed = true
            }
          }
          return changed ? next : prev
        })
        finalizeLocalClose()
        notifySettledIfIdle()
      }, delayMs)
      for (const aid of affectedIds) closingTimers.current.set(aid, timer)
    } else {
      finalizeLocalClose()
    }

    const request = trackMutation(
      window.electronAPI.tasks.setStatus(id, targetCloseStatus, { scope })
        .then(saved => {
          if (cancelled) return
          if (saved && typeof saved === 'object' && 'id' in saved) {
            serverSaved = saved
            if (finalized) {
              setDoneTasks(prev => prev.map(t => (t.id === saved.id ? saved : t)))
            }
          }
          if (scope === 'series' || target.recurrence !== 'none') {
            onNeedsSyncRef.current?.()
          }
        })
        .catch(reason => {
          if (cancelled) return
          clearClosing(affectedIds)
          if (finalized) {
            setTasks(prev => [...affected, ...prev.filter(t => !affectedSet.has(t.id))])
            setDoneTasks(prev => prev.filter(t => !affectedSet.has(t.id)))
            setTotalDone?.(c => Math.max(0, c - affected.length))
          }
          onNotice('')
          onError(reason instanceof Error ? reason.message : String(reason))
        })
        .finally(() => {
          for (const aid of affectedIds) {
            inFlightClose.current.delete(aid)
            pendingIds.current.delete(aid)
          }
        })
    )
    for (const aid of affectedIds) inFlightClose.current.set(aid, request)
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

    if (pendingIds.current.has(id) || exitTimers.current.has(id)) return
    clearCompleting(id)
    clearClosing([id])
    clearReopening(id)
    if (!target || !setTasks || !setDoneTasks) {
      void performAction(() => window.electronAPI.tasks.remove(id, { mode }))
      return
    }

    const affectedOpen = mode === 'series' && target.recurrenceSeriesId
      ? (tasks ?? []).filter(t => t.recurrenceSeriesId === target.recurrenceSeriesId || t.id === id)
      : (openTarget ? [openTarget] : [])
    const affectedDone = doneTarget ? [doneTarget] : []
    const affectedAll = [...affectedOpen, ...affectedDone.filter(d => !affectedOpen.some(o => o.id === d.id))]
    const affectedIds = affectedAll.map(t => t.id)
    const affectedSet = new Set(affectedIds)

    for (const aid of affectedIds) pendingIds.current.add(aid)
    onError('')
    onNotice('')

    let finalized = false
    const cancelExit = beginExit(affectedAll, 'remove', () => {
      finalized = true
      if (affectedOpen.length) setTasks(prev => prev.filter(t => !affectedSet.has(t.id)))
      if (affectedDone.length) {
        setDoneTasks(prev => prev.filter(t => !affectedSet.has(t.id)))
        setTotalDone?.(c => Math.max(0, c - affectedDone.length))
      }
    }, REMOVE_EXIT_MS)

    void trackMutation(window.electronAPI.tasks.remove(id, { mode }))
      .then(() => {
        if (mode === 'single' || mode === 'series') {
          onNeedsSyncRef.current?.()
        }
      })
      .catch(reason => {
        cancelExit()
        if (finalized) {
          if (affectedOpen.length) setTasks(prev => [...affectedOpen, ...prev.filter(t => !affectedSet.has(t.id))])
          if (affectedDone.length) {
            setDoneTasks(prev => [...affectedDone, ...prev.filter(t => !affectedSet.has(t.id))])
            setTotalDone?.(c => c + affectedDone.length)
          }
        }
        onError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => {
        for (const aid of affectedIds) pendingIds.current.delete(aid)
      })
  }

  return {
    actionLock,
    actionPending,
    setActionPending,
    performAction,
    complete,
    reopen,
    setStatus,
    remove,
    beginExit,
    trackMutation,
    isTransitionBusy,
    completingTasks,
    closingTasks,
    reopeningTasks,
    exitingTasks
  }
}
