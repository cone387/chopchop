import { useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import type { TaskRecord } from '@chopchop/shared'
import type { useConfirm } from '../common/ConfirmProvider'

interface Options {
  reload(silent?: boolean): void
  changeSeq?: MutableRefObject<number>
  tasks?: TaskRecord[]
  setTasks?: Dispatch<SetStateAction<TaskRecord[]>>
  doneTasks?: TaskRecord[]
  setDoneTasks?: Dispatch<SetStateAction<TaskRecord[]>>
  onError(message: string): void
  onNotice(message: string): void
  confirm: ReturnType<typeof useConfirm>
}

/** Single-task commands with optimistic local state updates for instant, flicker-free interactions. */
export function useTaskCommands({ reload, changeSeq, tasks, setTasks, doneTasks, setDoneTasks, onError, onNotice, confirm }: Options) {
  const actionLock = useRef(false)
  const [actionPending, setActionPending] = useState(false)
  const pendingIds = useRef(new Set<string>())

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
    if (pendingIds.current.has(id)) return
    const target = tasks?.find(t => t.id === id)
    if (!target || !setTasks || !setDoneTasks) {
      void performAction(() => window.electronAPI.tasks.complete(id))
      return
    }
    pendingIds.current.add(id)
    onError('')
    onNotice('')
    const now = Date.now()
    const optimisticDone: TaskRecord = { ...target, status: 'done', completedAt: now, updatedAt: now }
    setTasks(prev => prev.filter(t => t.id !== id))
    setDoneTasks(prev => [optimisticDone, ...prev.filter(t => t.id !== id)])

    void window.electronAPI.tasks.complete(id)
      .then(result => {
        // Server may return { completed, next } for completion-based recurring tasks
        const payload = result as unknown as { completed?: TaskRecord; next?: TaskRecord } | TaskRecord
        if (payload && typeof payload === 'object' && 'next' in payload && payload.next) {
          const spawned = payload.next
          setTasks(prev => [spawned, ...prev.filter(t => t.id !== spawned.id)])
        }
      })
      .catch(reason => {
        setTasks(prev => [target, ...prev.filter(t => t.id !== id)])
        setDoneTasks(prev => prev.filter(t => t.id !== id))
        onError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => {
        pendingIds.current.delete(id)
      })
  }

  const reopen = (id: string) => {
    if (pendingIds.current.has(id)) return
    const target = doneTasks?.find(t => t.id === id)
    if (!target || !setTasks || !setDoneTasks) {
      void performAction(() => window.electronAPI.tasks.reopen(id))
      return
    }
    pendingIds.current.add(id)
    onError('')
    onNotice('')
    const now = Date.now()
    const optimisticOpen: TaskRecord = { ...target, status: 'open', completedAt: null, updatedAt: now }
    setDoneTasks(prev => prev.filter(t => t.id !== id))
    setTasks(prev => [optimisticOpen, ...prev.filter(t => t.id !== id)])

    void window.electronAPI.tasks.reopen(id)
      .catch(reason => {
        setDoneTasks(prev => [target, ...prev.filter(t => t.id !== id)])
        setTasks(prev => prev.filter(t => t.id !== id))
        onError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => {
        pendingIds.current.delete(id)
      })
  }

  const remove = async (id: string) => {
    if (!await confirm({ title: '删除任务', message: '将这个任务移入回收站？之后可以恢复。' })) return
    if (pendingIds.current.has(id)) return
    const openTarget = tasks?.find(t => t.id === id)
    const doneTarget = doneTasks?.find(t => t.id === id)
    if ((!openTarget && !doneTarget) || !setTasks || !setDoneTasks) {
      void performAction(() => window.electronAPI.tasks.remove(id))
      return
    }
    pendingIds.current.add(id)
    onError('')
    onNotice('')
    if (openTarget) setTasks(prev => prev.filter(t => t.id !== id))
    if (doneTarget) setDoneTasks(prev => prev.filter(t => t.id !== id))

    void window.electronAPI.tasks.remove(id)
      .catch(reason => {
        if (openTarget) setTasks(prev => [openTarget, ...prev.filter(t => t.id !== id)])
        if (doneTarget) setDoneTasks(prev => [doneTarget, ...prev.filter(t => t.id !== id)])
        onError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => {
        pendingIds.current.delete(id)
      })
  }

  return { actionLock, actionPending, setActionPending, performAction, complete, reopen, remove }
}
