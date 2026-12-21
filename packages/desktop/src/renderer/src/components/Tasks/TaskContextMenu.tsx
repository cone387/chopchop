import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { PRIORITY_LABELS, type TaskDeleteMode, type TaskPriority, type TaskRecord } from '@chopchop/shared'

interface TaskContextMenuProps {
  task: TaskRecord
  x: number
  y: number
  onClose(): void
  onEdit(task: TaskRecord): void
  onComplete(id: string): void
  onReopen(id: string): void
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

  const isDone = task.status === 'done'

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
      <div className="tasks-context-sep" role="separator" />
      <button type="button" role="menuitem" onClick={() => { if (isDone) onReopen(task.id); else onComplete(task.id); onClose() }}>
        {isDone ? '恢复为未完成' : '标记为已完成'}
      </button>
      {!isDone && (
        <>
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
      {task.recurrence !== 'none' && !isDone ? (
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
