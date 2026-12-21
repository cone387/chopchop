import { useEffect, useMemo, useRef, useState } from 'react'
import {
  formatTaskDue,
  isOverdue,
  matchesTaskKeyword,
  type TaskProject,
  type TaskRecord
} from '@chopchop/shared'
import CollectionIcon from './Tasks/CollectionIcon'
import { useModalFocusTrap } from './common/useModalFocusTrap'

export interface CommandPaletteAction {
  id: string
  label: string
  description?: string
  keywords?: string
  shortcut?: string
  icon?: 'plus' | 'theme' | 'view' | 'stats' | 'sound' | 'settings' | 'bell' | 'keyboard' | 'sidebar'
  run(): void
}

interface Props {
  open: boolean
  commands?: CommandPaletteAction[]
  onClose(): void
  onSelectTask(taskId: string): void
  onSelectProject(projectId: string): void
}

type SearchResultItem =
  | { kind: 'command'; id: string; command: CommandPaletteAction }
  | { kind: 'project'; id: string; project: TaskProject }
  | { kind: 'open'; id: string; task: TaskRecord }
  | { kind: 'done'; id: string; task: TaskRecord }

function renderCommandGlyph(icon?: CommandPaletteAction['icon']) {
  switch (icon) {
    case 'plus':
      return <path d="M12 5v14M5 12h14" />
    case 'theme':
      return <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></>
    case 'stats':
      return <path d="M5 19V11M12 19V5M19 19v-8" />
    case 'sound':
      return <><path d="M11 5 6 9H2v6h4l5 4V5Z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /></>
    case 'settings':
      return <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" /></>
    case 'bell':
      return <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>
    case 'keyboard':
      return <><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" /></>
    case 'sidebar':
      return <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></>
    default:
      return <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>
  }
}

function highlightMatch(text: string, query: string) {
  const q = query.trim()
  if (!q) return text
  const lower = text.toLocaleLowerCase()
  const idx = lower.indexOf(q.toLocaleLowerCase())
  if (idx === -1) return text
  return (
    <>
      {text.slice(0, idx)}
      <mark className="cc-search-mark">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  )
}

