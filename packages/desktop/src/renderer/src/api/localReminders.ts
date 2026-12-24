import {
  isTaskActive,
  validateReminderIntervalMinutes,
  validateSnoozeMinutes,
  type PersistentReminder,
  type PersistentReminderActionInput,
  type TaskRecord
} from '@chopchop/shared'

const MAX_HISTORY = 60

function storageKey(scope: string): string {
  return `chopchop:local-reminders:v1:${scope}`
}

export function isLocalReminderId(id: string): boolean {
  return id.startsWith('local:')
}

function makeReminderId(taskId: string, itemId: string | null, reminderAt: number): string {
  return `local:${taskId}:${itemId ?? 'task'}:${reminderAt}`
}

function readRecords(scope: string): PersistentReminder[] {
  try {
    const raw = localStorage.getItem(storageKey(scope))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as PersistentReminder[]) : []
  } catch {
    return []
  }
}

function writeRecords(scope: string, records: PersistentReminder[]): void {
  const active = records.filter(r => r.status === 'pending' || r.status === 'snoozed')
  const resolved = records
    .filter(r => r.status !== 'pending' && r.status !== 'snoozed')
    .sort((a, b) => (b.resolvedAt ?? b.updatedAt) - (a.resolvedAt ?? a.updatedAt))
    .slice(0, MAX_HISTORY)
  try {
    const combined = [...active, ...resolved]
    if (combined.length === 0) localStorage.removeItem(storageKey(scope))
    else localStorage.setItem(storageKey(scope), JSON.stringify(combined))
  } catch {
    // Ignore storage quota errors
  }
}

export function clearLocalReminders(scope: string): void {
  try {
    localStorage.removeItem(storageKey(scope))
  } catch {
    // Ignore
  }
}

export function listLocalActiveReminders(scope: string, now = Date.now()): { reminders: PersistentReminder[]; activeCount: number } {
  const active = readRecords(scope)
    .filter(r => r.status === 'pending' || r.status === 'snoozed')
    .sort((a, b) => b.reminderAt - a.reminderAt || b.createdAt - a.createdAt)
  const activeCount = active.filter(r => r.status === 'pending' || (r.status === 'snoozed' && r.nextNotifyAt <= now)).length
  return { reminders: active, activeCount }
}

export function listLocalReminderHistory(scope: string, limit = 60): PersistentReminder[] {
  return readRecords(scope)
    .filter(r => r.status !== 'pending' && r.status !== 'snoozed')
    .sort((a, b) => (b.resolvedAt ?? b.updatedAt) - (a.resolvedAt ?? a.updatedAt))
    .slice(0, Math.max(1, Math.min(200, limit)))
}

export interface LocalReminderTickResult {
  reminders: PersistentReminder[]
  activeCount: number
  alerts: PersistentReminder[]
  changed: boolean
}

/**
 * Evaluates due task/checklist reminders locally when offline or running in local-guest mode.
 * Mirrors the server scheduler semantics: each due reminder repeats at `defaultIntervalMinutes`
 * until acknowledged, snoozed, or its task/item is completed or deleted.
 */
