import { useEffect, useState } from 'react'
import type { PersistentReminder, PersistentReminderAction } from '@chopchop/shared'
import { playTaskCompleteSound } from '../utils/sound'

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

export default function ReminderDrawer({
  open,
  reminders,
  defaultSnoozeMinutes,
  onClose,
  onAct,
  onAckAll,
  onOpenTask
}: Props) {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [exiting, setExiting] = useState<Record<string, 'done' | 'dismiss'>>({})
  const [ackAllBusy, setAckAllBusy] = useState(false)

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
    } catch (err) {
      if (shouldAnimate) {
        setExiting(prev => {
          const next = { ...prev }
          delete next[r.id]
          return next
        })
      }
      throw err
    } finally {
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
    <div key={r.id} className="cc-drawer-card" data-exiting={exiting[r.id]}>
      <div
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
        <div className="cc-drawer-card-meta">
          {r.status === 'snoozed'
            ? `已延后至 ${formatTime(r.nextNotifyAt)}`
            : `已提醒 ${Math.max(1, r.notifyCount)} 次 · 每 ${r.intervalMinutes} 分钟`}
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
          延后{defaultSnoozeMinutes}分
        </button>
        <button
          type="button"
          className="cc-rem-btn"
          disabled={busyId === r.id}
          onClick={() => void runAction(r, 'snooze', 60)}
        >
          延后1小时
        </button>
        <button
          type="button"
          className="cc-rem-btn ghost"
          disabled={busyId === r.id}
          onClick={() => void runAction(r, 'ack')}
        >
          知道了
        </button>
        <select
          className="cc-rem-interval-select"
          aria-label="调整重复提醒间隔"
          title="调整该提醒的重复间隔"
          disabled={busyId === r.id}
          value={r.intervalMinutes}
          onChange={e => void runAction(r, 'interval', Number(e.target.value))}
        >
          {[3, 5, 10, 15, 30, 60].map(m => (
            <option key={m} value={m}>每 {m} 分</option>
          ))}
        </select>
      </div>
    </div>
  )

  return (
    <div className="cc-drawer-backdrop" role="dialog" aria-modal="true" aria-label="提醒中心" onClick={onClose}>
      <aside className="cc-drawer" onClick={e => e.stopPropagation()}>
        <header className="cc-drawer-head">
          <div className="cc-drawer-title">
            <h3>提醒中心</h3>
            {pending.length > 0 && <span className="cc-drawer-count">{pending.length}</span>}
          </div>
          <div className="cc-drawer-head-actions">
            {reminders.length > 0 && (
              <button
                type="button"
                className="cc-top-btn"
                disabled={ackAllBusy}
                onClick={() => void handleAckAll()}
              >
                {ackAllBusy ? '处理中…' : '全部知道了'}
              </button>
            )}
            <button type="button" className="cc-drawer-close" aria-label="关闭提醒抽屉" onClick={onClose}>
              ✕
            </button>
          </div>
        </header>

        <div className="cc-drawer-body">
          {reminders.length === 0 ? (
            <div className="cc-drawer-empty">
              <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              </svg>
              <strong>当前没有待处理提醒</strong>
              <p>到期的任务提醒会在这里持续守候，处理完即归零。</p>
            </div>
          ) : (
            <>
              {pending.length > 0 && (
                <div className="cc-drawer-section">
                  <div className="cc-drawer-section-label">
                    <span className="cc-reminder-dot pulsing" />
                    待处理（{pending.length}）
                  </div>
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
          )}
        </div>
      </aside>
    </div>
  )
}
