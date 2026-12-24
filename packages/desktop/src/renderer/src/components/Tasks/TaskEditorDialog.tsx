import TaskScheduleSettings from './TaskScheduleSettings'
import TaskCollectionDialog from './TaskCollectionDialog'
import { draftDueAt, draftReminderTimes } from './taskDraftScheduling'
import {
  repeatRuleFor,
  resolveDefaultTaskKind,
  resolveTaskKind,
  TASK_ACTIVE_STATUSES,
  TASK_KIND_LABELS,
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  type TaskKind,
  type TaskStatus
} from '@chopchop/shared'
import TaskDateTimePicker from '../common/DateTimePicker'
import ThemedSelect from '../common/ThemedSelect'
import { useEffect, useId, useRef, useState, type FormEvent, type MouseEvent, type RefObject } from 'react'
import { useConfirm } from '../common/ConfirmProvider'
import { useModalFocusTrap } from '../common/useModalFocusTrap'
import type { RemindChoiceId, TaskChecklistItem, TaskGroup, TaskPriority, TaskProject, TaskRecord, TaskRecurrence, TaskSelectField } from '@chopchop/shared'
import { PRIORITY_LABELS, RECURRENCE_LABELS, REMIND_CHOICES, remindAtFromChoice } from '@chopchop/shared'
import TaskDatePicker from './TaskDatePicker'
import TaskSelect from './TaskSelect'
import TaskIcon from './TaskIcon'
import type { TaskDisplayGroup } from './taskViewPreferences'

const RECENT_PROJECTS_KEY = 'chopchop:recent-projects'
const MAX_QUICK_PROJECTS = 4
const REMIND_QUICK_PRESETS = [
  { id: 'due', label: '截止时', offset: 0 },
  { id: 'm30', label: '提前 30 分', offset: 1800000 },
  { id: 'h1', label: '提前 1 小时', offset: 3600000 }
] as const
const REMIND_OFFSET_LABELS: Record<number, string> = {
  300000: '提前 5 分',
  600000: '提前 10 分',
  900000: '提前 15 分',
  86400000: '提前 1 天'
}
const REPEAT_QUICK_CHOICES: { id: TaskRecurrence; label: string }[] = [
  { id: 'none', label: '不重复' },
  { id: 'daily', label: '每天' },
  { id: 'weekdays', label: '工作日' },
  { id: 'weekly', label: '每周' },
  { id: 'custom', label: '更多 / 自定义' }
]
const REPEAT_QUICK_IDS = new Set<TaskRecurrence>(['none', 'daily', 'weekdays', 'weekly'])

function readRecentProjectIds(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_PROJECTS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch { return [] }
}

function recordRecentProjectId(id: string): string[] {
  const next = [id, ...readRecentProjectIds().filter(item => item !== id)].slice(0, 8)
  try { window.localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(next)) } catch { /* ignore storage errors */ }
  return next
}

export interface TaskDraft {
  checklist?: TaskRecord['checklist']
  source?: TaskRecord['source']
  id: string
  kind?: TaskKind
  expectedUpdatedAt?: number
  title: string
  note: string
  projectId: string
  priority: TaskPriority
  status?: TaskStatus
  originalStatus?: TaskStatus
  startDate: string
  startTime: string
  dueDate: string
  dueTime: string
  remind: RemindChoiceId
  recurrence: TaskRecord['recurrence']
  repeatRule?: TaskRecord['repeatRule']
  reminderOffsets?: number[]
  reminderTimes?: number[]
  originalDueAt?: number | null
  originalStartAt?: number | null
  recurrenceIndex?: number
  recurrenceAnchorAt?: number | null
  preserveAnchor?: boolean
  customFields: Record<string, string>
  displayGroupId?: string
}

