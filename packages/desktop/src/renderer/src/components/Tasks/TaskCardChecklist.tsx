import { createContext, useContext, useEffect, useId, useRef, useState } from 'react'
import { formatTaskDue, type TaskRecord } from '@chopchop/shared'

export const ChecklistDisplayContext = createContext({ scope: '', expanded: false })

export default function TaskCardChecklist({ task }: { task: TaskRecord }) {
  const defaults = useContext(ChecklistDisplayContext)
  const [override, setOverride] = useState<{ scope: string; defaultValue: boolean; expanded: boolean } | null>(null)
  const expanded = override?.scope === defaults.scope && override.defaultValue === defaults.expanded ? override.expanded : defaults.expanded
  const [optimisticDone, setOptimisticDone] = useState<Record<string, boolean>>({})
  const [error, setError] = useState('')
  const pendingIds = useRef(new Set<string>())
  const regionId = useId()
  const items = task.checklist ?? []

  // Reconcile optimistic entries once server state catches up
  useEffect(() => {
    setOptimisticDone(prev => {
      const keys = Object.keys(prev)
      if (!keys.length) return prev
      let changed = false
      const next = { ...prev }
      for (const k of keys) {
        const serverItem = items.find(i => i.id === k)
        if (!pendingIds.current.has(k) && (!serverItem || serverItem.done === prev[k])) {
          delete next[k]
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [task.checklist])

  if (!items.length) return null

  const isDone = (itemId: string, serverDone: boolean) =>
    Object.prototype.hasOwnProperty.call(optimisticDone, itemId) ? optimisticDone[itemId] : serverDone

  const doneCount = items.filter(item => isDone(item.id, item.done)).length

  const toggle = async (itemId: string, done: boolean) => {
    if (pendingIds.current.has(itemId)) return
    pendingIds.current.add(itemId)
    setError('')
    setOptimisticDone(prev => ({ ...prev, [itemId]: done }))
    try {
      await window.electronAPI.tasks.setChecklistItemDone(task.id, itemId, done)
    } catch (reason) {
      setOptimisticDone(prev => {
        const next = { ...prev }
        delete next[itemId]
        return next
      })
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      pendingIds.current.delete(itemId)
    }
  }

  return <span className="task-card-checklist" onClick={event => event.stopPropagation()}
    onKeyDown={event => event.stopPropagation()} onDragStart={event => { event.preventDefault(); event.stopPropagation() }}>
    <button type="button" className="tasks-card-field-button task-card-checklist-toggle" aria-expanded={expanded} aria-controls={regionId}
      aria-label={`${expanded ? '收起' : '展开'} ${task.title} 的子项`} onClick={() => setOverride({ scope: defaults.scope, defaultValue: defaults.expanded, expanded: !expanded })}>
      <span aria-hidden="true">{expanded ? '▾' : '▸'}</span> 子项 {doneCount}/{items.length}
    </button>
    {expanded && <span id={regionId} className="task-card-checklist-items" role="group" aria-label={`${task.title} 的子项`}>
      {items.map(item => {
        const checked = isDone(item.id, item.done)
        const overdue = !checked && item.dueAt != null && item.dueAt < Date.now()
        return <label key={item.id} className="task-card-checklist-row" data-done={checked || undefined} data-overdue={overdue || undefined}>
          <input type="checkbox" checked={checked} aria-label={`${checked ? '恢复' : '完成'}子项 ${item.title}`}
            onChange={event => void toggle(item.id, event.target.checked)} />
          <span className="task-card-checklist-title">{item.title}</span>
          {item.dueAt != null && <time className="task-card-checklist-due" dateTime={new Date(item.dueAt).toISOString()} title={`截止时间：${formatTaskDue(item.dueAt)}`}>{overdue ? '已过期 · ' : ''}{formatTaskDue(item.dueAt)}</time>}
        </label>
      })}
      {error && <span role="alert" className="tasks-error">保存失败：{error} 可重新勾选重试。</span>}
    </span>}
  </span>
}
