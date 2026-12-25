import { useCallback, useEffect, useRef, useState } from 'react'
import type { PersistentReminder, PersistentReminderAction, PersistentReminderStatus } from '@chopchop/shared'
import { chopchopClient } from '../api/client'
import { playTaskCompleteSound } from '../utils/sound'
import { useModalFocusTrap } from './common/useModalFocusTrap'
import ThemedSelect from './common/ThemedSelect'

interface Props {
  open: boolean
  reminders: PersistentReminder[]
  defaultSnoozeMinutes: number
  onClose(): void
  onAct(id: string, revision: number, action: PersistentReminderAction, minutes?: number): Promise<void>
  onAckAll(): Promise<void>
  onOpenTask(taskId: string): void
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function formatHistoryTime(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diffDays = Math.round((startToday - startDay) / 86_400_000)
  const hm = formatTime(ts)
  if (diffDays === 0) return `今天 ${hm}`
  if (diffDays === 1) return `昨天 ${hm}`
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`
}

function statusMeta(status: PersistentReminderStatus): { label: string; tone: 'done' | 'acked' | 'muted' } {
  switch (status) {
    case 'done': return { label: '已完成', tone: 'done' }
    case 'acked': return { label: '已知道', tone: 'acked' }
    default: return { label: '已关闭', tone: 'muted' }
  }
}

export default function ReminderDrawer({
  open,
  reminders,
  defaultSnoozeMinutes,
  onClose,
  onAct,
  onAckAll,
  onOpenTask
}: Props) {
  const [tab, setTab] = useState<'active' | 'history'>('active')
  const [history, setHistory] = useState<PersistentReminder[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [exiting, setExiting] = useState<Record<string, 'done' | 'dismiss'>>({})
  const [ackAllBusy, setAckAllBusy] = useState(false)
  const drawerRef = useRef<HTMLElement>(null)
  useModalFocusTrap(drawerRef, open)

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true)
    setHistoryError('')
    try {
      const res = await chopchopClient.listReminderHistory(60)
      setHistory(res.reminders)
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : '加载历史通知失败')
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    if (tab === 'history') void loadHistory()
  }, [open, tab, loadHistory])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const pending = reminders.filter(r => r.status === 'pending')
  const snoozed = reminders.filter(r => r.status === 'snoozed')

  const runAction = async (r: PersistentReminder, action: PersistentReminderAction, minutes?: number) => {
    setBusyId(r.id)
    const shouldAnimate = action === 'done' || action === 'ack' || action === 'snooze'
    if (action === 'done') playTaskCompleteSound()
    if (shouldAnimate) {
      setExiting(prev => ({ ...prev, [r.id]: action === 'done' ? 'done' : 'dismiss' }))
      const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (!reduced) await new Promise(resolve => window.setTimeout(resolve, 260))
    }
    try {
      await onAct(r.id, r.revision, action, minutes)
    } catch {
      // Error notice and resync are handled by onAct; keep UI interactive.
    } finally {
      if (shouldAnimate) {
        setExiting(prev => {
          if (!(r.id in prev)) return prev
          const next = { ...prev }
          delete next[r.id]
          return next
        })
      }
      setBusyId(null)
    }
  }

  const handleAckAll = async () => {
    setAckAllBusy(true)
    try {
      await onAckAll()
    } finally {
      setAckAllBusy(false)
    }
  }

  const renderCard = (r: PersistentReminder) => (
    <div key={r.id} className="cc-drawer-card" data-status={r.status} data-exiting={exiting[r.id]}>
      <div className="cc-drawer-card-main">
        <button
          type="button"
          className="cc-drawer-card-info"
          onClick={() => {
            onOpenTask(r.taskId)
            onClose()
          }}
        >
          <div className="cc-drawer-card-title">
            {r.title}
            {r.subtitle ? <span className="cc-reminder-sub"> · {r.subtitle}</span> : null}
          </div>
        </button>
        <div className="cc-drawer-card-meta-row">
          <div className="cc-drawer-card-meta">
            <span className={`cc-reminder-dot${r.status === 'pending' ? ' pulsing' : ''}`} aria-hidden="true" />
            <span>
              {r.status === 'snoozed'
                ? `已延后至 ${formatTime(r.nextNotifyAt)}`
                : `已提醒 ${Math.max(1, r.notifyCount)} 次`}
            </span>
          </div>
          <ThemedSelect
            className="cc-rem-interval-select"
            size="sm"
            ariaLabel="调整重复提醒间隔"
            disabled={busyId === r.id}
            value={String(r.intervalMinutes)}
            options={[3, 5, 10, 15, 30, 60].map(m => ({ value: String(m), label: `每 ${m} 分` }))}
            onChange={val => void runAction(r, 'interval', Number(val))}
          />
        </div>
      </div>
      <div className="cc-drawer-card-actions">
        <button
          type="button"
          className="cc-rem-btn primary"
          disabled={busyId === r.id}
          onClick={() => void runAction(r, 'done')}
        >
          完成
        </button>
        <button
          type="button"
          className="cc-rem-btn"
          disabled={busyId === r.id}
          onClick={() => void runAction(r, 'snooze', defaultSnoozeMinutes)}
        >
          延后 {defaultSnoozeMinutes} 分
        </button>
        <button
          type="button"
          className="cc-rem-btn"
          disabled={busyId === r.id}
          onClick={() => void runAction(r, 'snooze', 60)}
          title="延后 1 小时"
        >
          1 小时
        </button>
        <button
          type="button"
          className="cc-rem-btn ghost cc-rem-btn-ack"
          disabled={busyId === r.id}
          onClick={() => void runAction(r, 'ack')}
        >
          知道了
        </button>
      </div>
    </div>
  )

  const renderHistoryCard = (r: PersistentReminder) => {
    const meta = statusMeta(r.status)
    const timeLabel = formatHistoryTime(r.resolvedAt ?? r.updatedAt)
    return (
      <button
        key={r.id}
        type="button"
        className="cc-drawer-card cc-drawer-history-card"
        onClick={() => {
          onOpenTask(r.taskId)
          onClose()
        }}
      >
        <div className="cc-drawer-history-head">
          <div className="cc-drawer-card-title">
            {r.title}
            {r.subtitle ? <span className="cc-reminder-sub"> · {r.subtitle}</span> : null}
          </div>
          <span className={`cc-history-status cc-history-status-${meta.tone}`}>{meta.label}</span>
        </div>
        <div className="cc-drawer-card-meta">
          <span>{timeLabel}</span>
          {r.notifyCount > 0 && <span> · 提醒 {r.notifyCount} 次</span>}
        </div>
      </button>
    )
  }

  return (
    <div className="cc-drawer-backdrop" role="dialog" aria-modal="true" aria-label="提醒中心" onClick={onClose}>
      <aside ref={drawerRef} className="cc-drawer" onClick={e => e.stopPropagation()}>
        <header className="cc-drawer-head">
          <div className="cc-drawer-title">
            <h3>提醒中心</h3>
          </div>
          <div className="cc-drawer-head-actions">
            {tab === 'active' && reminders.length > 0 && (
              <button
                type="button"
                className="cc-rem-btn ghost"
                disabled={ackAllBusy}
                onClick={() => void handleAckAll()}
              >
                {ackAllBusy ? '处理中…' : '全部知道了'}
              </button>
            )}
            <button type="button" className="cc-drawer-close" aria-label="关闭提醒抽屉" onClick={onClose}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </header>

        <div className="cc-drawer-tabs" role="tablist" aria-label="通知分类">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'active'}
            className={`cc-drawer-tab${tab === 'active' ? ' active' : ''}`}
            onClick={() => setTab('active')}
          >
            待处理
            {reminders.length > 0 && <span className="cc-drawer-tab-count">{reminders.length}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            className={`cc-drawer-tab${tab === 'history' ? ' active' : ''}`}
            onClick={() => setTab('history')}
          >
            历史通知
          </button>
        </div>

        <div className="cc-drawer-body">
          {tab === 'active' ? (
            reminders.length === 0 ? (
              <div className="cc-drawer-empty">
                <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                  <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                </svg>
                <strong>当前没有待处理提醒</strong>
                <p>到期的任务提醒会在这里持续守候，处理完即归零。</p>
                <button type="button" className="cc-rem-btn" onClick={() => setTab('history')}>
                  查看历史通知
                </button>
              </div>
            ) : (
              <>
                {pending.length > 0 && (
                  <div className="cc-drawer-section">
                    {snoozed.length > 0 && (
                      <div className="cc-drawer-section-label">
                        <span className="cc-reminder-dot pulsing" />
                        正在提醒（{pending.length}）
                      </div>
                    )}
                    <div className="cc-drawer-list">{pending.map(renderCard)}</div>
                  </div>
                )}
                {snoozed.length > 0 && (
                  <div className="cc-drawer-section">
                    <div className="cc-drawer-section-label">
                      <span className="cc-reminder-dot" />
                      已延后（{snoozed.length}）
                    </div>
                    <div className="cc-drawer-list">{snoozed.map(renderCard)}</div>
                  </div>
                )}
              </>
            )
          ) : historyLoading && history.length === 0 ? (
            <div className="cc-drawer-empty">
              <p>正在加载历史通知…</p>
            </div>
          ) : historyError ? (
            <div className="cc-drawer-empty">
              <p>{historyError}</p>
              <button type="button" className="cc-rem-btn" onClick={() => void loadHistory()}>重试</button>
            </div>
          ) : history.length === 0 ? (
            <div className="cc-drawer-empty">
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
              <strong>暂无历史通知记录</strong>
              <p>处理过的提醒（已完成、已知道或已关闭）会保留在这里方便回溯。</p>
            </div>
          ) : (
            <div className="cc-drawer-list">{history.map(renderHistoryCard)}</div>
          )}
        </div>
      </aside>
    </div>
  )
}
