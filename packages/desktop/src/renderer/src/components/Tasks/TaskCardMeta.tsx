import { useState, type ReactNode } from 'react'
import type { EditableTaskField } from './TaskFieldEditor'
import TaskCardChecklist from './TaskCardChecklist'
import { repeatDescription, TASK_STATUS_LABELS } from '@chopchop/shared'
import type { TaskProject, TaskRecord, TaskSelectField, TaskSource } from '@chopchop/shared'
import { formatTaskDue, isOverdue, PRIORITY_LABELS, resolveTaskKind } from '@chopchop/shared'

export default function TaskCardMeta({ task, projects, fields, expandableFields = false, leadingSchedule, onEditField, onOpenProject, onSource }: { task: TaskRecord; projects: TaskProject[]; fields: TaskSelectField[]; expandableFields?: boolean; leadingSchedule?: ReactNode; onEditField?: (task: TaskRecord, field: EditableTaskField) => void; onOpenProject: (id: string) => void; onSource?: (source: TaskSource) => void }) {
  const [expanded, setExpanded] = useState(false)
  const now = new Date()
  const project = projects.find(item => item.id === task.projectId)
  const values = fields.flatMap(field => {
    const option = field.options.find(item => item.id === task.customFields[field.id])
    return option ? [`${field.name}：${option.name}`] : []
  })
  const overdueItems = task.checklist?.filter(item => !item.done && item.dueAt != null && item.dueAt < now.getTime()) ?? []
  const kind = resolveTaskKind(task)
  return <span className="task-card-meta">
    <span className="task-card-properties">
      {leadingSchedule}
      {(task.status === 'in_progress' || task.status === 'waiting') && (
        <span className={`task-card-status-badge is-${task.status}`}>{TASK_STATUS_LABELS[task.status]}</span>
      )}
      {kind === 'habit' && <span className="task-card-kind-badge is-habit">习惯</span>}
      {kind === 'idea' && <span className="task-card-kind-badge is-idea">愿望</span>}
      {kind !== 'habit' && kind !== 'idea' && (
        <button type="button" className={`task-card-priority task-card-priority-${task.priority} tasks-card-field-button`} aria-label={`修改 ${task.title} 的优先级`} onClick={() => onEditField?.(task, 'priority')}>{PRIORITY_LABELS[task.priority]}优先级</button>
      )}
      {project && <button type="button" className="task-card-project" title={project.name} aria-label={`打开清单 ${project.name}`} onClick={() => onOpenProject(project.id)}>{project.name}</button>}
      {task.recurrence !== 'none' && <span className="task-card-detail task-card-detail-icon">
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12.5 5.5A5 5 0 0 0 3.7 4.2M3.5 10.5a5 5 0 0 0 8.8 1.3" /><path d="M12.5 2.5v3h-3M3.5 13.5v-3h3" /></svg>
        {repeatDescription(task.recurrence, task.repeatRule)}
      </span>}
      {task.remindAt !== null && <span className="task-card-detail task-card-detail-icon">
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4.5 6.5a3.5 3.5 0 0 1 7 0c0 3 1.5 4.2 1.5 4.2H3s1.5-1.2 1.5-4.2Z" /><path d="M6.8 13a1.3 1.3 0 0 0 2.4 0" /></svg>
        {task.remindFiredAt !== null ? '已提醒' : '有提醒'}
      </span>}
      {!!overdueItems.length && <span className="task-card-detail tasks-subitem-overdue" title={overdueItems.map(item => item.title).join('、')}>{overdueItems.length} 个子项过期</span>}
      {task.source && onSource && <button type="button" className="task-card-project" title={task.source.label} onClick={() => onSource(task.source!)}>回看来源</button>}
    </span>
    {values.length > 0 && <span className="tasks-board-card-chips task-card-fields" data-collapsed={expandableFields && !expanded || undefined}>
      {(expandableFields && expanded ? values : values.slice(0, 2)).map(value => <span key={value} className="tasks-chip" title={value}>{value}</span>)}
      {expandableFields && values.length > 2 && <button type="button" className="tasks-card-field-button task-card-fields-toggle" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? '收起' : `另有 ${values.length - 2} 项`}</button>}
      {!expandableFields && values.length > 2 && <span className="tasks-chip" title={values.slice(2).join('\n')}>+{values.length - 2}</span>}
    </span>}
    <TaskCardChecklist task={task} />
  </span>
}

export function TaskCardDue({ task, onEditField, overdueCount, showPlaceholder = true }: { task: TaskRecord; onEditField?: (task: TaskRecord, field: EditableTaskField) => void; overdueCount?: ReactNode; showPlaceholder?: boolean }) {
  if (task.dueAt === null) {
    if (!showPlaceholder || !onEditField) return null
    return <button type="button" className="tasks-card-field-button task-card-due tasks-due-placeholder" aria-label={`设置 ${task.title} 的截止时间`} onClick={() => onEditField(task, 'dueAt')}>设置截止时间</button>
  }
  const date = new Date(task.dueAt)
  const now = new Date()
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  const sameDay = (other: Date) => date.toDateString() === other.toDateString()
  const label = sameDay(now) ? '今天' : sameDay(tomorrow) ? '明天' : date.toLocaleDateString('zh-CN', { ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' as const } : {}), month: 'numeric', day: 'numeric' })
  const due = <button type="button" onClick={() => onEditField?.(task, 'dueAt')} aria-label={`修改 ${task.title} 的截止时间`} className={`tasks-card-field-button task-card-due${isOverdue(task, now.getTime()) ? ' tasks-overdue' : ''}`} title={`截止时间：${formatTaskDue(task.dueAt)}`}>
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="3.5" width="12" height="10.5" rx="2" /><path d="M5 1.8v3M11 1.8v3M2 7h12" /></svg>
    {isOverdue(task, now.getTime()) ? '已逾期 · ' : ''}{label} {date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}
  </button>
  return overdueCount ? <span className="tasks-due-with-count">{due}{overdueCount}</span> : due
}
