import { useMemo, useState, type FormEvent } from 'react'
import { parseTaskLocally } from '@chopchop/shared'
import { detectVisitorOs, SITE_LINKS } from '../config/releases'
import { ChopChopIcon } from './ChopChopMark'
import { ArrowRightIcon, BellIcon, CheckIcon, ClockIcon, DownloadIcon, RepeatIcon } from './Icons'

interface DemoTask {
  id: string
  title: string
  meta: string
  list: '工作推进' | '生活琐事' | '学习打卡'
  priority?: 'high' | 'medium'
  recurring?: string
  done: boolean
}

const INITIAL_TASKS: DemoTask[] = [
  {
    id: 't1',
    title: '提交 Q1 产品路线图评审稿',
    meta: '今天 14:00 · 持续提醒中',
    list: '工作推进',
    priority: 'high',
    done: false
  },
  {
    id: 't2',
    title: '核对 12 月报销单并上传发票',
    meta: '今天 17:30 · 提前 15 分钟',
    list: '工作推进',
    recurring: '每月最后工作日',
    done: false
  },
  {
    id: 't3',
    title: '给猫补充益生菌和换饮水机滤芯',
    meta: '今晚 20:00',
    list: '生活琐事',
    recurring: '每 7 天',
    done: false
  },
  {
    id: 't4',
    title: '艾宾浩斯复习：系统设计高频笔记',
    meta: '今天 21:00 · 第 3 轮复习',
    list: '学习打卡',
    recurring: '艾宾浩斯',
    done: true
  }
]

type ReminderState =
  | { status: 'ringing'; count: number }
  | { status: 'done' }
  | { status: 'snoozed'; minutes: number }
  | { status: 'acked' }

