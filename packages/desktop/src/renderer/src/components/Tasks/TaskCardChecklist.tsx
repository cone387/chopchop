import { createContext, useContext, useEffect, useId, useRef, useState } from 'react'
import { formatTaskDue, type TaskRecord } from '@chopchop/shared'
import { playChecklistTickSound, playTaskReopenSound } from '../../utils/sound'

export const ChecklistDisplayContext = createContext<{ scope: string; expanded: boolean; onTaskUpdated?: (task: TaskRecord) => void }>({ scope: '', expanded: false })

export default function TaskCardChecklist({ task }: { task: TaskRecord }) {
  const defaults = useContext(ChecklistDisplayContext)
  const [override, setOverride] = useState<{ scope: string; defaultValue: boolean; expanded: boolean } | null>(null)
  const expanded = override?.scope === defaults.scope && override.defaultValue === defaults.expanded ? override.expanded : defaults.expanded
  const [optimisticDone, setOptimisticDone] = useState<Record<string, boolean>>({})
  const [recentCheckedId, setRecentCheckedId] = useState<string | null>(null)
  const [justFinishedAll, setJustFinishedAll] = useState(false)
  const [error, setError] = useState('')
  const pendingIds = useRef(new Set<string>())
  const pulseTimer = useRef<number | null>(null)
  const regionId = useId()
  const items = task.checklist ?? []

  useEffect(() => () => {
    if (pulseTimer.current !== null) window.clearTimeout(pulseTimer.current)
  }, [])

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
  const allDone = items.length > 0 && doneCount === items.length

  const toggle = async (itemId: string, done: boolean) => {
    if (pendingIds.current.has(itemId)) return
    pendingIds.current.add(itemId)
    setError('')
    const nextDoneCount = items.filter(item => (item.id === itemId ? done : isDone(item.id, item.done))).length
    const willFinishAll = done && nextDoneCount === items.length
    setOptimisticDone(prev => ({ ...prev, [itemId]: done }))
    if (done) {
      setRecentCheckedId(itemId)
      playChecklistTickSound(willFinishAll)
      if (willFinishAll) {
        setJustFinishedAll(true)
        if (pulseTimer.current !== null) window.clearTimeout(pulseTimer.current)
        pulseTimer.current = window.setTimeout(() => {
          pulseTimer.current = null
          setJustFinishedAll(false)
        }, 680)
      }
    } else {
      setRecentCheckedId(null)
      setJustFinishedAll(false)
      playTaskReopenSound()
    }
    try {
      const updated = await window.electronAPI.tasks.setChecklistItemDone(task.id, itemId, done)
      if (updated) defaults.onTaskUpdated?.(updated)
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
    <button
      type="button"
      className="tasks-card-field-button task-card-checklist-toggle"
      data-all-done={allDone || undefined}
      data-just-finished={justFinishedAll || undefined}
      aria-expanded={expanded}
      aria-controls={regionId}
      aria-label={`${expanded ? '收起' : '展开'} ${task.title} 的子项`}
      onClick={() => setOverride({ scope: defaults.scope, defaultValue: defaults.expanded, expanded: !expanded })}
    >
      <span aria-hidden="true">{expanded ? '▾' : '▸'}</span> 子项 <span className="task-card-checklist-count" key={doneCount}>{doneCount}/{items.length}</span>
    </button>
    {expanded && <span id={regionId} className="task-card-checklist-items" role="group" aria-label={`${task.title} 的子项`}>
      {items.map(item => {
        const checked = isDone(item.id, item.done)
        const overdue = !checked && item.dueAt != null && item.dueAt < Date.now()
        const justChecked = checked && recentCheckedId === item.id
        return <label key={item.id} className="task-card-checklist-row" data-done={checked || undefined} data-just-checked={justChecked || undefined} data-overdue={overdue || undefined}>
          <span className="task-card-checklist-check">
            <input type="checkbox" checked={checked} aria-label={`${checked ? '恢复' : '完成'}子项 ${item.title}`}
              onChange={event => void toggle(item.id, event.target.checked)} />
            <span className="task-card-checklist-box" aria-hidden="true">
              <svg className="task-card-checklist-tick" viewBox="0 0 12 12" fill="none">
                <path d="M2.5 6.2L4.9 8.6L9.5 3.6" />
              </svg>
            </span>
          </span>
          <span className="task-card-checklist-title"><span className="task-card-checklist-text">{item.title}</span></span>
          {item.dueAt != null && <time className="task-card-checklist-due" dateTime={new Date(item.dueAt).toISOString()} title={`截止时间：${formatTaskDue(item.dueAt)}`}>{overdue ? '已过期 · ' : ''}{formatTaskDue(item.dueAt)}</time>}
        </label>
      })}
      {error && <span role="alert" className="tasks-error">保存失败：{error} 可重新勾选重试。</span>}
    </span>}
  </span>
}
