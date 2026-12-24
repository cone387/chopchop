import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  PRIORITY_LABELS,
  TASK_ACTIVE_STATUSES,
  TASK_STATUS_LABELS,
  isTaskClosed,
  type TaskDeleteMode,
  type TaskPriority,
  type TaskRecord,
  type TaskStatus,
  type TaskStatusScope
} from '@chopchop/shared'

interface TaskContextMenuProps {
  task: TaskRecord
  x: number
  y: number
  onClose(): void
  onEdit(task: TaskRecord): void
  onComplete(id: string): void
  onReopen(id: string): void
  onSetStatus?(id: string, status: TaskStatus, scope?: TaskStatusScope): void
  onPostpone(task: TaskRecord, target: 'tomorrow' | 'nextWeek'): void
  onPriority(task: TaskRecord, priority: TaskPriority): void
  onDuplicate(task: TaskRecord): void
  onRemove(id: string, mode?: TaskDeleteMode): void
}

export default function TaskContextMenu({
  task,
  x,
  y,
  onClose,
  onEdit,
  onComplete,
  onReopen,
  onSetStatus,
  onPostpone,
  onPriority,
  onDuplicate,
  onRemove
}: TaskContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })

  useLayoutEffect(() => {
    const el = menuRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const pad = 8
    const left = Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad))
    const top = Math.max(pad, Math.min(y, window.innerHeight - rect.height - pad))
    setPos({ left, top })
  }, [x, y])

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
    }
    const onDismiss = () => onClose()
    window.addEventListener('mousedown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('scroll', onDismiss, true)
    window.addEventListener('blur', onDismiss)
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('scroll', onDismiss, true)
      window.removeEventListener('blur', onDismiss)
    }
  }, [onClose])

  const isClosed = isTaskClosed(task)
  const isRecurringActive = task.recurrence !== 'none' && !isClosed

  return (
    <div
      ref={menuRef}
      className="tasks-context-menu"
      role="menu"
      aria-label={`任务操作：${task.title}`}
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={e => e.preventDefault()}
    >
      <div className="tasks-context-priority" role="group" aria-label="快捷优先级">
        {(['high', 'medium', 'low'] as TaskPriority[]).map(p => (
          <button
            key={p}
            type="button"
            className="tasks-inline-option tasks-priority-block"
            data-priority={p}
            aria-pressed={task.priority === p}
            onClick={() => { onPriority(task, p); onClose() }}
          >
            {PRIORITY_LABELS[p]}
          </button>
        ))}
      </div>
      {onSetStatus && (
        <>
          <div className="tasks-context-sep" role="separator" />
          <div className="tasks-context-status" role="group" aria-label="快捷推进状态">
            {TASK_ACTIVE_STATUSES.map(st => (
              <button
                key={st}
                type="button"
                className="tasks-inline-option tasks-status-block"
                data-status={st}
                aria-pressed={task.status === st}
                onClick={() => { onSetStatus(task.id, st); onClose() }}
              >
                {TASK_STATUS_LABELS[st]}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="tasks-context-sep" role="separator" />
      <button type="button" role="menuitem" onClick={() => { if (isClosed) onReopen(task.id); else onComplete(task.id); onClose() }}>
        {isClosed ? '恢复为待办' : '标记为已完成'}
      </button>
      {onSetStatus && (
        isRecurringActive ? (
          <>
            <button type="button" role="menuitem" onClick={() => { onSetStatus(task.id, 'abandoned', 'single'); onClose() }}>
              仅放弃这一次（不想做）
            </button>
            <button type="button" role="menuitem" onClick={() => { onSetStatus(task.id, 'abandoned', 'series'); onClose() }}>
              放弃整个重复系列
            </button>
            <button type="button" role="menuitem" onClick={() => { onSetStatus(task.id, 'cancelled', 'single'); onClose() }}>
              仅取消这一次（不需要）
            </button>
            <button type="button" role="menuitem" onClick={() => { onSetStatus(task.id, 'cancelled', 'series'); onClose() }}>
              取消整个重复系列
            </button>
          </>
        ) : (
          <>
            {task.status !== 'abandoned' && (
              <button type="button" role="menuitem" onClick={() => { onSetStatus(task.id, 'abandoned', 'single'); onClose() }}>
                放弃任务（不想做）
              </button>
            )}
            {task.status !== 'cancelled' && (
              <button type="button" role="menuitem" onClick={() => { onSetStatus(task.id, 'cancelled', 'single'); onClose() }}>
                取消任务（不需要）
              </button>
            )}
            {isClosed && task.status !== 'done' && (
              <button type="button" role="menuitem" onClick={() => { onSetStatus(task.id, 'done', 'single'); onClose() }}>
                改为已完成
              </button>
            )}
          </>
        )
      )}
      {!isClosed && (
        <>
          <div className="tasks-context-sep" role="separator" />
          <button type="button" role="menuitem" onClick={() => { onPostpone(task, 'tomorrow'); onClose() }}>
            推迟到明天
          </button>
          <button type="button" role="menuitem" onClick={() => { onPostpone(task, 'nextWeek'); onClose() }}>
            推迟到下周
          </button>
        </>
      )}
      <div className="tasks-context-sep" role="separator" />
      <button type="button" role="menuitem" onClick={() => { onEdit(task); onClose() }}>
        编辑任务
      </button>
      <button type="button" role="menuitem" onClick={() => { onDuplicate(task); onClose() }}>
        复制任务
      </button>
      <div className="tasks-context-sep" role="separator" />
      {isRecurringActive ? (
        <>
          <button type="button" role="menuitem" className="tasks-item-menu-danger" onClick={() => { onRemove(task.id, 'single'); onClose() }}>
            仅删除这一次
          </button>
          <button type="button" role="menuitem" className="tasks-item-menu-danger" onClick={() => { onRemove(task.id, 'series'); onClose() }}>
            删除整个重复系列
          </button>
        </>
      ) : (
        <button type="button" role="menuitem" className="tasks-item-menu-danger" onClick={() => { onRemove(task.id); onClose() }}>
          删除任务
        </button>
      )}
    </div>
  )
}