export default function TaskEditorDialog({ active = true, draft, projects, groups, displayGroups, fields, busy, error, dialogRef, onChange, onCreateProject, onClose, onSubmit }: {
  active?: boolean
  draft: TaskDraft
  projects: TaskProject[]
  groups: TaskGroup[]
  displayGroups: TaskDisplayGroup[]
  fields: TaskSelectField[]
  busy: boolean
  error: string
  dialogRef: RefObject<HTMLDivElement | null>
  onChange: (draft: TaskDraft) => void
  onCreateProject: (name: string, groupId: string) => Promise<TaskProject | null>
  onClose: () => void
  onSubmit: (event: FormEvent) => void
}) {
  const defaultGroupId = groups.find(group => group.isDefault)?.id ?? ''
  const [groupId, setGroupId] = useState(() => projects.find(project => project.id === draft.projectId)?.groupId ?? defaultGroupId)
  const [scheduleDialog, setScheduleDialog] = useState<'reminder' | 'repeat' | null>(null)
  const scheduleDialogRef = useRef<HTMLDialogElement>(null)
  const scheduleBackdropDown = useRef(false)
  const [projectName, setProjectName] = useState('')
  const [projectDialogGroup, setProjectDialogGroup] = useState<string | null>(null)
  const [projectError, setProjectError] = useState('')
  const [newItem, setNewItem] = useState('')
  const [itemsExpanded, setItemsExpanded] = useState(true)
  const newItemInputRef = useRef<HTMLInputElement>(null)
  const [draggedItem, setDraggedItem] = useState<string | null>(null)
  const [dropItem, setDropItem] = useState<{ id: string; after: boolean } | null>(null)
  const isOutsideDialog = (event: MouseEvent<HTMLDialogElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom
  }
  useEffect(() => { if (active && scheduleDialog) scheduleDialogRef.current?.showModal() }, [active, scheduleDialog])
  useModalFocusTrap(dialogRef, active && projectDialogGroup === null && scheduleDialog === null)
  const original = useRef(JSON.stringify(draft))
  const confirm = useConfirm()
  const closing = useRef(false)
  const requestClose = async () => {
    if (busy || closing.current) return
    closing.current = true
    try {
      const dirty = JSON.stringify(draft) !== original.current || !!newItem.trim()
      if (!dirty || await confirm({ title: '放弃未保存的修改？', message: '关闭后，本次修改和尚未添加的子项内容将丢失。取消可返回编辑并保存。', confirmLabel: '放弃修改' })) onClose()
    } finally { closing.current = false }
  }
  useEffect(() => {
    if (!active) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !dialogRef.current?.getClientRects().length || document.querySelector('dialog:modal')) return
      event.preventDefault()
      event.stopPropagation()
      void requestClose()
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  })
  const toDateTimeLocal = (at: number | null | undefined): string => {
    if (at == null) return ''
    const date = new Date(at)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  }
  const itemDueAt = (value: string): number | null => value ? new Date(value).getTime() : null
  const itemHasFiredReminder = (item: TaskChecklistItem): boolean =>
    Boolean(item.reminders?.length && item.reminders.every(reminder => reminder.firedAt !== null))
  const itemRemindChoice = (item: TaskChecklistItem): RemindChoiceId | '__fired__' => {
    if (item.dueAt == null || !item.reminders?.length) return 'none'
    if (itemHasFiredReminder(item)) return '__fired__'
    if (item.reminders.length !== 1) return 'none'
    for (const choice of REMIND_CHOICES) if (remindAtFromChoice(choice.id, item.dueAt) === item.reminders[0].at) return choice.id
    return 'none'
  }
  const updateItemDue = (item: TaskChecklistItem, value: string) => {
    const nextDue = itemDueAt(value)
    if (nextDue === null) { patchItem(item.id, { dueAt: null, reminders: [] }); return }
    const shifted = item.dueAt != null && item.reminders?.length
      ? item.reminders.map(reminder => ({ at: reminder.at + (nextDue - item.dueAt!), firedAt: nextDue === item.dueAt ? reminder.firedAt : null }))
      : []
    patchItem(item.id, { dueAt: nextDue, reminders: shifted })
  }
  const patchItem = (id: string, patch: Partial<TaskChecklistItem>) => onChange({ ...draft, checklist: draft.checklist!.map(value => value.id === id ? { ...value, ...patch } : value) })
  const moveItem = (id: string, target: string, after: boolean) => {
    if (busy || id === target) return
    const items = draft.checklist ?? []
    const item = items.find(value => value.id === id)
    if (!item || !items.some(value => value.id === target)) return
    const next = items.filter(value => value.id !== id)
    next.splice(next.findIndex(value => value.id === target) + Number(after), 0, item)
    onChange({ ...draft, checklist: next })
  }
  const addInlineItem = () => {
    const title = newItem.trim()
    if (!title || busy || (draft.checklist?.length ?? 0) >= 100) return
    onChange({ ...draft, checklist: [...draft.checklist ?? [], { id: crypto.randomUUID(), title, done: false, dueAt: null, reminders: [] }] })
    setNewItem('')
    requestAnimationFrame(() => newItemInputRef.current?.focus())
  }
  const projectPickerId = useId()
  const projectPickerRef = useRef<HTMLDetailsElement>(null)
  const [projectPickerOpen, setProjectPickerOpen] = useState(false)
  const [recentProjectIds, setRecentProjectIds] = useState<string[]>(() => readRecentProjectIds())
  const availableProjects = projects.filter(project => !project.archivedAt || project.id === draft.projectId)
  const selectedProject = projects.find(project => project.id === draft.projectId) ?? null
  const hasSelectedProject = Boolean(selectedProject)
  const selectedGroup = groups.find(group => group.id === (selectedProject?.groupId ?? groupId)) ?? groups.find(group => group.isDefault) ?? groups[0]
  const quickProjects = (() => {
    const picked: TaskProject[] = []
    const add = (project: TaskProject | undefined) => {
      if (project && !picked.some(item => item.id === project.id) && picked.length < MAX_QUICK_PROJECTS) picked.push(project)
    }
    add(selectedProject ?? undefined)
    for (const id of recentProjectIds) add(availableProjects.find(project => project.id === id))
    for (const project of availableProjects) if (project.isFavorite || project.isDefault) add(project)
    for (const project of availableProjects) add(project)
    return picked
  })()
  const kindTouchedRef = useRef(false)
  const buildDraftWithKind = (baseDraft: TaskDraft, nextKind: TaskKind): TaskDraft => {
    const todayStr = (() => {
      const d = new Date()
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    })()
    if (nextKind === 'idea') {
      return {
        ...baseDraft,
        kind: 'idea',
        startDate: '',
        dueDate: '',
        remind: 'none',
        reminderOffsets: [],
        reminderTimes: [],
        recurrence: 'none',
        repeatRule: null
      }
    }
    if (nextKind === 'todo') {
      return {
        ...baseDraft,
        kind: 'todo',
        recurrence: 'none',
        repeatRule: null
      }
    }
    if (nextKind === 'habit') {
      const nextDueDate = baseDraft.dueDate || todayStr
      const nextDueTime = baseDraft.dueDate ? baseDraft.dueTime : '23:59'
      const nextDueMs = new Date(`${nextDueDate}T${nextDueTime || '23:59'}`).getTime()
      const nextRec: TaskRecurrence = baseDraft.recurrence === 'none' ? 'daily' : baseDraft.recurrence
      const base = repeatRuleFor(nextRec, baseDraft.repeatRule) ?? { frequency: 'daily', interval: 1, basis: 'scheduled' as const }
      return {
        ...baseDraft,
        kind: 'habit',
        startDate: '',
        dueDate: nextDueDate,
        dueTime: nextDueTime,
        recurrence: nextRec,
        recurrenceIndex: 1,
        recurrenceAnchorAt: nextDueMs,
        repeatRule: { ...base, missPolicy: 'expire' }
      }
    }
    const nextDueDate = baseDraft.dueDate || todayStr
    const nextDueTime = baseDraft.dueDate ? baseDraft.dueTime : '09:00'
    const nextDueMs = new Date(`${nextDueDate}T${nextDueTime || '09:00'}`).getTime()
    const nextRec: TaskRecurrence = baseDraft.recurrence === 'none' ? 'weekly' : baseDraft.recurrence
    const cleanedRule =
      nextRec === 'custom' && baseDraft.repeatRule
        ? { ...baseDraft.repeatRule, missPolicy: undefined }
        : null
    return {
      ...baseDraft,
      kind: 'routine',
      dueDate: nextDueDate,
      dueTime: nextDueTime,
      recurrence: nextRec,
      recurrenceIndex: 1,
      recurrenceAnchorAt: nextDueMs,
      repeatRule: cleanedRule
    }
  }
  const selectProject = (project: TaskProject) => {
    setGroupId(project.groupId ?? defaultGroupId)
    setRecentProjectIds(recordRecentProjectId(project.id))
    const nextBase: TaskDraft = { ...draft, projectId: project.id }
    if (!draft.id && !kindTouchedRef.current) {
      const inheritedKind = resolveDefaultTaskKind(project.id, projects, groups)
      if (inheritedKind !== activeKind) {
        onChange(buildDraftWithKind(nextBase, inheritedKind))
        return
      }
    }
    onChange(nextBase)
  }
  const due = draftDueAt(draft)
  const reminderTimes = draftReminderTimes(draft)
  const activeRemindOffset = due !== null && reminderTimes.length === 1
    ? REMIND_QUICK_PRESETS.find(preset => due - preset.offset === reminderTimes[0])?.offset ?? null
    : null
  const hasCustomReminder = reminderTimes.length > 1 || (reminderTimes.length === 1 && activeRemindOffset === null)
  const customReminderLabel = (() => {
    if (!hasCustomReminder) return '自定义'
    if (reminderTimes.length === 1 && due !== null) {
      const label = REMIND_OFFSET_LABELS[due - reminderTimes[0]]
      if (label) return label
    }
    return `自定义 (${reminderTimes.length})`
  })()
  const applyQuickRemind = (offset: number | null) => {
    if (offset === null) {
      onChange({ ...draft, remind: 'none', reminderOffsets: [], reminderTimes: [] })
      return
    }
    if (due === null) return
    onChange({ ...draft, remind: 'none', reminderOffsets: [offset], reminderTimes: [] })
  }
  const activeKind: TaskKind = resolveTaskKind({
    kind: draft.kind,
    recurrence: draft.recurrence,
    repeatRule: draft.repeatRule
  })

  const switchKind = (nextKind: TaskKind) => {
    if (busy || nextKind === activeKind) return
    kindTouchedRef.current = true
    onChange(buildDraftWithKind(draft, nextKind))
  }

  const applyRecurrence = (recurrence: TaskRecurrence) => {
    if (recurrence !== 'none' && due === null) return
    const keepExpire = activeKind === 'habit' || draft.repeatRule?.missPolicy === 'expire'
    const nextRule =
      recurrence === 'none'
        ? null
        : recurrence === 'custom'
          ? (draft.repeatRule ?? repeatRuleFor(draft.recurrence === 'none' ? 'daily' : draft.recurrence))
          : keepExpire
            ? repeatRuleFor(recurrence, { frequency: 'daily', interval: 1, basis: 'scheduled', missPolicy: 'expire' })
            : null
    onChange({
      ...draft,
      recurrence,
      recurrenceIndex: 1,
      recurrenceAnchorAt: due,
      repeatRule: nextRule
    })
  }
  const openProjectDialog = (targetGroupId: string) => {
    setProjectName('')
    setProjectError('')
    setProjectDialogGroup(targetGroupId)
  }
  const createProject = async (event: FormEvent) => {
    event.preventDefault()
    if (!projectName.trim() || busy) return
    if (projectDialogGroup === null) return
    setProjectError('')
    try {
      const project = await onCreateProject(projectName.trim(), projectDialogGroup)
      if (project) {
        setGroupId(projectDialogGroup)
        setRecentProjectIds(recordRecentProjectId(project.id))
        onChange({ ...draft, projectId: project.id })
        setProjectDialogGroup(null)
      }
    } catch (reason) { setProjectError(String(reason)) }
  }
  if (projectDialogGroup !== null) return <TaskCollectionDialog title="新建清单" nameLabel="清单名称" name={projectName}
    onNameChange={setProjectName} groups={groups} groupId={projectDialogGroup} onGroupChange={setProjectDialogGroup}
    busy={busy} error={projectError} onSubmit={createProject} onClose={() => setProjectDialogGroup(null)} />
  return <><div className="tasks-dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) void requestClose() }}>
        <div ref={dialogRef} className="tasks-dialog tasks-composer" role="dialog" aria-modal="true" aria-labelledby="tasks-dialog-title" onMouseDown={event => event.stopPropagation()}>
          <header className="tasks-dialog-header">
            <h2 id="tasks-dialog-title"><TaskIcon name="task" />{draft.id ? '编辑任务' : '新建任务'}</h2>
            <button type="button" aria-label="关闭任务弹窗" disabled={busy} onClick={() => void requestClose()}>×</button>
          </header>
          <form className="tasks-form" onSubmit={onSubmit} aria-label={draft.id ? '编辑任务' : '新建任务'} onKeyDown={event => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !busy && draft.title.trim() && hasSelectedProject) {
              event.preventDefault()
              event.currentTarget.requestSubmit()
            }
          }}>
        {error && <p role="alert" className="tasks-error">{error}</p>}
        {draft.source && <p className="tasks-composer-hint">来源：{draft.source.label}。{draft.id ? '可通过任务卡片回看原始内容。' : '创建后可回看来源；取消不会创建任务。'}</p>}
        <div className="tasks-kind-bar">
          <div className="tasks-kind-tabs" role="tablist" aria-label="任务类型">
            {(['todo', 'habit', 'routine', 'idea'] as TaskKind[]).map(k => (
              <button
                key={k}
                type="button"
                role="tab"
                className="tasks-kind-tab"
                data-kind={k}
                aria-selected={activeKind === k}
                disabled={busy}
                onClick={() => switchKind(k)}
              >
                {TASK_KIND_LABELS[k]}
              </button>
            ))}
          </div>
          <p className="tasks-kind-hint">
            {activeKind === 'habit'
              ? '自动按周期生成，过了当天记为未完成并纳入习惯统计，不触发超时提醒。'
              : activeKind === 'routine'
                ? '周期性必办事项，过期将保留在「已超时」提醒补办。'
                : activeKind === 'idea'
                  ? '随手记录的愿望或想法，不排期、不计入「待规划」。'
                  : '普通单次待办，可按需排期或留在待规划中。'}
          </p>
        </div>
        <div className="tasks-composer-content">
          <label className="tasks-composer-title">
            <span className="sr-only">标题</span>
            <input value={draft.title} disabled={busy} onChange={e => onChange({ ...draft, title: e.target.value })}
              autoFocus aria-label="任务标题" placeholder={
                activeKind === 'habit'
                  ? '例如：每日必读、冥想、晚间总结…'
                  : activeKind === 'idea'
                    ? '记录一个想法或愿望…'
                    : draft.id ? '任务标题' : '准备做些什么？'
              } />
          </label>
          <label className="tasks-composer-description">
            <span className="sr-only">任务描述</span>
            <textarea value={draft.note} disabled={busy} onChange={e => onChange({ ...draft, note: e.target.value })} aria-label="任务备注" placeholder="补充背景、目标或需要注意的事情…" rows={3} />
          </label>
        </div>
        <div className="tasks-composer-meta" aria-label="任务属性">
          <div className="tasks-composer-prop-row">
            <span className="tasks-composer-prop-label">清单</span>
            <div className="tasks-composer-prop-controls" role="group" aria-label="所属清单">
              {quickProjects.map(project => (
                <button key={project.id} type="button" className="tasks-inline-option" data-tone="project" disabled={busy}
                  aria-pressed={project.id === draft.projectId}
                  onClick={() => selectProject(project)}>
                  {project.name}{project.archivedAt ? '（已归档）' : ''}
                </button>
              ))}
              <details ref={projectPickerRef} className="tasks-tool-menu tasks-select tasks-project-picker" onToggle={event => setProjectPickerOpen(event.currentTarget.open)}>
                <summary role="combobox" aria-label="选择更多清单" aria-controls={projectPickerId} aria-haspopup="listbox" aria-expanded={projectPickerOpen} aria-disabled={busy}
                  tabIndex={busy ? -1 : 0} onClick={event => { if (busy) event.preventDefault() }}>
                  <span>{availableProjects.length > quickProjects.length ? '更多' : '全部'}</span>
                  <TaskIcon name="chevron" />
                </summary>
                <div id={projectPickerId} className="tasks-item-menu-popover tasks-select-options tasks-project-picker-menu" role="listbox" aria-label="所属清单">
                  {groups.map(group => {
                    const items = projects.filter(project => (project.groupId ?? defaultGroupId) === group.id && (!project.archivedAt || project.id === draft.projectId))
                    return <div className="tasks-project-picker-group" key={group.id}>
                      {groups.length > 1 && <div className="tasks-project-group-label">{group.name}</div>}
                      {items.map(project => <button key={project.id} type="button" role="option" aria-selected={project.id === draft.projectId}
                        onClick={() => { selectProject(project); projectPickerRef.current?.querySelector<HTMLElement>('summary')?.focus() }}>
                        <span>{project.name}{project.archivedAt ? '（已归档）' : ''}</span>
                        {project.id === draft.projectId && <span aria-hidden="true">✓</span>}
                      </button>)}
                      {items.length === 0 && <button type="button" className="tasks-project-picker-create" onClick={() => openProjectDialog(group.id)}>
                        <span>+ 在「{group.name}」新建清单</span>
                      </button>}
                    </div>
                  })}
                  <div className="tasks-project-picker-footer">
                    <button type="button" className="tasks-project-picker-create" onClick={() => openProjectDialog(selectedGroup?.id ?? defaultGroupId)}>
                      <TaskIcon name="plus" /><span>新建清单</span>
                    </button>
                  </div>
                </div>
              </details>
            </div>
          </div>
          {availableProjects.length === 0 && <div className="tasks-composer-new-project">
            <span>还没有可用清单，创建一个后即可保存任务。</span>
            <button type="button" disabled={busy} onClick={() => openProjectDialog(selectedGroup?.id ?? defaultGroupId)}>新建清单</button>
          </div>}
          {activeKind !== 'idea' && activeKind !== 'habit' && (
            <div className="tasks-composer-prop-row">
              <span className="tasks-composer-prop-label">优先级</span>
              <div className="tasks-composer-prop-controls" role="group" aria-label="任务优先级">
                {(['high', 'medium', 'low'] as TaskPriority[]).map(priority => (
                  <button key={priority} type="button" className="tasks-inline-option tasks-priority-block" disabled={busy}
                    data-priority={priority} aria-pressed={draft.priority === priority}
                    onClick={() => onChange({ ...draft, priority })}>
                    {PRIORITY_LABELS[priority]}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="tasks-composer-prop-row">
            <span className="tasks-composer-prop-label">状态</span>
            <div className="tasks-composer-prop-controls" role="group" aria-label="任务状态">
              {(draft.id ? TASK_STATUSES : TASK_ACTIVE_STATUSES).map(st => (
                <button key={st} type="button" className="tasks-inline-option tasks-status-block" disabled={busy}
                  data-status={st} aria-pressed={(draft.status ?? 'open') === st}
                  onClick={() => onChange({ ...draft, status: st })}>
                  {TASK_STATUS_LABELS[st]}
                </button>
              ))}
            </div>
          </div>
          {activeKind !== 'idea' && (
            <>
              <div className="tasks-composer-prop-row">
                <span className="tasks-composer-prop-label">{activeKind === 'habit' ? '打卡时间' : '时间'}</span>
                <div className="tasks-composer-prop-controls">
                  <TaskDatePicker draft={draft} busy={busy} onChange={onChange} />
                </div>
              </div>
              <div className="tasks-composer-prop-row">
                <span className="tasks-composer-prop-label">提醒</span>
                <div className="tasks-composer-prop-controls" role="group" aria-label="任务提醒">
                  <button type="button" className="tasks-inline-option" data-tone="neutral" disabled={busy}
                    aria-pressed={reminderTimes.length === 0}
                    onClick={() => applyQuickRemind(null)}>不提醒</button>
                  {REMIND_QUICK_PRESETS.map(preset => (
                    <button key={preset.id} type="button" className="tasks-inline-option" data-tone="reminder"
                      disabled={busy || due === null} title={due === null ? '请先设置截止时间' : undefined}
                      aria-pressed={activeRemindOffset === preset.offset}
                      onClick={() => applyQuickRemind(preset.offset)}>{preset.label}</button>
                  ))}
                  <button type="button" className="tasks-inline-option" data-tone="reminder" disabled={busy}
                    aria-haspopup="dialog" aria-pressed={hasCustomReminder}
                    onClick={() => setScheduleDialog('reminder')}>
                    {customReminderLabel}
                  </button>
                </div>
              </div>
            </>
          )}
          {(activeKind === 'habit' || activeKind === 'routine') && (
            <div className="tasks-composer-prop-row">
              <span className="tasks-composer-prop-label">{activeKind === 'habit' ? '频率' : '重复'}</span>
              <div className="tasks-composer-prop-controls" role="group" aria-label="任务重复">
                {REPEAT_QUICK_CHOICES.filter(c => c.id !== 'none').map(choice => {
                  const isCustomBtn = choice.id === 'custom'
                  const isSpecialActive = isCustomBtn && !REPEAT_QUICK_IDS.has(draft.recurrence)
                  const label = isSpecialActive && draft.recurrence !== 'custom'
                    ? RECURRENCE_LABELS[draft.recurrence]
                    : choice.label
                  return (
                    <button key={choice.id} type="button" className="tasks-inline-option"
                      data-tone="repeat"
                      disabled={busy || due === null}
                      title={due === null ? '请先设置截止时间' : undefined}
                      aria-haspopup={isCustomBtn ? 'dialog' : undefined}
                      aria-pressed={isCustomBtn ? isSpecialActive : draft.recurrence === choice.id}
                      onClick={() => {
                        if (isCustomBtn) {
                          if (due === null) return
                          if (REPEAT_QUICK_IDS.has(draft.recurrence)) applyRecurrence('custom')
                          setScheduleDialog('repeat')
                        } else {
                          applyRecurrence(choice.id)
                        }
                      }}>{label}</button>
                  )
                })}
              </div>
            </div>
          )}
          {draft.id && draft.recurrence !== 'none' && due !== null && due !== draft.originalDueAt && (
            <div className="tasks-composer-prop-row">
              <span className="tasks-composer-prop-label" />
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(draft.preserveAnchor)}
                  disabled={busy}
                  onChange={e => onChange({ ...draft, preserveAnchor: e.target.checked || undefined })}
                />
                仅修改本次时间（不影响后续重复计划）
              </label>
            </div>
          )}
          {displayGroups.length > 0 && <div className="tasks-composer-prop-row">
            <span className="tasks-composer-prop-label">分组</span>
            <div className="tasks-composer-prop-controls" role="group" aria-label="任务展示分组">
              {displayGroups.length <= 3 ? <>
                <button type="button" className="tasks-inline-option" data-tone="neutral" disabled={busy} aria-pressed={!draft.displayGroupId}
                  onClick={() => onChange({ ...draft, displayGroupId: '' })}>未分组</button>
                {displayGroups.map(group => (
                  <button key={group.id} type="button" className="tasks-inline-option" data-tone="project" disabled={busy}
                    aria-pressed={draft.displayGroupId === group.id}
                    onClick={() => onChange({ ...draft, displayGroupId: group.id })}>{group.name}</button>
                ))}
              </> : <TaskSelect label="任务展示分组" active={Boolean(draft.displayGroupId)} value={draft.displayGroupId ?? ''} disabled={busy}
                onChange={displayGroupId => onChange({ ...draft, displayGroupId })}
                options={[{ value: '', label: '未分组' }, ...displayGroups.map(group => ({ value: group.id, label: group.name }))]} />}
            </div>
          </div>}
          {fields.length > 0 && <div className="tasks-composer-prop-row">
            <span className="tasks-composer-prop-label">字段</span>
            <div className="tasks-composer-prop-controls" role="group" aria-label="自定义字段">
              {fields.map(field => <TaskSelect key={field.id} label={`任务 ${field.name}`} prefix={field.name} active={Boolean(draft.customFields[field.id])}
                value={draft.customFields[field.id] ?? ''} disabled={busy}
                onChange={value => onChange({ ...draft, customFields: { ...draft.customFields, [field.id]: value } })}
                options={[{ value: '', label: '未设置' }, ...field.options.map(option => ({ value: option.id, label: option.name }))]} />)}
            </div>
          </div>}
        </div>
        <section className="tasks-checklist-editor" aria-label="子项" aria-disabled={busy}>
          <div className="tasks-checklist-heading"><button type="button" className="tasks-checklist-collapse" aria-expanded={itemsExpanded} aria-controls="tasks-editor-checklist" onClick={() => setItemsExpanded(value => !value)}><span className="tasks-disclosure-icon" data-expanded={itemsExpanded}><TaskIcon name="disclosure" /></span>子项 {draft.checklist?.filter(item => item.done).length ?? 0}/{draft.checklist?.length ?? 0}</button><button type="button" aria-label="新增子项" title="新增子项" disabled={busy || (draft.checklist?.length ?? 0) >= 100} onClick={() => { setItemsExpanded(true); requestAnimationFrame(() => newItemInputRef.current?.focus()) }}><TaskIcon name="plus" /></button></div>
          <div id="tasks-editor-checklist" className="tasks-checklist-items" hidden={!itemsExpanded}>
          {(draft.checklist ?? []).map((item, index, items) => <div key={item.id} className="tasks-checklist-row" data-checklist-id={item.id} data-card-insert={dropItem?.id === item.id ? (dropItem.after ? 'after' : 'before') : undefined}
            onDragOver={event => { if (!draggedItem || busy) return; event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect(); setDropItem({ id: item.id, after: event.clientY > rect.top + rect.height / 2 }) }}
            onDrop={event => { event.preventDefault(); if (draggedItem) { const rect = event.currentTarget.getBoundingClientRect(); moveItem(draggedItem, item.id, event.clientY > rect.top + rect.height / 2) } setDraggedItem(null); setDropItem(null) }}>
            <button type="button" className="tasks-checklist-drag" disabled={busy} draggable={!busy} aria-label={`拖动排序子项 ${item.title}`} title="拖动排序，或按 Alt + 上下方向键移动"
              onDragStart={event => { event.dataTransfer.setData('application/x-chopchop-checklist', item.id); event.dataTransfer.effectAllowed = 'move'; setDraggedItem(item.id) }}
              onDragEnd={() => { setDraggedItem(null); setDropItem(null) }}
              onKeyDown={event => { if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return; event.preventDefault(); const after = event.key === 'ArrowDown'; const target = items[index + (after ? 1 : -1)]; if (target) moveItem(item.id, target.id, after) }}><TaskIcon name="grip" /></button>
            <input type="checkbox" disabled={busy} aria-label={`完成子项 ${item.title}`} checked={item.done} onChange={event => patchItem(item.id, { done: event.target.checked })} />
            <input className="tasks-checklist-title" disabled={busy} aria-label="子项名称" maxLength={200} value={item.title}
              onChange={event => patchItem(item.id, { title: event.target.value })}
              onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }} />
            <TaskDateTimePicker label={`子项截止时间 ${item.title}`} placeholder="设截止" value={toDateTimeLocal(item.dueAt)} disabled={busy}
              onChange={value => updateItemDue(item, value)} />
            {item.dueAt != null && <ThemedSelect
              className="tasks-checklist-remind"
              size="sm"
              ariaLabel={`子项提醒 ${item.title}`}
              disabled={busy}
              value={itemRemindChoice(item)}
              options={[
                ...(itemHasFiredReminder(item) ? [{ value: '__fired__', label: '已提醒' }] : []),
                ...REMIND_CHOICES.map(choice => ({ value: choice.id, label: choice.label }))
              ]}
              onChange={val => {
                if (val === '__fired__') return
                const at = remindAtFromChoice(val as RemindChoiceId, item.dueAt ?? null)
                patchItem(item.id, at === null ? { reminders: [] } : { reminders: [{ at, firedAt: null }] })
              }}
            />}
            <button type="button" className="tasks-checklist-delete" disabled={busy} aria-label={`删除子项 ${item.title}`} onClick={() => onChange({ ...draft, checklist: draft.checklist!.filter(value => value.id !== item.id) })}>×</button>
          </div>)}
          {(draft.checklist?.length ?? 0) < 100 && (
            <div className="tasks-checklist-add-row">
              <span className="tasks-checklist-add-icon" aria-hidden="true"><TaskIcon name="plus" /></span>
              <input
                ref={newItemInputRef}
                className="tasks-checklist-add-input"
                aria-label="添加新子项"
                placeholder="输入子项名称，按 Enter 添加…"
                maxLength={200}
                disabled={busy}
                value={newItem}
                onChange={event => setNewItem(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    event.stopPropagation()
                    addInlineItem()
                  }
                }}
              />
              {newItem.trim() && (
                <button type="button" className="tasks-checklist-add-btn" disabled={busy} onClick={addInlineItem}>添加</button>
              )}
            </div>
          )}
          </div>
        </section>
        <div className="tasks-form-actions"><span className="tasks-composer-hint">{draft.id ? "修改后保存即可更新任务" : "填写标题即可创建任务"}</span>
          <button type="button" disabled={busy} onClick={() => void requestClose()}>取消</button>
          <button type="submit" disabled={busy || !draft.title.trim() || !hasSelectedProject}>{busy ? '保存中…' : draft.id ? '保存' : '创建'}</button>
        </div>
          </form>
        </div>
      </div>
      {active && scheduleDialog && <dialog ref={scheduleDialogRef} className="tasks-dialog tasks-subitem-dialog tasks-custom-schedule-dialog" aria-labelledby="tasks-custom-schedule-title"
        onCancel={event => { event.preventDefault(); setScheduleDialog(null) }}
        onKeyDown={event => event.stopPropagation()}
        onMouseDown={event => { scheduleBackdropDown.current = event.target === event.currentTarget && isOutsideDialog(event) }}
        onClick={event => {
          if (scheduleBackdropDown.current && event.target === event.currentTarget && isOutsideDialog(event)) setScheduleDialog(null)
          scheduleBackdropDown.current = false
        }}>
        <header className="tasks-dialog-header">
          <h2 id="tasks-custom-schedule-title">{scheduleDialog === 'reminder' ? '自定义提醒' : '自定义重复'}</h2>
          <button type="button" aria-label="关闭自定义设置弹窗" onClick={() => setScheduleDialog(null)}>×</button>
        </header>
        <div className="tasks-form tasks-custom-schedule-body">
          <TaskScheduleSettings section={scheduleDialog} inlineCustom={scheduleDialog === 'repeat'} draft={draft} busy={busy} onChange={onChange} />
          <div className="tasks-form-actions">
            <button type="button" className="tasks-custom-schedule-done" onClick={() => setScheduleDialog(null)}>完成</button>
          </div>
        </div>
      </dialog>}</>
}
