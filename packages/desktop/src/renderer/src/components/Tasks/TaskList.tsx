import { useState, useEffect, useLayoutEffect, useRef, type Dispatch, type SetStateAction, type MutableRefObject, type ReactNode } from 'react'
import { TASK_STATUS_LABELS, isTaskClosed, isTaskClosedStatus, type TaskDeleteMode, type TaskRecord, type TaskProject, type TaskSelectField, type TaskSource, type TaskStatus, type TaskStatusScope } from '@chopchop/shared'
import type { TaskSelection as Selection } from './taskData'
import type useTaskLayoutOrder from './useTaskLayoutOrder'
import type { BoardGroupMode } from './TasksBoard'
import type { BoardColumn } from './taskGrouping'
import type { EditableTaskField } from './TaskFieldEditor'
import type { ClosingTaskEntry, ExitingTaskEntry } from './useTaskCommands'
import TaskCardMeta, { TaskCardDue } from './TaskCardMeta'
import TaskCompleteButton from './TaskCompleteButton'
import TaskContextMenu from './TaskContextMenu'
import TaskIcon from './TaskIcon'


interface TaskListModel {
  renderOverdueCount(task: TaskRecord): ReactNode
  listGrouped: boolean
  listColumns: (BoardColumn & { tasks: TaskRecord[]; totalCount: number })[]
  listTasks: TaskRecord[]
  selection: Selection
  columnOrderScope: string
  columnIds: string[]
  layoutOrder: ReturnType<typeof useTaskLayoutOrder>
  boardGroupMode: BoardGroupMode
  groupFieldId: string | null
  collapsedGroups: Record<string, boolean>
  setCollapsedGroups: Dispatch<SetStateAction<Record<string, boolean>>>
  focusTaskId?: string
  highlightedTaskId?: string | null
  selectedTaskIds?: Set<string>
  onToggleSelect?(id: string): void
  onRangeSelect?(id: string): void
  taskRefs: MutableRefObject<Record<string, HTMLLIElement | null>>
  actionPending: boolean
  complete(id: string): void
  reopen(id: string): void
  setStatus(id: string, status: TaskStatus, scope?: TaskStatusScope): Promise<void> | void
  remove(id: string, mode?: TaskDeleteMode): Promise<void>
  onPostpone(task: TaskRecord, target: 'tomorrow' | 'nextWeek'): void
  onPriority(task: TaskRecord, priority: TaskRecord['priority']): void
  onDuplicate(task: TaskRecord): void
  completingTasks: Record<string, TaskRecord>
  completingMode: 'exit' | 'stay'
  closingTasks: Record<string, ClosingTaskEntry>
  reopeningTasks: Record<string, TaskRecord>
  reopeningMode: 'exit' | 'stay'
  exitingTasks: Record<string, ExitingTaskEntry>
  onEdit(task: TaskRecord): void
  hiddenFields: string[]
  projects: TaskProject[]
  displayFields: TaskSelectField[]
  editField(task: TaskRecord, field: EditableTaskField): void
  openProject(id: string): void
  setSourcePreview(source: TaskSource | null): void
  canMoveToColumn(id: string, column: BoardColumn): boolean
  canReorderListTask(id: string, target: string): boolean
  moveListTask(id: string, target: string | null, after: boolean, groupId?: string): void
  taskGroupKey(id: string): string | undefined
  renameDisplayGroup(id: string): void
  renderDisplayGroupActions(id: string): ReactNode
}
const dueLabel = (at: number): string =>
  new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(at)

