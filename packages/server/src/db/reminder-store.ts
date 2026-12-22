import type { Pool } from 'pg'
import { randomUUID } from 'node:crypto'
import {
  validateReminderIntervalMinutes,
  validateSnoozeMinutes,
  type PersistentReminder,
  type PersistentReminderActionInput,
  type PersistentReminderStatus,
  type PushDeviceRegistration,
  type TaskPriority
} from '@chopchop/shared'
import type { ClaimedReminder } from './task-store.js'

interface RawReminderRow {
  user_id: string
  id: string
  task_id: string
  checklist_item_id: string | null
  title: string
  subtitle: string | null
  priority: string
  due_at: string | number | null
  reminder_at: string | number
  status: string
  interval_minutes: number
  next_notify_at: string | number
  last_notified_at: string | number | null
  notify_count: number
  revision: number
  created_at: string | number
  updated_at: string | number
  resolved_at: string | number | null
}

function rowToReminder(r: RawReminderRow): PersistentReminder {
  return {
    id: r.id,
    userId: r.user_id,
    taskId: r.task_id,
    checklistItemId: r.checklist_item_id,
    title: r.title,
    subtitle: r.subtitle,
    priority: r.priority as TaskPriority,
    dueAt: r.due_at != null ? Number(r.due_at) : null,
    reminderAt: Number(r.reminder_at),
    status: r.status as PersistentReminderStatus,
    intervalMinutes: Number(r.interval_minutes),
    nextNotifyAt: Number(r.next_notify_at),
    lastNotifiedAt: r.last_notified_at != null ? Number(r.last_notified_at) : null,
    notifyCount: Number(r.notify_count),
    revision: Number(r.revision),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    resolvedAt: r.resolved_at != null ? Number(r.resolved_at) : null
  }
}

export class PostgresReminderStore {
  constructor(
    private readonly pool: Pool,
    private readonly defaultIntervalMinutes: number
  ) {}

  async getUserSettings(userId: string): Promise<{ defaultReminderIntervalMinutes: number; uiPreferences?: string; uiLayoutOrder?: string; uiViewConfig?: string }> {
    const res = await this.pool.query<{ settings_json: string }>(
      `SELECT settings_json FROM user_ui_settings WHERE user_id = $1`,
      [userId]
    )
    const fallback = { defaultReminderIntervalMinutes: this.defaultIntervalMinutes }
    if (!res.rows[0]?.settings_json) return fallback
    try {
      const parsed = JSON.parse(res.rows[0].settings_json) as Record<string, unknown>
      const interval = Number(parsed.defaultReminderIntervalMinutes)
      return {
        defaultReminderIntervalMinutes: Number.isSafeInteger(interval) && interval >= 1 && interval <= 1440 ? interval : this.defaultIntervalMinutes,
        ...(typeof parsed.uiPreferences === 'string' ? { uiPreferences: parsed.uiPreferences } : {}),
        ...(typeof parsed.uiLayoutOrder === 'string' ? { uiLayoutOrder: parsed.uiLayoutOrder } : {}),
        ...(typeof parsed.uiViewConfig === 'string' ? { uiViewConfig: parsed.uiViewConfig } : {})
      }
    } catch {
      return fallback
    }
  }

  async updateUserSettings(
    userId: string,
    patch: { defaultReminderIntervalMinutes?: number; uiPreferences?: string; uiLayoutOrder?: string; uiViewConfig?: string },
    now = Date.now()
  ): Promise<{ defaultReminderIntervalMinutes: number; uiPreferences?: string; uiLayoutOrder?: string; uiViewConfig?: string }> {
    const current = await this.getUserSettings(userId)
    const next = {
      ...current,
      ...(patch.defaultReminderIntervalMinutes !== undefined
        ? { defaultReminderIntervalMinutes: validateReminderIntervalMinutes(patch.defaultReminderIntervalMinutes) }
        : {}),
      ...(patch.uiPreferences !== undefined ? { uiPreferences: patch.uiPreferences } : {}),
      ...(patch.uiLayoutOrder !== undefined ? { uiLayoutOrder: patch.uiLayoutOrder } : {}),
      ...(patch.uiViewConfig !== undefined ? { uiViewConfig: patch.uiViewConfig } : {})
    }
    await this.pool.query(
      `INSERT INTO user_ui_settings (user_id, settings_json, updated_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET settings_json = EXCLUDED.settings_json, updated_at = EXCLUDED.updated_at`,
      [userId, JSON.stringify(next), now]
    )
    return next
  }