export default function SearchModal({ open, commands = [], onClose, onSelectTask, onSelectProject }: Props) {
  const [query, setQuery] = useState('')
  const [projects, setProjects] = useState<TaskProject[]>([])
  const [openTasks, setOpenTasks] = useState<TaskRecord[]>([])
  const [doneTasks, setDoneTasks] = useState<TaskRecord[]>([])
  const [loadingBase, setLoadingBase] = useState(false)
  const [loadingDone, setLoadingDone] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const modalRef = useRef<HTMLDivElement>(null)
  useModalFocusTrap(modalRef, open)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setDoneTasks([])
    setActiveIndex(0)
    let cancelled = false
    setLoadingBase(true)
    Promise.all([
      window.electronAPI.tasks.projects(),
      window.electronAPI.tasks.list({ includeDone: false })
    ])
      .then(([projList, listRes]) => {
        if (cancelled) return
        setProjects(projList.filter(p => !p.archivedAt))
        setOpenTasks(listRes.open)
      })
      .catch(() => { /* ignore */ })
      .finally(() => { if (!cancelled) setLoadingBase(false) })

    requestAnimationFrame(() => {
      inputRef.current?.focus()
    })
    return () => { cancelled = true }
  }, [open])

  useEffect(() => {
    if (!open) return
    const q = query.trim()
    if (!q || q.startsWith('>')) {
      setDoneTasks([])
      setLoadingDone(false)
      return
    }
    let cancelled = false
    setLoadingDone(true)
    const timer = window.setTimeout(() => {
      window.electronAPI.tasks
        .list({ includeDone: true, doneQuery: q, doneLimit: 20 })
        .then(res => {
          if (!cancelled) setDoneTasks(res.done)
        })
        .catch(() => { /* ignore */ })
        .finally(() => { if (!cancelled) setLoadingDone(false) })
    }, 160)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, query])

  const projectMap = useMemo(() => new Map(projects.map(p => [p.id, p])), [projects])

  const { matchedCommands, matchedProjects, matchedOpen, matchedDone, flatItems } = useMemo(() => {
    const raw = query.trim()
    const commandOnly = raw.startsWith('>')
    const cmdQuery = (commandOnly ? raw.slice(1).trim() : raw).toLocaleLowerCase()

    const mc = cmdQuery
      ? commands.filter(c => {
          const hay = `${c.label} ${c.description ?? ''} ${c.keywords ?? ''}`.toLocaleLowerCase()
          return hay.includes(cmdQuery)
        })
      : commandOnly
      ? commands
      : commands.slice(0, 5)

    const lower = raw.toLocaleLowerCase()
    const mp = !commandOnly && raw
      ? projects.filter(p => p.name.toLocaleLowerCase().includes(lower)).slice(0, 6)
      : []

    const mo = commandOnly
      ? []
      : raw
      ? openTasks.filter(t => matchesTaskKeyword(t, raw)).slice(0, 30)
      : openTasks.slice(0, 6)

    const md = !commandOnly && raw ? doneTasks.slice(0, 15) : []

    const flat: SearchResultItem[] = [
      ...mc.map(command => ({ kind: 'command' as const, id: `cmd:${command.id}`, command })),
      ...mp.map(project => ({ kind: 'project' as const, id: `project:${project.id}`, project })),
      ...mo.map(task => ({ kind: 'open' as const, id: `open:${task.id}`, task })),
      ...md.map(task => ({ kind: 'done' as const, id: `done:${task.id}`, task }))
    ]
    return { matchedCommands: mc, matchedProjects: mp, matchedOpen: mo, matchedDone: md, flatItems: flat }
  }, [query, commands, projects, openTasks, doneTasks])

  useEffect(() => {
    setActiveIndex(0)
  }, [query, flatItems.length])

  useEffect(() => {
    if (!open) return
    const el = listRef.current?.querySelector<HTMLElement>(`[data-search-index="${activeIndex}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, open])

  const handleSelect = (item: SearchResultItem) => {
    onClose()
    if (item.kind === 'command') {
      item.command.run()
    } else if (item.kind === 'project') {
      onSelectProject(item.project.id)
    } else {
      onSelectTask(item.task.id)
    }
  }

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActiveIndex(i => (flatItems.length ? (i + 1) % flatItems.length : 0))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActiveIndex(i => (flatItems.length ? (i - 1 + flatItems.length) % flatItems.length : 0))
      } else if (e.key === 'Enter' && flatItems[activeIndex]) {
        e.preventDefault()
        handleSelect(flatItems[activeIndex])
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, flatItems, activeIndex, onClose])

  if (!open) return null

  const now = Date.now()
  let cursor = 0

  const renderTaskRow = (task: TaskRecord, kind: 'open' | 'done', idx: number) => {
    const project = task.projectId ? projectMap.get(task.projectId) : null
    const overdue = kind === 'open' && isOverdue(task, now)
    const active = idx === activeIndex
    return (
      <button
        key={`${kind}:${task.id}`}
        type="button"
        data-search-index={idx}
        className={`cc-search-row${active ? ' active' : ''}${kind === 'done' ? ' is-done' : ''}`}
        onMouseEnter={() => setActiveIndex(idx)}
        onClick={() => handleSelect({ kind, id: `${kind}:${task.id}`, task })}
      >
        <span className={`cc-search-status-dot priority-${task.priority}${kind === 'done' ? ' done' : ''}`} aria-hidden="true">
          {kind === 'done' ? '✓' : ''}
        </span>
        <div className="cc-search-row-main">
          <div className="cc-search-row-title">{highlightMatch(task.title, query)}</div>
          {task.note && query.trim() && task.note.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) && (
            <div className="cc-search-row-note">{highlightMatch(task.note.slice(0, 90), query)}</div>
          )}
        </div>
        <div className="cc-search-row-meta">
          {project && (
            <span className="cc-search-row-project">
              <CollectionIcon icon={project.icon} color={project.color} fallback="list" size={13} />
              <span>{project.name}</span>
            </span>
          )}
          {kind === 'open' && task.dueAt != null && (
            <span className={`cc-search-row-due${overdue ? ' overdue' : ''}`}>
              {formatTaskDue(task.dueAt)}
            </span>
          )}
          {kind === 'done' && task.completedAt != null && (
            <span className="cc-search-row-due">完成于 {formatTaskDue(task.completedAt)}</span>
          )}
        </div>
      </button>
    )
  }

  return (
    <div className="cc-search-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={modalRef} className="cc-search-modal" role="dialog" aria-modal="true" aria-label="快速搜索">
        <div className="cc-search-modal-head">
          <svg className="cc-search-modal-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            className="cc-search-modal-input"
            placeholder="搜索任务、清单，或输入 > 执行快捷指令…"
            value={query}
            onChange={e => setQuery(e.target.value)}
            aria-label="搜索任务、清单或执行指令"
          />
          {query && (
            <button type="button" className="cc-search-clear" aria-label="清空搜索" onClick={() => setQuery('')}>
              ×
            </button>
          )}
          <kbd className="cc-search-esc-kbd">ESC</kbd>
        </div>

        <div ref={listRef} className="cc-search-modal-body">
          {loadingBase && flatItems.length === 0 ? (
            <div className="cc-search-empty">正在加载任务…</div>
          ) : flatItems.length === 0 ? (
            <div className="cc-search-empty">
              {loadingDone ? '正在搜索历史任务…' : query.trim() ? `没有找到与「${query.trim()}」匹配的任务或清单` : '输入关键词搜索全部任务与清单'}
            </div>
          ) : (
            <>
              {matchedCommands.length > 0 && (
                <div className="cc-search-group">
                  <div className="cc-search-group-label">
                    {query.trim().startsWith('>') ? '快捷指令' : '快捷指令（输入 > 查看全部）'}
                  </div>
                  {matchedCommands.map(command => {
                    const idx = cursor++
                    const active = idx === activeIndex
                    const highlightQuery = query.trim().startsWith('>') ? query.trim().slice(1).trim() : query
                    return (
                      <button
                        key={`cmd:${command.id}`}
                        type="button"
                        data-search-index={idx}
                        className={`cc-search-row cc-search-row-command${active ? ' active' : ''}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => handleSelect({ kind: 'command', id: `cmd:${command.id}`, command })}
                      >
                        <span className="cc-search-cmd-icon" aria-hidden="true">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                            {renderCommandGlyph(command.icon)}
                          </svg>
                        </span>
                        <div className="cc-search-row-main">
                          <div className="cc-search-row-title">{highlightMatch(command.label, highlightQuery)}</div>
                          {command.description && (
                            <div className="cc-search-row-note">{command.description}</div>
                          )}
                        </div>
                        {command.shortcut ? (
                          <kbd className="cc-search-cmd-kbd">{command.shortcut}</kbd>
                        ) : (
                          <span className="cc-search-row-tag">执行</span>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}

              {matchedProjects.length > 0 && (
                <div className="cc-search-group">
                  <div className="cc-search-group-label">清单</div>
                  {matchedProjects.map(project => {
                    const idx = cursor++
                    const active = idx === activeIndex
                    return (
                      <button
                        key={`project:${project.id}`}
                        type="button"
                        data-search-index={idx}
                        className={`cc-search-row${active ? ' active' : ''}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => handleSelect({ kind: 'project', id: `project:${project.id}`, project })}
                      >
                        <CollectionIcon icon={project.icon} color={project.color} fallback="list" size={16} />
                        <div className="cc-search-row-main">
                          <div className="cc-search-row-title">{highlightMatch(project.name, query)}</div>
                        </div>
                        <span className="cc-search-row-tag">进入清单</span>
                      </button>
                    )
                  })}
                </div>
              )}

              {matchedOpen.length > 0 && (
                <div className="cc-search-group">
                  <div className="cc-search-group-label">
                    {query.trim() ? `待办任务（${matchedOpen.length}）` : '最近待办'}
                  </div>
                  {matchedOpen.map(task => renderTaskRow(task, 'open', cursor++))}
                </div>
              )}

              {matchedDone.length > 0 && (
                <div className="cc-search-group">
                  <div className="cc-search-group-label">已完成（{matchedDone.length}）</div>
                  {matchedDone.map(task => renderTaskRow(task, 'done', cursor++))}
                </div>
              )}
            </>
          )}
        </div>

        <div className="cc-search-modal-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
          <span><kbd>Enter</kbd> 执行 / 打开</span>
          <span><kbd>&gt;</kbd> 仅看指令</span>
          <span><kbd>Esc</kbd> 关闭</span>
        </div>
      </div>
    </div>
  )
}
