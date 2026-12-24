import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  PRIORITY_LABELS,
  dashboardDays,
  isOverdue,
  isTaskActive,
  type DashboardRange,
  type TaskProject,
  type TaskRecord,
  type TaskStatistics
} from '@chopchop/shared'
import CollectionIcon from './CollectionIcon'
import type { TaskSelection } from './taskData'

interface TaskStatsViewProps {
  tasks: TaskRecord[]
  doneTasks: TaskRecord[]
  totalDone: number
  projects: TaskProject[]
  range: DashboardRange
  onSelectProject(projectId: string): void
  onSelectView(selection: TaskSelection): void
}

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function formatDateWithWeekday(isoDate: string): string {
  const parts = isoDate.split('-').map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate
  const d = new Date(parts[0], parts[1] - 1, parts[2])
  const weekday = WEEKDAY_NAMES[d.getDay()] ?? ''
  return `${parts[1]}月${parts[2]}日 ${weekday}`
}

function useAnimatedNumber(target: number, durationMs = 420): number {
  const [display, setDisplay] = useState(target)
  const prevRef = useRef(target)

  useEffect(() => {
    const startVal = prevRef.current
    prevRef.current = target
    if (startVal === target) {
      setDisplay(target)
      return
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(target)
      return
    }
    let raf = 0
    const startAt = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - startAt) / durationMs)
      const eased = 1 - Math.pow(1 - t, 3)
      setDisplay(Math.round(startVal + (target - startVal) * eased))
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, durationMs])

  return display
}

function buildLocalFallbackStats(
  range: DashboardRange,
  tasks: TaskRecord[],
  doneTasks: TaskRecord[],
  totalDone: number
): TaskStatistics {
  const buckets = dashboardDays(range)
  const days = buckets.map(bucket => ({
    date: bucket.date,
    completed: doneTasks.filter(t => t.status === 'done' && t.completedAt != null && t.completedAt >= bucket.from && t.completedAt < bucket.to).length
  }))
  const completed = days.reduce((sum, d) => sum + d.completed, 0)
  const from = buckets[0].from
  const to = buckets[buckets.length - 1].to
  return {
    open: tasks.length,
    inProgress: tasks.filter(t => t.status === 'in_progress').length,
    waiting: tasks.filter(t => t.status === 'waiting').length,
    done: Math.max(totalDone, doneTasks.filter(t => t.status === 'done').length),
    completed,
    abandoned: doneTasks.filter(t => t.status === 'abandoned' && t.completedAt != null && t.completedAt >= from && t.completedAt < to).length,
    cancelled: doneTasks.filter(t => t.status === 'cancelled' && t.completedAt != null && t.completedAt >= from && t.completedAt < to).length,
    days
  }
}