  async createFromClaimed(userId: string, entries: ClaimedReminder[], now = Date.now()): Promise<PersistentReminder[]> {
    const userSettings = await this.getUserSettings(userId)
    const interval = userSettings.defaultReminderIntervalMinutes
    const created: PersistentReminder[] = []
    for (const entry of entries) {
      const id = randomUUID()
      const res = await this.pool.query<RawReminderRow>(
        `INSERT INTO persistent_reminders (
          user_id, id, task_id, checklist_item_id, title, subtitle, priority,
          due_at, reminder_at, status, interval_minutes, next_notify_at,
          last_notified_at, notify_count, revision, created_at, updated_at, resolved_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9, 'pending', $10, $11,
          NULL, 0, 1, $11, $11, NULL
        ) RETURNING *`,
        [
          userId,
          id,
          entry.task.id,
          entry.itemId ?? null,
          entry.task.title,
          entry.itemTitle ?? null,
          entry.task.priority,
          entry.task.dueAt,
          entry.reminderAt,
          interval,
          now
        ]
      )
      created.push(rowToReminder(res.rows[0]))
    }
    return created
  }

  async listActive(userId: string, limit = 50): Promise<PersistentReminder[]> {
    const res = await this.pool.query<RawReminderRow>(
      `SELECT * FROM persistent_reminders
       WHERE user_id = $1 AND status IN ('pending', 'snoozed')
       ORDER BY reminder_at DESC, created_at DESC
       LIMIT $2`,
      [userId, Math.max(1, Math.min(200, limit))]
    )
    return res.rows.map(rowToReminder)
  }

  async listHistory(userId: string, limit = 60): Promise<PersistentReminder[]> {
    const res = await this.pool.query<RawReminderRow>(
      `SELECT * FROM persistent_reminders
       WHERE user_id = $1 AND status NOT IN ('pending', 'snoozed')
       ORDER BY COALESCE(resolved_at, updated_at) DESC, created_at DESC
       LIMIT $2`,
      [userId, Math.max(1, Math.min(200, limit))]
    )
    return res.rows.map(rowToReminder)
  }

  async ackAll(userId: string, now = Date.now()): Promise<number> {
    const res = await this.pool.query(
      `UPDATE persistent_reminders
       SET status = 'acked', resolved_at = $2, updated_at = $2, revision = revision + 1
       WHERE user_id = $1 AND status IN ('pending', 'snoozed')`,
      [userId, now]
    )
    return res.rowCount ?? 0
  }

