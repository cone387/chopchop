import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  PRIORITY_LABELS,
  dashboardDays,
  isOverdue,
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

function buildLocalFallbackStats(
  range: DashboardRange,
  tasks: TaskRecord[],
  doneTasks: TaskRecord[],
  totalDone: number
): TaskStatistics {
  const buckets = dashboardDays(range)
  const days = buckets.map(bucket => ({
    date: bucket.date,
    completed: doneTasks.filter(t => t.completedAt != null && t.completedAt >= bucket.from && t.completedAt < bucket.to).length
  }))
  const completed = days.reduce((sum, d) => sum + d.completed, 0)
  return {
    open: tasks.length,
    done: Math.max(totalDone, doneTasks.length),
    completed,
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
    void loadStats(range)
  }, [range, loadStats])

  const resolved = useMemo(
    () => stats ?? buildLocalFallbackStats(range, tasks, doneTasks, totalDone),
    [stats, range, tasks, doneTasks, totalDone]
  )

  const overdueCount = useMemo(() => {
    const now = Date.now()
    return tasks.filter(t => t.status === 'open' && isOverdue(t, now)).length
  }, [tasks])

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

  return (
    <div className="tasks-stats-view" aria-busy={loading}>
      <div className="tasks-stats-kpis">
        <button type="button" className="tasks-stats-kpi" onClick={() => onSelectView('all')}>
          <span className="tasks-stats-kpi-value is-accent">{resolved.open}</span>
          <span className="tasks-stats-kpi-label">进行中待办</span>
        </button>
        <button type="button" className="tasks-stats-kpi" onClick={() => onSelectView('overdue')}>
          <span className={`tasks-stats-kpi-value${overdueCount > 0 ? ' is-danger' : ''}`}>{overdueCount}</span>
          <span className="tasks-stats-kpi-label">已逾期任务</span>
        </button>
        <button type="button" className="tasks-stats-kpi" onClick={() => onSelectView('done')}>
          <span className="tasks-stats-kpi-value is-success">{resolved.completed}</span>
          <span className="tasks-stats-kpi-label">近 {range} 天完成</span>
        </button>
        <button type="button" className="tasks-stats-kpi" onClick={() => onSelectView('done')}>
          <span className="tasks-stats-kpi-value">{resolved.done}</span>
          <span className="tasks-stats-kpi-label">累计已完成</span>
        </button>
      </div>

      <section className="tasks-stats-card" aria-label={`近 ${range} 天每日完成趋势`}>
        <header className="tasks-stats-card-head">
          <h2>近 {range} 天每日完成趋势</h2>
          <span className="tasks-stats-card-sub">
            共完成 {resolved.completed} 项 · 日均 {(resolved.completed / range).toFixed(1)} 项
          </span>
        </header>
        <div className="tasks-stats-chart" role="img" aria-label={`近 ${range} 天完成柱状图`}>
          {resolved.days.map((day, idx) => {
            const pct = (day.completed / maxDayCount) * 100
            const showLabel = range === 7 || idx % 5 === 0 || idx === resolved.days.length - 1
            return (
              <div
                key={day.date}
                className="tasks-stats-bar-col"
                title={`${day.date}：完成 ${day.completed} 项`}
              >
                <div className="tasks-stats-bar-track">
                  {day.completed > 0 && range === 7 && (
                    <span className="tasks-stats-bar-num">{day.completed}</span>
                  )}
                  <div
                    className={`tasks-stats-bar-fill${day.completed > 0 ? ' is-filled' : ''}`}
                    style={{ height: `${Math.max(day.completed > 0 ? 10 : 3, pct)}%` }}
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