export default function TaskStatsView({
  tasks,
  doneTasks,
  totalDone,
  projects,
  range,
  onSelectProject,
  onSelectView
}: TaskStatsViewProps) {
  const [stats, setStats] = useState<TaskStatistics | null>(null)
  const [loading, setLoading] = useState(true)
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  const loadStats = useCallback(async (targetRange: DashboardRange) => {
    setLoading(true)
    try {
      const data = await window.electronAPI.tasks.statistics(targetRange)
      setStats(data)
    } catch {
      setStats(buildLocalFallbackStats(targetRange, tasks, doneTasks, totalDone))
    } finally {
      setLoading(false)
    }
  }, [tasks, doneTasks, totalDone])

  useEffect(() => {
    setHoveredIdx(null)
    void loadStats(range)
  }, [range, loadStats])

  const resolved = useMemo(
    () => stats ?? buildLocalFallbackStats(range, tasks, doneTasks, totalDone),
    [stats, range, tasks, doneTasks, totalDone]
  )

  const overdueCount = useMemo(() => {
    const now = Date.now()
    return tasks.filter(t => isTaskActive(t) && isOverdue(t, now)).length
  }, [tasks])

  const streakDays = useMemo(() => {
    const days = resolved.days
    if (!days.length) return 0
    let streak = 0
    // Allow today to be 0 if yesterday had completions (streak still alive today)
    const startIdx = days[days.length - 1].completed > 0 ? days.length - 1 : days.length - 2
    for (let i = startIdx; i >= 0; i -= 1) {
      if (days[i].completed > 0) streak += 1
      else break
    }
    return streak
  }, [resolved.days])

  const priorityCounts = useMemo(() => {
    const counts = { high: 0, medium: 0, low: 0 }
    for (const t of tasks) counts[t.priority] += 1
    return counts
  }, [tasks])

  const projectDistribution = useMemo(() => {
    const activeProjects = projects.filter(p => !p.archivedAt)
    const projMap = new Map(activeProjects.map(p => [p.id, p]))
    const counts = new Map<string, number>()
    for (const t of tasks) {
      if (t.projectId && !projMap.has(t.projectId)) continue
      const key = t.projectId ?? '__inbox__'
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    const defaultProj = activeProjects.find(p => p.isDefault)
    return Array.from(counts.entries())
      .map(([id, count]) => {
        const proj = id === '__inbox__' ? defaultProj : projMap.get(id)
        return {
          id: proj?.id ?? id,
          project: proj ?? null,
          name: proj?.name ?? '默认清单',
          count
        }
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 7)
  }, [tasks, projects])

  const maxDayCount = useMemo(
    () => Math.max(1, ...resolved.days.map(d => d.completed)),
    [resolved.days]
  )

  const animOpen = useAnimatedNumber(resolved.open)
  const animOverdue = useAnimatedNumber(overdueCount)
  const animCompleted = useAnimatedNumber(resolved.completed)
  const animDone = useAnimatedNumber(resolved.done)

  const hoveredDay = hoveredIdx !== null ? resolved.days[hoveredIdx] : null

  return (
    <div className="tasks-stats-view" aria-busy={loading}>
      <div className="tasks-stats-kpis">
        <button type="button" className="tasks-stats-kpi" onClick={() => onSelectView('all')}>
          <span className="tasks-stats-kpi-value is-accent">{animOpen}</span>
          <span className="tasks-stats-kpi-label">进行中待办</span>
        </button>
        <button type="button" className="tasks-stats-kpi" onClick={() => onSelectView('overdue')}>
          <span className={`tasks-stats-kpi-value${overdueCount > 0 ? ' is-danger' : ''}`}>{animOverdue}</span>
          <span className="tasks-stats-kpi-label">已逾期任务</span>
        </button>
        <button type="button" className="tasks-stats-kpi" onClick={() => onSelectView('done')}>
          <span className="tasks-stats-kpi-value is-success">{animCompleted}</span>
          <span className="tasks-stats-kpi-label">近 {range} 天完成</span>
        </button>
        <button type="button" className="tasks-stats-kpi" onClick={() => onSelectView('done')}>
          <span className="tasks-stats-kpi-value">{animDone}</span>
          <span className="tasks-stats-kpi-label">累计已完成</span>
        </button>
      </div>

      <section className="tasks-stats-card" aria-label={`近 ${range} 天每日完成趋势`}>
        <header className="tasks-stats-card-head">
          <div className="tasks-stats-card-title-row">
            <h2>近 {range} 天每日完成趋势</h2>
            {streakDays > 0 && (
              <span className="tasks-stats-streak" title={`最近连续 ${streakDays} 天都有完成任务`}>
                连续打卡 {streakDays} 天
              </span>
            )}
          </div>
          <span className="tasks-stats-card-sub">
            {hoveredDay
              ? `${formatDateWithWeekday(hoveredDay.date)} · 完成 ${hoveredDay.completed} 项`
              : `共完成 ${resolved.completed} 项 · 日均 ${(resolved.completed / range).toFixed(1)} 项${resolved.abandoned ? ` · 放弃 ${resolved.abandoned}` : ''}${resolved.cancelled ? ` · 取消 ${resolved.cancelled}` : ''}`}
          </span>
        </header>
        <div
          key={`chart-${range}`}
          className="tasks-stats-chart"
          role="group"
          aria-label={`近 ${range} 天完成柱状图`}
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {resolved.days.map((day, idx) => {
            const pct = (day.completed / maxDayCount) * 100
            const showLabel = range === 7 || idx % 5 === 0 || idx === resolved.days.length - 1
            const active = hoveredIdx === idx
            const delayMs = Math.min(idx * (range === 7 ? 38 : 14), 380)
            const edgeSpan = range === 30 ? 3 : 1
            const tooltipAlign =
              idx < edgeSpan ? 'left' : idx >= resolved.days.length - edgeSpan ? 'right' : 'center'
            return (
              <div
                key={day.date}
                tabIndex={0}
                className={`tasks-stats-bar-col${active ? ' is-active' : ''}`}
                aria-label={`${formatDateWithWeekday(day.date)}，完成 ${day.completed} 项`}
                onMouseEnter={() => setHoveredIdx(idx)}
                onFocus={() => setHoveredIdx(idx)}
                onBlur={() => setHoveredIdx(current => (current === idx ? null : current))}
              >
                {active && (
                  <div className="tasks-stats-tooltip" role="tooltip" data-align={tooltipAlign}>
                    <span className="tasks-stats-tooltip-date">{formatDateWithWeekday(day.date)}</span>
                    <strong>{day.completed} 项</strong>
                  </div>
                )}
                <div className="tasks-stats-bar-track">
                  {day.completed > 0 && range === 7 && (
                    <span className="tasks-stats-bar-num">{day.completed}</span>
                  )}
                  <div
                    className={`tasks-stats-bar-fill${day.completed > 0 ? ' is-filled' : ''}`}
                    style={{
                      height: `${Math.max(day.completed > 0 ? 10 : 3, pct)}%`,
                      animationDelay: `${delayMs}ms`
                    }}
                  />
                </div>
                <span className="tasks-stats-bar-label">
                  {showLabel ? day.date.slice(5).replace('-', '/') : ''}
                </span>
              </div>
            )
          })}
        </div>
      </section>

      {resolved.habits && resolved.habits.length > 0 && (
        <section className="tasks-stats-card tasks-stats-habits-card" aria-label="习惯打卡与达成率">
          <header className="tasks-stats-card-head">
            <h2>习惯打卡与达成率</h2>
            <span className="tasks-stats-card-sub">
              近 {range} 天 · {resolved.habits.length} 项习惯
              {resolved.missed ? ` · 未完成 ${resolved.missed} 次` : ''}
            </span>
          </header>
          <div className="tasks-stats-habits-list">
            {resolved.habits.map(habit => (
              <div key={habit.seriesId} className="tasks-stats-habit-row">
                <div className="tasks-stats-habit-head">
                  <span className="tasks-stats-habit-title">{habit.title}</span>
                  <div className="tasks-stats-habit-meta">
                    {habit.streak > 0 && (
                      <span className="tasks-stats-habit-streak">连续 {habit.streak} 天</span>
                    )}
                    <span className="tasks-stats-habit-ratio">
                      {habit.completed}/{habit.total} · <strong>{habit.rate}%</strong>
                    </span>
                  </div>
                </div>
                <div className="tasks-stats-habit-dots" role="list" aria-label={`${habit.title} 近 ${range} 天打卡记录`}>
                  {habit.days.map(d => {
                    const statusText =
                      d.status === 'done'
                        ? '已完成'
                        : d.status === 'missed'
                          ? '已错过'
                          : d.status === 'abandoned'
                            ? '已放弃'
                            : d.status === 'cancelled'
                              ? '已取消（不计分母）'
                              : d.status === 'open'
                                ? '进行中'
                                : '无安排'
                    return (
                      <span
                        key={d.date}
                        role="listitem"
                        className={`tasks-stats-habit-dot is-${d.status}`}
                        title={`${formatDateWithWeekday(d.date)} · ${statusText}`}
                      />
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="tasks-stats-grid">
        <section className="tasks-stats-card" aria-label="待办优先级分布">
          <header className="tasks-stats-card-head">
            <h2>待办优先级结构</h2>
            <span className="tasks-stats-card-sub">{tasks.length} 项未完成</span>
          </header>
          <div className="tasks-stats-dist-list">
            {(['high', 'medium', 'low'] as const).map(p => {
              const count = priorityCounts[p]
              const ratio = tasks.length > 0 ? Math.round((count / tasks.length) * 100) : 0
              return (
                <div key={p} className="tasks-stats-dist-row">
                  <span className="tasks-stats-dist-name">
                    <span className="tasks-priority-dot" data-priority={p} />
                    {PRIORITY_LABELS[p]}优先级
                  </span>
                  <div className="tasks-stats-dist-track">
                    <div
                      className={`tasks-stats-dist-fill priority-${p}`}
                      style={{ width: `${tasks.length > 0 ? (count / tasks.length) * 100 : 0}%` }}
                    />
                  </div>
                  <span className="tasks-stats-dist-count">{count} <small>({ratio}%)</small></span>
                </div>
              )
            })}
          </div>
        </section>

        <section className="tasks-stats-card" aria-label="待办清单分布">
          <header className="tasks-stats-card-head">
            <h2>各清单待办分布</h2>
            <span className="tasks-stats-card-sub">点击可跳转至对应清单</span>
          </header>
          {projectDistribution.length === 0 ? (
            <p className="tasks-stats-empty">当前没有进行中的待办任务</p>
          ) : (
            <div className="tasks-stats-dist-list">
              {projectDistribution.map(item => {
                const ratio = tasks.length > 0 ? (item.count / tasks.length) * 100 : 0
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="tasks-stats-dist-row is-clickable"
                    disabled={!item.project}
                    onClick={() => item.project && onSelectProject(item.project.id)}
                  >
                    <span className="tasks-stats-dist-name">
                      <CollectionIcon
                        icon={item.project?.icon}
                        color={item.project?.color}
                        fallback={item.project?.isDefault ? 'inbox' : 'list'}
                        size={14}
                      />
                      <span className="tasks-stats-dist-truncate">{item.name}</span>
                    </span>
                    <div className="tasks-stats-dist-track">
                      <div className="tasks-stats-dist-fill is-project" style={{ width: `${ratio}%` }} />
                    </div>
                    <span className="tasks-stats-dist-count">{item.count}</span>
                  </button>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