  async listPendingAlertCount(userId: string, now = Date.now()): Promise<number> {
    const res = await this.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM persistent_reminders
       WHERE user_id = $1 AND (status = 'pending' OR (status = 'snoozed' AND next_notify_at <= $2))`,
      [userId, now]
    )
    return Number(res.rows[0]?.count ?? 0)
  }

  async listUsersWithActiveReminders(): Promise<string[]> {
    const res = await this.pool.query<{ user_id: string }>(
      `SELECT DISTINCT user_id FROM persistent_reminders WHERE status IN ('pending', 'snoozed')`
    )
    return res.rows.map(r => r.user_id)
  }

  async listUsersWithDueNotifications(now = Date.now()): Promise<string[]> {
    const res = await this.pool.query<{ user_id: string }>(
      `SELECT DISTINCT user_id FROM persistent_reminders WHERE status IN ('pending', 'snoozed') AND next_notify_at <= $1`,
      [now]
    )
    return res.rows.map(r => r.user_id)
  }

  async claimDueNotifications(userId: string, now = Date.now()): Promise<PersistentReminder[]> {
    const res = await this.pool.query<RawReminderRow>(
      `UPDATE persistent_reminders
       SET status = 'pending',
           last_notified_at = $2,
           notify_count = notify_count + 1,
           next_notify_at = $2 + (interval_minutes * 60000),
           updated_at = $2
       WHERE user_id = $1
         AND status IN ('pending', 'snoozed')
         AND next_notify_at <= $2
       RETURNING *`,
      [userId, now]
    )
    return res.rows.map(rowToReminder)
  }

  async act(userId: string, id: string, input: PersistentReminderActionInput, now = Date.now()): Promise<PersistentReminder> {
    const existingRes = await this.pool.query<RawReminderRow>(
      `SELECT * FROM persistent_reminders WHERE user_id = $1 AND id = $2`,
      [userId, id]
    )
    const row = existingRes.rows[0]
    if (!row) throw new Error('提醒记录不存在。')
    if (Number(row.revision) !== input.revision) {
      throw new Error('该提醒已在其他端更新，请刷新。')
    }

    if (input.action === 'ack' || input.action === 'done') {
      const nextStatus: PersistentReminderStatus = input.action === 'done' ? 'done' : 'acked'
      const updated = await this.pool.query<RawReminderRow>(
        `UPDATE persistent_reminders
         SET status = $3, resolved_at = $4, updated_at = $4, revision = revision + 1
         WHERE user_id = $1 AND id = $2
         RETURNING *`,
        [userId, id, nextStatus, now]
      )
      return rowToReminder(updated.rows[0])
    }

    if (input.action === 'snooze') {
      const minutes = validateSnoozeMinutes(input.minutes ?? 15)
      const nextAt = now + minutes * 60_000
      const updated = await this.pool.query<RawReminderRow>(
        `UPDATE persistent_reminders
         SET status = 'snoozed', next_notify_at = $3, updated_at = $4, revision = revision + 1
         WHERE user_id = $1 AND id = $2
         RETURNING *`,
        [userId, id, nextAt, now]
      )
      return rowToReminder(updated.rows[0])
    }

    if (input.action === 'interval') {
      const minutes = validateReminderIntervalMinutes(input.minutes)
      const nextAt = now + minutes * 60_000
      const updated = await this.pool.query<RawReminderRow>(
        `UPDATE persistent_reminders
         SET interval_minutes = $3, next_notify_at = $4, updated_at = $5, revision = revision + 1
         WHERE user_id = $1 AND id = $2
         RETURNING *`,
        [userId, id, minutes, nextAt, now]
      )
      return rowToReminder(updated.rows[0])
    }

    throw new Error('不支持的提醒操作。')
  }

  async resolveForTask(userId: string, taskId: string, status: 'done' | 'obsolete', now = Date.now()): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE persistent_reminders
       SET status = $3, resolved_at = $4, updated_at = $4, revision = revision + 1
       WHERE user_id = $1 AND task_id = $2 AND status IN ('pending', 'snoozed')`,
      [userId, taskId, status, now]
    )
    return (res.rowCount ?? 0) > 0
  }

  async resolveForChecklistItem(userId: string, taskId: string, itemId: string, now = Date.now()): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE persistent_reminders
       SET status = 'done', resolved_at = $4, updated_at = $4, revision = revision + 1
       WHERE user_id = $1 AND task_id = $2 AND checklist_item_id = $3 AND status IN ('pending', 'snoozed')`,
      [userId, taskId, itemId, now]
    )
    return (res.rowCount ?? 0) > 0
  }

  // ---- Push Devices (Expo / APNs / FCM) ----

  async registerDevice(userId: string, input: PushDeviceRegistration, now = Date.now()): Promise<void> {
    if (!input.token || typeof input.token !== 'string' || input.token.length > 512) {
      throw new Error('推送令牌无效。')
    }
    await this.pool.query(
      `INSERT INTO push_devices (user_id, token, platform, device_name, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $5)
       ON CONFLICT (user_id, token) DO UPDATE SET
         platform = EXCLUDED.platform,
         device_name = EXCLUDED.device_name,
         updated_at = EXCLUDED.updated_at`,
      [userId, input.token, input.platform, input.deviceName ?? null, now]
    )
  }

  async unregisterDevice(userId: string, token: string): Promise<void> {
    await this.pool.query(`DELETE FROM push_devices WHERE user_id = $1 AND token = $2`, [userId, token])
  }

  async listPushDevices(userId: string): Promise<PushDeviceRegistration[]> {
    const res = await this.pool.query(
      `SELECT token, platform, device_name FROM push_devices WHERE user_id = $1`,
      [userId]
    )
    return res.rows.map(r => ({
      token: r.token,
      platform: r.platform,
      ...(r.device_name ? { deviceName: r.device_name } : {})
    }))
  }
}
