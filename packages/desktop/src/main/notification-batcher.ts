/**
 * Coalesces bursts of OS notifications instead of dropping them.
 *
 * The first notification in a quiet period is shown immediately. Anything arriving within `windowMs` afterwards is
 * buffered and delivered as a single summary notification when the window ends, so no reminder is ever lost while
 * the user still isn't spammed with a wall of toasts.
 */

export interface ReminderNotificationPayload {
  title: string
  body: string
  taskId?: string
}

export interface BatchedNotification {
  title: string
  body: string
  /** Task to focus on click. Only set when the notification is about a single task. */
  taskId?: string
  /** True when several reminders were merged; clicking should open the reminder center. */
  summary: boolean
}

export interface NotificationBatcherOptions {
  windowMs?: number
  show: (notification: BatchedNotification) => void
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

export class NotificationBatcher {
  private readonly windowMs: number
  private readonly show: (n: BatchedNotification) => void
  private readonly now: () => number
  private readonly setTimer: (fn: () => void, ms: number) => unknown
  private readonly clearTimer: (handle: unknown) => void
  private lastShownAt = Number.NEGATIVE_INFINITY
  private buffer: ReminderNotificationPayload[] = []
  private timer: unknown = null

  constructor(options: NotificationBatcherOptions) {
    this.windowMs = options.windowMs ?? 3000
    this.show = options.show
    this.now = options.now ?? (() => Date.now())
    this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
    this.clearTimer = options.clearTimer ?? (h => clearTimeout(h as ReturnType<typeof setTimeout>))
  }

  push(payload: ReminderNotificationPayload) {
    const now = this.now()
    if (this.timer === null && now - this.lastShownAt >= this.windowMs) {
      this.lastShownAt = now
      this.show({ title: payload.title, body: payload.body, taskId: payload.taskId, summary: false })
      return
    }
    // Same task re-notified inside the window: keep only the latest copy.
    if (payload.taskId) this.buffer = this.buffer.filter(p => p.taskId !== payload.taskId)
    this.buffer.push(payload)
    if (this.timer === null) {
      const wait = Math.max(0, this.windowMs - (now - this.lastShownAt))
      this.timer = this.setTimer(() => this.flush(), wait)
    }
  }

  /** Deliver anything buffered right now. */
  flush() {
    if (this.timer !== null) {
      this.clearTimer(this.timer)
      this.timer = null
    }
    const items = this.buffer
    this.buffer = []
    if (!items.length) return
    this.lastShownAt = this.now()
    if (items.length === 1) {
      const [only] = items
      this.show({ title: only.title, body: only.body, taskId: only.taskId, summary: false })
      return
    }
    const lines = items.slice(0, 3).map(p => `• ${p.body}`)
    if (items.length > 3) lines.push(`…另有 ${items.length - 3} 条`)
    this.show({
      title: `ChopChop · ${items.length} 条新提醒`,
      body: lines.join('\n'),
      summary: true
    })
  }

  dispose() {
    if (this.timer !== null) this.clearTimer(this.timer)
    this.timer = null
    this.buffer = []
  }
}