export default function HeroSection() {
  const os = useMemo(() => detectVisitorOs(), [])
  const [tasks, setTasks] = useState<DemoTask[]>(INITIAL_TASKS)
  const [viewMode, setViewMode] = useState<'list' | 'board'>('list')
  const [quickInput, setQuickInput] = useState('')
  const [reminderState, setReminderState] = useState<ReminderState>({ status: 'ringing', count: 2 })

  const openCount = tasks.filter(t => !t.done).length

  const secondaryCtaLabel =
    os === 'macos'
      ? '下载 macOS 版'
      : os === 'windows'
      ? '下载 Windows 版'
      : '下载桌面端'

  const toggleTask = (id: string) => {
    setTasks(prev => prev.map(t => (t.id === id ? { ...t, done: !t.done } : t)))
    if (id === 't1' && reminderState.status === 'ringing') {
      setReminderState({ status: 'done' })
    }
  }

  const handleQuickAdd = (e: FormEvent) => {
    e.preventDefault()
    const raw = quickInput.trim()
    if (!raw) return
    const parsed = parseTaskLocally({ text: raw })
    const newTask: DemoTask = {
      id: `custom-${Date.now()}`,
      title: parsed.title || raw,
      meta: parsed.summary || '刚刚添加 · 今日待办',
      list: '工作推进',
      priority: parsed.priority === 'high' ? 'high' : undefined,
      done: false
    }
    setTasks(prev => [newTask, ...prev])
    setQuickInput('')
  }

  const handleReminderAct = (action: 'done' | 'snooze' | 'ack') => {
    if (action === 'done') {
      setReminderState({ status: 'done' })
      setTasks(prev => prev.map(t => (t.id === 't1' ? { ...t, done: true } : t)))
    } else if (action === 'snooze') {
      setReminderState({ status: 'snoozed', minutes: 15 })
    } else {
      setReminderState({ status: 'acked' })
    }
  }

  const replayReminder = () => {
    setReminderState({ status: 'ringing', count: 1 })
    setTasks(prev => prev.map(t => (t.id === 't1' ? { ...t, done: false } : t)))
  }

  const boardColumns: { label: DemoTask['list']; accent: string }[] = [
    { label: '工作推进', accent: 'var(--brand)' },
    { label: '生活琐事', accent: 'var(--azure)' },
    { label: '学习打卡', accent: 'var(--violet)' }
  ]

  return (
    <section id="top" className="hero-section">
      <div className="hero-backdrop" aria-hidden="true" />
      <div className="site-container">
        <div className="hero-copy">
          <div className="hero-eyebrow">
            <span className="hero-eyebrow-dot" aria-hidden="true" />
            <span>Desktop · Web · iOS · Android 全端同步</span>
          </div>

          <h1 className="hero-title">
            待办不止记下来，
            <br />
            更要追着你<span className="hero-title-accent">麻溜搞定</span>
          </h1>

          <p className="hero-subtitle">
            <strong>一个接一个，麻溜搞定。</strong>
            ChopChop 专为「提醒响一次就忘」打造——一句话自然语言秒建任务，到点按间隔多端持续提醒，任一端处理即全端同步静默。
          </p>

          <div className="hero-actions">
            <a href={SITE_LINKS.app} className="btn btn-primary btn-lg">
              <span>网页版立即试用（免登录）</span>
              <ArrowRightIcon size={17} />
            </a>
            <a href="#download" className="btn btn-secondary btn-lg">
              <DownloadIcon size={17} />
              <span>{secondaryCtaLabel}</span>
            </a>
          </div>

          <ul className="hero-trust-strip" aria-label="核心保障">
            <li>
              <CheckIcon size={14} className="hero-trust-icon" />
              <span>零门槛本地试用，无需先注册</span>
            </li>
            <li>
              <CheckIcon size={14} className="hero-trust-icon" />
              <span>断网离线照常读写，联网自动同步</span>
            </li>
            <li>
              <CheckIcon size={14} className="hero-trust-icon" />
              <span>无广告无追踪，JSON 数据随时导出</span>
            </li>
          </ul>
        </div>

        {/* Interactive Authentic Product Showcase */}
        <div className="hero-stage">
          <div className="app-window" aria-label="ChopChop 桌面端交互预览">
            <div className="app-titlebar">
              <div className="app-titlebar-left">
                <span className="app-traffic-lights" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <ChopChopIcon size={18} />
                <span className="app-titlebar-brand">ChopChop</span>
              </div>
              <div className="app-titlebar-search" aria-hidden="true">
                <span>搜索任务或清单…</span>
                <kbd>⌘K</kbd>
              </div>
              <div className="app-titlebar-right">
                <span className="app-sync-pill">
                  <i />
                  <span>实时同步</span>
                </span>
                <button
                  type="button"
                  className={`app-bell-indicator${reminderState.status === 'ringing' ? ' is-ringing' : ''}`}
                  onClick={() => {
                    if (reminderState.status !== 'ringing') replayReminder()
                  }}
                  title={reminderState.status === 'ringing' ? '1 条持续提醒待处理' : '点击重播持续提醒'}
                  aria-label="持续提醒状态"
                >
                  <BellIcon size={14} />
                  {reminderState.status === 'ringing' && <span className="app-bell-count tabular">1</span>}
                </button>
              </div>
            </div>

            <div className="app-body">
              <aside className="app-sidebar" aria-label="视图列表预览">
                <div className="app-nav-group">
                  <div className="app-nav-item is-active">
                    <span className="app-nav-dot app-nav-dot--red" />
                    <span>今日</span>
                    <span className="app-nav-badge tabular">{openCount}</span>
                  </div>
                  <div className="app-nav-item">
                    <span className="app-nav-dot app-nav-dot--amber" />
                    <span>未规划</span>
                    <span className="app-nav-badge app-nav-badge--amber tabular">3</span>
                  </div>
                  <div className="app-nav-item">
                    <span className="app-nav-dot app-nav-dot--muted" />
                    <span>全部待办</span>
                    <span className="app-nav-badge tabular">14</span>
                  </div>
                </div>
                <div className="app-nav-divider" />
                <div className="app-nav-label">我的清单</div>
                <div className="app-nav-group">
                  <div className="app-nav-item">
                    <span className="app-nav-hash" style={{ color: 'var(--brand)' }}>#</span>
                    <span>工作推进</span>
                  </div>
                  <div className="app-nav-item">
                    <span className="app-nav-hash" style={{ color: 'var(--azure)' }}>#</span>
                    <span>生活琐事</span>
                  </div>
                  <div className="app-nav-item">
                    <span className="app-nav-hash" style={{ color: 'var(--violet)' }}>#</span>
                    <span>学习打卡</span>
                  </div>
                </div>
              </aside>

              <div className="app-main">
                <div className="app-main-head">
                  <div className="app-main-title-row">
                    <strong>今日</strong>
                    <span className="app-date-chip tabular">还剩 {openCount} 项</span>
                  </div>
                  <div className="app-view-tabs" role="tablist" aria-label="视图模式切换">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={viewMode === 'list'}
                      className={viewMode === 'list' ? 'is-active' : ''}
                      onClick={() => setViewMode('list')}
                    >
                      列表
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={viewMode === 'board'}
                      className={viewMode === 'board' ? 'is-active' : ''}
                      onClick={() => setViewMode('board')}
                    >
                      看板
                    </button>
                  </div>
                </div>

                <form className="app-quick-add" onSubmit={handleQuickAdd}>
                  <input
                    type="text"
                    value={quickInput}
                    onChange={e => setQuickInput(e.target.value)}
                    placeholder="试试输入「明晚8点开周会 高优」回车添加…"
                    aria-label="在预览中快速添加任务"
                  />
                  <button type="submit" disabled={!quickInput.trim()}>
                    添加
                  </button>
                </form>

                {viewMode === 'list' ? (
                  <ul className="app-task-list">
                    {tasks.map(task => (
                      <li key={task.id} className={`app-task-row${task.done ? ' is-done' : ''}`}>
                        <button
                          type="button"
                          className={`app-task-check${task.done ? ' is-checked' : ''}`}
                          onClick={() => toggleTask(task.id)}
                          aria-label={task.done ? `取消完成 ${task.title}` : `完成 ${task.title}`}
                        >
                          {task.done && <CheckIcon size={11} />}
                        </button>
                        <div className="app-task-content">
                          <div className="app-task-title-line">
                            <span className="app-task-title">{task.title}</span>
                            {task.priority === 'high' && !task.done && (
                              <span className="app-chip app-chip--high">高优</span>
                            )}
                          </div>
                          <div className="app-task-meta">
                            <span>
                              <ClockIcon size={11} />
                              {task.meta}
                            </span>
                            {task.recurring && (
                              <span className="app-task-meta-repeat">
                                <RepeatIcon size={11} />
                                {task.recurring}
                              </span>
                            )}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="app-board-grid">
                    {boardColumns.map(col => {
                      const colTasks = tasks.filter(t => t.list === col.label)
                      return (
                        <div key={col.label} className="app-board-col">
                          <div className="app-board-col-head">
                            <span className="app-board-dot" style={{ background: col.accent }} />
                            <span>{col.label}</span>
                            <em className="tabular">{colTasks.length}</em>
                          </div>
                          {colTasks.map(task => (
                            <button
                              key={task.id}
                              type="button"
                              className={`app-board-card${task.done ? ' is-done' : ''}`}
                              onClick={() => toggleTask(task.id)}
                            >
                              <span className="app-board-card-title">{task.title}</span>
                              <span className="app-board-card-meta">{task.meta}</span>
                            </button>
                          ))}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Right Floating Persistent Reminder Drawer */}
              <div className="app-reminder-pane">
                <div className="app-reminder-pane-head">
                  <span className="app-reminder-pane-title">
                    <BellIcon size={13} />
                    持续提醒抽屉
                  </span>
                  <span className="app-reminder-interval tabular">每 5 分钟</span>
                </div>

                {reminderState.status === 'ringing' ? (
                  <div className="app-reminder-card is-active">
                    <div className="app-reminder-pulse-row">
                      <span className="app-pulse-dot" />
                      <span className="tabular">第 {reminderState.count} 次提醒 · 到点未处理</span>
                    </div>
                    <div className="app-reminder-card-title">提交 Q1 产品路线图评审稿</div>
                    <div className="app-reminder-card-sub">
                      点任意操作后，桌面 / 手机 / 网页将立即同步静默
                    </div>
                    <div className="app-reminder-actions">
                      <button
                        type="button"
                        className="rem-btn rem-btn--primary"
                        onClick={() => handleReminderAct('done')}
                      >
                        <CheckIcon size={12} />
                        完成
                      </button>
                      <button
                        type="button"
                        className="rem-btn"
                        onClick={() => handleReminderAct('snooze')}
                      >
                        延后 15 分
                      </button>
                      <button
                        type="button"
                        className="rem-btn rem-btn--muted"
                        onClick={() => handleReminderAct('ack')}
                      >
                        知道了
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="app-reminder-resolved">
                    <div className="app-reminder-resolved-badge">
                      <CheckIcon size={13} />
                      <span>
                        {reminderState.status === 'done'
                          ? '任务已完成，全端同步静默'
                          : reminderState.status === 'snoozed'
                          ? `已延后 ${reminderState.minutes} 分钟后再次提醒`
                          : '已确认收到，本轮提醒已静默'}
                      </span>
                    </div>
                    <div className="app-synced-devices">
                      <span>Windows ✓</span>
                      <span>macOS ✓</span>
                      <span>iOS ✓</span>
                      <span>Web ✓</span>
                    </div>
                    <button type="button" className="app-replay-btn" onClick={replayReminder}>
                      重播持续提醒效果
                    </button>
                  </div>
                )}

                <div className="app-reminder-footnote">
                  窗口关闭仍驻留托盘 · 断网时由本机兜底提醒
                </div>
              </div>
            </div>
          </div>
          <p className="hero-stage-caption">
            上方预览可直接点击勾选任务、切换列表/看板、输入添加任务，或操作右侧「持续提醒抽屉」体验同步静默。
          </p>
        </div>
      </div>
    </section>
  )
}
