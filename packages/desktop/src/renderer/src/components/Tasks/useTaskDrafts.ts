import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { isTaskActive, isTaskActiveStatus, TASK_STATUS_LABELS, type TaskRecord, type TaskSelectField, type TaskStatusScope } from '@chopchop/shared'
import type { useConfirm } from '../common/ConfirmProvider'
import type { TaskDraft as Draft } from './TaskEditorDialog'
import type useTaskViewPreferences from './useTaskViewPreferences'
import { assignTaskToGroup } from './taskViewPreferences'
import { saveTaskDraft } from './taskDraftSubmission'
import type { TaskSelection as Selection } from './taskData'
interface Options {
  active: boolean
  preferences: ReturnType<typeof useTaskViewPreferences>
  menusRef: RefObject<HTMLDivElement | null>
  fields: TaskSelectField[]
  projectBusy: boolean
  selection: Selection
  effectiveStatus: 'open' | 'done' | 'all'
  matchesKeywordAndFilter(task: TaskRecord): boolean
  matchesSelection(task: TaskRecord, selection: Selection): boolean
  onTaskSaved(saved: TaskRecord, meta: { isCreate: boolean; statusScope: TaskStatusScope; statusChanged: boolean }): void
  reload(): void
  onError(message: string): void
  onNotice(message: string): void
  confirm?: ReturnType<typeof useConfirm>
}
export function useTaskDrafts({ active, preferences, menusRef, fields, projectBusy, selection, effectiveStatus,
  matchesKeywordAndFilter, matchesSelection, onTaskSaved, reload, onError, onNotice, confirm }: Options) {
  const customGroups = preferences.value.customGroups
  const [draft, updateDraft] = useState<Draft | null>(null)
  const draftRevision = useRef(0)
  const taskOpenerRef = useRef<HTMLElement | null>(null)
  const restoreTaskFocusRef = useRef(false)
  const setDraft: typeof updateDraft = value => {
    draftRevision.current++
    if (!draft && value !== null) {
      const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
      taskOpenerRef.current = opener
      // Capture keyboard focus before the editor autofocuses its title input.
      restoreTaskFocusRef.current = opener?.matches(':focus-visible') ?? false
    }
    updateDraft(value && typeof value !== 'function' && value.displayGroupId === undefined
      ? { ...value, displayGroupId: customGroups.find(group => group.taskIds.includes(value.id))?.id ?? '' } : value)
  }
  const [busy, setBusy] = useState(false)
  const taskDialogRef = useRef<HTMLDivElement>(null)
  const draftOpen = draft !== null
  const activeRef = useRef(active)
  activeRef.current = active
  useEffect(() => {
    if (!draftOpen || !active) return
    const previous = taskOpenerRef.current
    const restoreFocus = restoreTaskFocusRef.current
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || document.querySelector('dialog:modal')) return
      const controls = Array.from(taskDialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea, summary') ?? []).filter(element => element.getClientRects().length > 0)
      const first = controls[0], last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', trap)
    return () => {
      document.removeEventListener('keydown', trap)
      const target = previous?.isConnected ? previous : menusRef.current?.querySelector<HTMLElement>('.tasks-create')
      if (activeRef.current && restoreFocus && target?.getClientRects().length && !document.querySelector('dialog:modal')) target.focus()
    }
  }, [draftOpen, active])

  const submitDraft = (event: FormEvent) => {
    event.preventDefault()
    if (!draft || busy || projectBusy) return
    const revision = draftRevision.current
    const savingDraft = draft
    const run = async () => {
      let statusScope: TaskStatusScope = 'single'
      const changingToAbandonOrCancel =
        Boolean(savingDraft.id) &&
        savingDraft.recurrence !== 'none' &&
        (savingDraft.status === 'abandoned' || savingDraft.status === 'cancelled') &&
        savingDraft.originalStatus !== savingDraft.status &&
        (!savingDraft.originalStatus || isTaskActiveStatus(savingDraft.originalStatus))
      if (changingToAbandonOrCancel && confirm) {
        const actionLabel = savingDraft.status === 'abandoned' ? '放弃' : '取消'
        let onlyThis = true
        const ok = await confirm({
          title: `${actionLabel}重复任务`,
          message: `将任务标记为「${TASK_STATUS_LABELS[savingDraft.status!]}」？`,
          confirmLabel: `确认${actionLabel}`,
          checkbox: {
            label: `仅${actionLabel}这一次（后续重复照常继续）`,
            defaultChecked: true,
            onChange: checked => { onlyThis = checked }
          }
        })
        if (!ok) return
        statusScope = onlyThis ? 'single' : 'series'
      }
      setBusy(true); onError('')
      try {
        const isCreate = !savingDraft.id
        const statusChanged = Boolean(savingDraft.id && savingDraft.status && savingDraft.originalStatus && savingDraft.status !== savingDraft.originalStatus)
        const saved = await saveTaskDraft(savingDraft, fields, window.electronAPI.tasks, statusScope)
        if (savingDraft.displayGroupId !== undefined) preferences.update(selection, current => ({ ...current, customGroups: assignTaskToGroup(current.customGroups, saved.id, savingDraft.displayGroupId!) }))
        onTaskSaved(saved, { isCreate, statusScope, statusChanged })
        if (revision !== draftRevision.current) { reload(); return }
        setDraft(null)
        const hidden = !matchesKeywordAndFilter(saved) || (isTaskActive(saved)
          ? effectiveStatus === 'done' || selection === 'done' || !matchesSelection(saved, selection)
          : effectiveStatus === 'open' || (selection !== 'done' && !matchesSelection(saved, selection)))
        onNotice(hidden ? '该任务不符合当前视图或筛选条件，暂不在此显示。' : '')
      } catch (reason) {
        if (revision === draftRevision.current) onError(String(reason))
      } finally {
        setBusy(false)
      }
    }
    void run()
  }

  return { draft, setDraft, busy, setBusy, taskDialogRef, submitDraft }
}