export function tickLocalReminders(
  scope: string,
  userId: string,
  openTasks: TaskRecord[],
  now = Date.now(),
  defaultIntervalMinutes = 5
): LocalReminderTickResult {
  const interval = Math.max(1, Math.min(1440, Math.round(defaultIntervalMinutes) || 5))
  const records = readRecords(scope)
  const byId = new Map(records.map(r => [r.id, r]))
  const openMap = new Map(openTasks.filter(t => isTaskActive(t)).map(t => [t.id, t]))
  let changed = false

  // 1. Discover newly due unfired reminders from open tasks and their open checklist items.
  for (const task of openMap.values()) {
    for (const r of task.reminders ?? []) {
      if (r.firedAt != null || r.at > now) continue
      const id = makeReminderId(task.id, null, r.at)
      if (!byId.has(id)) {
        const entry: PersistentReminder = {
          id,
          userId,
          taskId: task.id,
          checklistItemId: null,
          title: task.title,
          subtitle: null,
          priority: task.priority,
          dueAt: task.dueAt,
          reminderAt: r.at,
          status: 'pending',
          intervalMinutes: interval,
          nextNotifyAt: now,
          lastNotifiedAt: null,
          notifyCount: 0,
          revision: 1,
          createdAt: now,
          updatedAt: now,
          resolvedAt: null
        }
        records.push(entry)
        byId.set(id, entry)
        changed = true
      }
    }
    for (const item of task.checklist ?? []) {
      if (item.done) continue
      for (const r of item.reminders ?? []) {
        if (r.firedAt != null || r.at > now) continue
        const id = makeReminderId(task.id, item.id, r.at)
        if (!byId.has(id)) {
          const entry: PersistentReminder = {
            id,
            userId,
            taskId: task.id,
            checklistItemId: item.id,
            title: task.title,
            subtitle: item.title,
            priority: task.priority,
            dueAt: item.dueAt ?? task.dueAt,
            reminderAt: r.at,
            status: 'pending',
            intervalMinutes: interval,
            nextNotifyAt: now,
            lastNotifiedAt: null,
            notifyCount: 0,
            revision: 1,
            createdAt: now,
            updatedAt: now,
            resolvedAt: null
          }
          records.push(entry)
          byId.set(id, entry)
          changed = true
        }
      }
    }
  }

  // 2. Auto-resolve reminders whose task/checklist item is no longer open, and refresh titles if edited.
  for (let i = 0; i < records.length; i++) {
    const rec = records[i]
    if (rec.status !== 'pending' && rec.status !== 'snoozed') continue
    const task = openMap.get(rec.taskId)
    if (!task) {
      records[i] = { ...rec, status: 'done', resolvedAt: now, updatedAt: now, revision: rec.revision + 1 }
      changed = true
      continue
    }
    if (rec.checklistItemId) {
      const item = task.checklist?.find(c => c.id === rec.checklistItemId)
      if (!item || item.done) {
        records[i] = { ...rec, status: 'done', resolvedAt: now, updatedAt: now, revision: rec.revision + 1 }
        changed = true
        continue
      }
      if (rec.title !== task.title || rec.subtitle !== item.title) {
        records[i] = { ...rec, title: task.title, subtitle: item.title, updatedAt: now }
        changed = true
      }
    } else if (rec.title !== task.title || rec.priority !== task.priority) {
      records[i] = { ...rec, title: task.title, priority: task.priority, updatedAt: now }
      changed = true
    }
  }

  // 3. Claim due notifications (initial or repeated).
  const alerts: PersistentReminder[] = []
  for (let i = 0; i < records.length; i++) {
    const rec = records[i]
    if ((rec.status === 'pending' || rec.status === 'snoozed') && rec.nextNotifyAt <= now) {
      const updated: PersistentReminder = {
        ...rec,
        status: 'pending',
        lastNotifiedAt: now,
        notifyCount: rec.notifyCount + 1,
        nextNotifyAt: now + rec.intervalMinutes * 60_000,
        updatedAt: now
      }
      records[i] = updated
      alerts.push(updated)
      changed = true
    }
  }

  if (changed) writeRecords(scope, records)

  const active = records
    .filter(r => r.status === 'pending' || r.status === 'snoozed')
    .sort((a, b) => b.reminderAt - a.reminderAt || b.createdAt - a.createdAt)
  const activeCount = active.filter(r => r.status === 'pending' || (r.status === 'snoozed' && r.nextNotifyAt <= now)).length
  return { reminders: active, activeCount, alerts, changed }
}

export function actOnLocalReminder(
  scope: string,
  id: string,
  input: PersistentReminderActionInput,
  now = Date.now()
): PersistentReminder {
  const records = readRecords(scope)
  const idx = records.findIndex(r => r.id === id)
  if (idx === -1) throw new Error('提醒记录不存在。')
  const rec = records[idx]

  let updated: PersistentReminder
  if (input.action === 'ack' || input.action === 'done') {
    updated = {
      ...rec,
      status: input.action === 'done' ? 'done' : 'acked',
      resolvedAt: now,
      updatedAt: now,
      revision: rec.revision + 1
    }
  } else if (input.action === 'snooze') {
    const minutes = validateSnoozeMinutes(input.minutes ?? 15)
    updated = {
      ...rec,
      status: 'snoozed',
      nextNotifyAt: now + minutes * 60_000,
      updatedAt: now,
      revision: rec.revision + 1
    }
  } else if (input.action === 'interval') {
    const minutes = validateReminderIntervalMinutes(input.minutes)
    updated = {
      ...rec,
      intervalMinutes: minutes,
      nextNotifyAt: now + minutes * 60_000,
      updatedAt: now,
      revision: rec.revision + 1
    }
  } else {
    throw new Error('不支持的提醒操作。')
  }

  records[idx] = updated
  writeRecords(scope, records)
  return updated
}

export function ackAllLocalReminders(scope: string, now = Date.now()): number {
  const records = readRecords(scope)
  let count = 0
  for (let i = 0; i < records.length; i++) {
    if (records[i].status === 'pending' || records[i].status === 'snoozed') {
      records[i] = { ...records[i], status: 'acked', resolvedAt: now, updatedAt: now, revision: records[i].revision + 1 }
      count++
    }
  }
  if (count > 0) writeRecords(scope, records)
  return count
}