/** List presentation and drag feedback; all mutations are single-task callbacks. */
export default function TaskList({ model }: { model: TaskListModel }) {
  const { listGrouped, listColumns, listTasks, selection, columnOrderScope, columnIds, layoutOrder, boardGroupMode, groupFieldId, collapsedGroups, setCollapsedGroups, focusTaskId, highlightedTaskId, selectedTaskIds, onToggleSelect, onRangeSelect, taskRefs, actionPending, complete, reopen, setStatus, remove, onPostpone, onPriority, onDuplicate, completingTasks, completingMode, closingTasks, reopeningTasks, reopeningMode, exitingTasks, hiddenFields, projects, displayFields, editField, openProject, setSourcePreview, canMoveToColumn, canReorderListTask, moveListTask, taskGroupKey, renameDisplayGroup, renderDisplayGroupActions, onEdit } = model
  const listRootRef = useRef<HTMLDivElement>(null)
  const positionsRef = useRef(new Map<string, number>())
  const flipAnimationsRef = useRef(new WeakMap<HTMLElement, Animation>())
  const hadCollapsingExitRef = useRef(false)
  const scopeKey = `${selection}:${listGrouped}:${boardGroupMode}:${groupFieldId ?? ''}`
  const lastScopeRef = useRef(scopeKey)
  const collapsedSig = JSON.stringify(collapsedGroups)
  const lastCollapsedSigRef = useRef(collapsedSig)
  const motionSignature = listGrouped
    ? listColumns.map(col => `${col.key}:${col.tasks.map(t => t.id).join(',')}`).join('|')
    : listTasks.map(t => t.id).join(',')
  const lastSignatureRef = useRef(motionSignature)
  const [listDraggingTask, setListDraggingTask] = useState<string | null>(null)
  const [listCardTarget, setListCardTarget] = useState<{ id: string; after: boolean } | null>(null)
  const [listDropGroup, setListDropGroup] = useState<string | null>(null)
  const [contextMenu, setContextMenu] = useState<{ task: TaskRecord; x: number; y: number } | null>(null)
  const finishListDrag = () => { setListDraggingTask(null); setListCardTarget(null); setListDropGroup(null) }
  useEffect(finishListDrag, [selection, listGrouped, boardGroupMode, groupFieldId])
  const selectionMode = Boolean(selectedTaskIds && selectedTaskIds.size > 0)
  const canDrag = selection !== 'done' && !selectionMode

  // Container-relative FLIP animation: immune to scroll offsets, unrelated re-renders, and CSS exit collapses.
  useLayoutEffect(() => {
    const root = listRootRef.current
    if (!root) return
    const scopeChanged = lastScopeRef.current !== scopeKey
    if (scopeChanged) {
      positionsRef.current.clear()
      hadCollapsingExitRef.current = false
      lastScopeRef.current = scopeKey
      lastSignatureRef.current = motionSignature
      lastCollapsedSigRef.current = collapsedSig
    }
    if (!root.getClientRects().length) {
      positionsRef.current.clear()
      return
    }

    const rows = Array.from(root.querySelectorAll<HTMLElement>('[data-list-motion-key]'))
    let hasCollapsingExit = false
    rows.forEach(row => {
      const isCollapsing =
        row.dataset.completing === 'exit' ||
        row.dataset.closing === 'exit' ||
        row.dataset.reopening === 'exit' ||
        Boolean(row.dataset.exiting)
      if (isCollapsing) {
        hasCollapsingExit = true
        if (!row.style.getPropertyValue('--exit-height')) {
          const h = Math.ceil(Math.max(row.offsetHeight, row.scrollHeight + 2))
          if (h > 0) row.style.setProperty('--exit-height', `${h}px`)
        }
      } else if (row.style.getPropertyValue('--exit-height')) {
        row.style.removeProperty('--exit-height')
      }
    })

    const signatureChanged = lastSignatureRef.current !== motionSignature
    const collapsedChanged = lastCollapsedSigRef.current !== collapsedSig
    lastSignatureRef.current = motionSignature
    lastCollapsedSigRef.current = collapsedSig

    const reduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    const suppressFlip =
      reduced ||
      scopeChanged ||
      collapsedChanged ||
      hasCollapsingExit ||
      hadCollapsingExitRef.current ||
      Boolean(listDraggingTask)
    hadCollapsingExitRef.current = hasCollapsingExit

    // Unrelated re-renders (toasts, WS silent reload with identical order, quick-add input)
    // must never restart or disturb running FLIP animations.
    if (!signatureChanged && !collapsedChanged && !scopeChanged) {
      if (!hasCollapsingExit) {
        const rootTop = root.getBoundingClientRect().top
        const refreshed = new Map<string, number>()
        rows.forEach(row => {
          if (row.dataset.completing || row.dataset.closing || row.dataset.reopening || row.dataset.exiting) return
          const key = row.dataset.listMotionKey!
          const running = flipAnimationsRef.current.get(row)
          if (running && running.playState === 'running') {
            const prev = positionsRef.current.get(key)
            if (prev !== undefined) refreshed.set(key, prev)
            return
          }
          refreshed.set(key, row.getBoundingClientRect().top - rootTop)
        })
        positionsRef.current = refreshed
      }
      return
    }

    // Cancel only prior FLIP animations (preserving CSS exit / highlight animations) before measuring layout.
    rows.forEach(row => {
      const prevAnim = flipAnimationsRef.current.get(row)
      if (prevAnim) {
        prevAnim.cancel()
        flipAnimationsRef.current.delete(row)
      }
    })

    const rootTop = root.getBoundingClientRect().top
    const next = new Map<string, number>()
    rows.forEach(row => {
      if (row.dataset.completing || row.dataset.closing || row.dataset.reopening || row.dataset.exiting) return
      const key = row.dataset.listMotionKey!
      const top = row.getBoundingClientRect().top - rootTop
      next.set(key, top)
      const prevTop = positionsRef.current.get(key)
      if (!suppressFlip && prevTop !== undefined) {
        const dy = prevTop - top
        if (Math.abs(dy) > 1 && Math.abs(dy) < 900) {
          const anim = row.animate(
            [{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }],
            { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
          )
          flipAnimationsRef.current.set(row, anim)
          anim.onfinish = () => {
            if (flipAnimationsRef.current.get(row) === anim) flipAnimationsRef.current.delete(row)
          }
          anim.oncancel = () => {
            if (flipAnimationsRef.current.get(row) === anim) flipAnimationsRef.current.delete(row)
          }
        }
      }
    })
    positionsRef.current = next
  }, [motionSignature, scopeKey, collapsedSig, listDraggingTask, completingTasks, closingTasks, reopeningTasks, exitingTasks, completingMode, reopeningMode])

  const renderTask = (task: TaskRecord) => {
    const isCompleting = task.id in completingTasks
    const closingEntry = closingTasks[task.id]
    const isReopening = task.id in reopeningTasks
    const exitingEntry = exitingTasks[task.id]
    const isTransitioning = isCompleting || Boolean(closingEntry) || isReopening || Boolean(exitingEntry)
    const isClosed = isTaskClosed(task)
    const isSelected = Boolean(selectedTaskIds?.has(task.id))
    const isHighlighted = highlightedTaskId === task.id
    return <li key={task.id} data-task-id={task.id} data-list-motion-key={`list:${task.id}`} ref={element => { taskRefs.current[task.id] = element }} tabIndex={0} aria-label={`任务：${task.title}，按 Enter 编辑`} aria-selected={selectionMode ? isSelected : undefined} className={`tasks-item${task.id === focusTaskId ? ' tasks-item-focused' : ''}${isSelected ? ' tasks-item-selected' : ''}`} data-priority={task.priority} data-status={task.status} data-completed={(isClosed && !isReopening) || undefined} data-completing={isCompleting ? completingMode : undefined} data-closing={closingEntry ? completingMode : undefined} data-closing-status={closingEntry ? closingEntry.targetStatus : undefined} data-reopening={isReopening ? reopeningMode : undefined} data-exiting={exitingEntry ? exitingEntry.reason : undefined} data-highlighted={isHighlighted || undefined} data-task-dragging={listDraggingTask === task.id || undefined}
          draggable={canDrag && !isTransitioning}
          data-card-insert={listCardTarget?.id === task.id ? (listCardTarget.after ? 'after' : 'before') : undefined}
          onDragStart={event => { if (!canDrag) { event.preventDefault(); return }; event.stopPropagation(); event.dataTransfer.setData('application/x-chopchop-list-task', task.id); event.dataTransfer.effectAllowed = 'move'; setListDraggingTask(task.id) }}
          onDragEnd={finishListDrag}
          onDragOver={event => {
            if (!event.dataTransfer.types.includes('application/x-chopchop-list-task')) return
            event.stopPropagation()
            if (!listDraggingTask || !canReorderListTask(listDraggingTask, task.id)) return
            event.preventDefault(); event.dataTransfer.dropEffect = 'move'
            const rect = event.currentTarget.getBoundingClientRect()
            const after = event.clientY > rect.top + rect.height / 2
            setListDropGroup(null)
            setListCardTarget(current => current?.id === task.id && current.after === after ? current : { id: task.id, after })
          }}
          onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setListCardTarget(null) }}
          onDrop={event => {
            if (!event.dataTransfer.types.includes('application/x-chopchop-list-task')) return
            event.preventDefault(); event.stopPropagation()
            const id = event.dataTransfer.getData('application/x-chopchop-list-task')
            if (canReorderListTask(id, task.id)) {
              const rect = event.currentTarget.getBoundingClientRect()
              moveListTask(id, task.id, event.clientY > rect.top + rect.height / 2, taskGroupKey(task.id))
            }
            finishListDrag()
          }}
          onClick={event => {
            if ((event.target as Element).closest('button, .tasks-item-menu, a, input, select, textarea, [role="button"]') || window.getSelection()?.toString()) return
            event.currentTarget.focus({ preventScroll: true })
            if (event.shiftKey && onRangeSelect) {
              event.preventDefault()
              onRangeSelect(task.id)
              return
            }
            if ((event.ctrlKey || event.metaKey || selectionMode) && onToggleSelect) {
              event.preventDefault()
              onToggleSelect(task.id)
              return
            }
            onEdit(task)
          }}
          onContextMenu={event => {
            if ((event.target as Element).closest('input, textarea, select')) return
            event.preventDefault()
            setContextMenu({ task, x: event.clientX, y: event.clientY })
          }}
          onKeyDown={event => {
            if (event.target !== event.currentTarget) return
            const lower = event.key.toLowerCase()
            if (event.key === 'Enter' || lower === 'e') {
              event.preventDefault(); onEdit(task)
            } else if (event.key === ' ' || lower === 'x') {
              event.preventDefault()
              if (isClosed) reopen(task.id)
              else complete(task.id)
            } else if (lower === 't' && !isClosed) {
              event.preventDefault()
              onPostpone(task, 'tomorrow')
            } else if (event.key === '1') {
              event.preventDefault(); onPriority(task, 'high')
            } else if (event.key === '2') {
              event.preventDefault(); onPriority(task, 'medium')
            } else if (event.key === '3') {
              event.preventDefault(); onPriority(task, 'low')
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || lower === 'j' || lower === 'k') {
              event.preventDefault()
              const items = Array.from(document.querySelectorAll<HTMLLIElement>('.tasks-item[data-task-id]'))
              const idx = items.indexOf(event.currentTarget)
              const delta = event.key === 'ArrowDown' || lower === 'j' ? 1 : -1
              const next = items[idx + delta]
              next?.focus()
            }
          }}>
          {onToggleSelect && (
            <button
              type="button"
              className={`tasks-item-select-btn${isSelected ? ' is-selected' : ''}${selectionMode ? ' is-visible' : ''}`}
              aria-label={isSelected ? `取消选中 ${task.title}` : `多选 ${task.title}`}
              aria-pressed={isSelected}
              title={isSelected ? '取消选中' : '多选（支持 Shift 连选）'}
              onClick={event => {
                event.stopPropagation()
                if (event.shiftKey && onRangeSelect) onRangeSelect(task.id)
                else onToggleSelect(task.id)
              }}
            >
              {isSelected ? '✓' : ''}
            </button>
          )}
          <TaskCompleteButton done={isClosed} status={task.status} completing={isCompleting} closingStatus={closingEntry?.targetStatus} reopening={isReopening} disabled={actionPending || isTransitioning} ariaLabel={`${isClosed ? '恢复' : '完成'} ${task.title}`} onClick={() => isClosed ? reopen(task.id) : complete(task.id)} />
          <div className="tasks-item-body">
            <div className="tasks-item-head">
              <button
                type="button"
                className="tasks-item-title tasks-title-button"
                onClick={event => {
                  event.stopPropagation()
                  if (event.shiftKey && onRangeSelect) {
                    onRangeSelect(task.id)
                    return
                  }
                  if ((event.ctrlKey || event.metaKey || selectionMode) && onToggleSelect) {
                    onToggleSelect(task.id)
                    return
                  }
                  onEdit(task)
                }}
              >
                <span className="tasks-title-text">{task.title}</span>
              </button>
            </div>
            {!hiddenFields.includes('note') && task.note && <p className="tasks-item-note" title={task.note}>{task.note}</p>}
            <TaskCardMeta
              onEditField={editField}
              task={task}
              projects={projects}
              fields={displayFields}
              onOpenProject={openProject}
              onSource={setSourcePreview}
              expandableFields
              leadingSchedule={(
                <>
                  {hiddenFields.includes('due')
                    ? model.renderOverdueCount(task)
                    : task.dueAt !== null && (
                      <span className="tasks-due-cell">
                        <TaskCardDue task={task} onEditField={editField} overdueCount={model.renderOverdueCount(task)} showPlaceholder={false} />
                      </span>
                    )}
                  {!hiddenFields.includes('start') && task.startAt != null && (
                    <span className="tasks-start-cell task-card-detail task-card-detail-icon">
                      <TaskIcon name="today" />
                      <span>开始 <time dateTime={new Date(task.startAt).toISOString()}>{dueLabel(task.startAt)}</time></span>
                    </span>
                  )}
                  {isClosed && (
                    <span className={`tasks-card-completed is-${task.status}`}>{TASK_STATUS_LABELS[task.status]}{task.completedAt ? ` · ${dueLabel(task.completedAt)}` : ''}</span>
                  )}
                </>
              )}
            />
          </div>
              <div className="tasks-item-actions">
                {!isClosed && task.dueAt === null && !hiddenFields.includes('due') && (
                  <button
                    type="button"
                    className="tasks-item-quick-btn"
                    title="设置截止时间"
                    aria-label={`设置 ${task.title} 的截止时间`}
                    onClick={event => { event.stopPropagation(); editField(task, 'dueAt') }}
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="2" y="3.5" width="12" height="10.5" rx="2" />
                      <path d="M5 1.8v3M11 1.8v3M2 7h12" />
                    </svg>
                  </button>
                )}
                {!isClosed && (
                  <button
                    type="button"
                    className="tasks-item-quick-btn"
                    title="推迟到明天"
                    aria-label={`将 ${task.title} 推迟到明天`}
                    onClick={event => { event.stopPropagation(); onPostpone(task, 'tomorrow') }}
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="2" y="3.5" width="12" height="10.5" rx="2" />
                      <path d="M5 1.8v3M11 1.8v3M2 7h12" />
                      <path d="M7.5 10.5h3.5m0 0-1.5-1.5m1.5 1.5-1.5 1.5" />
                    </svg>
                  </button>
                )}
                <details className="tasks-item-menu">
                  <summary aria-label={`更多操作 ${task.title}`} title="更多操作"><TaskIcon name="more" /></summary>
                  <div className="tasks-item-menu-popover">
                    <button type="button" onClick={() => onEdit(task)}>编辑任务</button>
                    {!isClosed && task.status !== 'in_progress' && <button type="button" onClick={() => void setStatus(task.id, 'in_progress')}>标为进行中</button>}
                    {!isClosed && task.status !== 'waiting' && <button type="button" onClick={() => void setStatus(task.id, 'waiting')}>标为等待中</button>}
                    {!isClosed && task.status !== 'open' && <button type="button" onClick={() => void setStatus(task.id, 'open')}>回到待办</button>}
                    {!isClosed && <button type="button" onClick={() => void setStatus(task.id, 'abandoned')}>放弃任务（不想做）</button>}
                    {!isClosed && <button type="button" onClick={() => void setStatus(task.id, 'cancelled')}>取消任务（不需要）</button>}
                    {isClosed && <button type="button" onClick={() => reopen(task.id)}>恢复为待办</button>}
                    {!isClosed && <button type="button" onClick={() => onPostpone(task, 'tomorrow')}>推迟到明天</button>}
                    <button type="button" onClick={() => onDuplicate(task)}>复制任务</button>
                    <button type="button" className="tasks-item-menu-danger" onClick={() => void remove(task.id)}>删除任务</button>
                  </div>
                </details>
              </div>
        </li>
  }


  return <div ref={listRootRef} className={`tasks-list-root${selectionMode ? ' is-selecting' : ''}`}>{(listGrouped
        ? <div className="tasks-grouped-list">{listColumns.map(column => <div className="tasks-content-group-shell" key={column.key || 'none'} data-drop-target={listDropGroup === column.key || undefined}
            onDragOver={event => { if (listDraggingTask && canMoveToColumn(listDraggingTask, column) && event.dataTransfer.types.includes('application/x-chopchop-list-task')) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setListDropGroup(column.key) } }}
            onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setListDropGroup(null) }}
            onDrop={event => {
              finishListDrag()
              const id = event.dataTransfer.getData('application/x-chopchop-list-task')
              if (!canMoveToColumn(id, column)) return
              event.preventDefault()
              moveListTask(id, null, true, column.key)
            }}>
          <details className="tasks-content-group" data-group-key={column.key}
            open={!(collapsedGroups[`${columnOrderScope}:${column.key}`] ?? (boardGroupMode === 'status' && isTaskClosedStatus(column.key)))}
            onToggle={event => {
              const collapsed = !event.currentTarget.open, key = `${columnOrderScope}:${column.key}`
              setCollapsedGroups(current => current[key] === collapsed ? current : { ...current, [key]: collapsed })
            }}>
            <summary {...layoutOrder.handle(columnOrderScope, column.key, columnIds)} {...layoutOrder.drop(columnOrderScope, column.key, columnIds)}><TaskIcon name="chevron" /><span title={boardGroupMode === 'custom' && column.key ? '双击修改分组名称' : undefined} onDoubleClick={event => { event.stopPropagation(); renameDisplayGroup(column.key) }}>{column.label}</span><span className="tasks-count">{column.totalCount}</span></summary>
            <ul role="list" className={`tasks-list${selection === 'done' ? ' tasks-list-done' : ''}`} aria-label={column.label}>{column.tasks.map(renderTask)}</ul>
            {column.tasks.length === 0 && boardGroupMode === 'custom' && column.key && <p className="tasks-group-empty">暂无任务，可拖动任务到这里</p>}
          </details>{renderDisplayGroupActions(column.key)}</div>)}
          </div>
        : <ul role="list" className={`tasks-list${selection === 'done' ? ' tasks-list-done' : ''}`} aria-label={selection === 'done' ? '已完成任务' : '任务列表'}>
        {listTasks.map(renderTask)}
      </ul>)}
      {contextMenu && (
        <TaskContextMenu
          task={contextMenu.task}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          onEdit={onEdit}
          onComplete={complete}
          onReopen={reopen}
          onSetStatus={(id, status, scope) => void setStatus(id, status, scope)}
          onPostpone={onPostpone}
          onPriority={onPriority}
          onDuplicate={onDuplicate}
          onRemove={(id, mode) => void remove(id, mode)}
        />
      )}</div>
}
