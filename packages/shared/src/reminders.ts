import type { TaskPriority } from './tasks.js'

export type PersistentReminderStatus = 'pending' | 'snoozed' | 'acked' | 'done' | 'obsolete'

export type PersistentReminderAction = 'ack' | 'done' | 'snooze' | 'interval'

export interface PersistentReminder {
  id: string
  userId: string
  taskId: string
  checklistItemId: string | null
  title: string
  subtitle: string | null
  priority: TaskPriority
  dueAt: number | null
  reminderAt: number
  status: PersistentReminderStatus
  intervalMinutes: number
  nextNotifyAt: number
  lastNotifiedAt: number | null
  notifyCount: number
  revision: number
  createdAt: number
  updatedAt: number
  resolvedAt: number | null
}

export interface PersistentReminderActionInput {
  action: PersistentReminderAction
  revision: number
  minutes?: number
}

export interface PushDeviceRegistration {
  platform: 'ios' | 'android' | 'desktop' | 'web'
  token: string
  deviceName?: string
}

export interface AuthUser {
  id: string
  email?: string
  name?: string
  preferredUsername?: string
}

export interface UserCloudSettings {
  defaultReminderIntervalMinutes: number
  uiPreferences?: string
  uiLayoutOrder?: string
  uiViewConfig?: string
}

export type ServerWsEvent =
  | { type: 'connected'; userId: string; activeReminderCount: number }
  | { type: 'tasks:changed'; revisionAt: number }
  | { type: 'reminders:changed'; activeCount: number; reminders: PersistentReminder[] }
  | { type: 'reminders:alert'; reminder: PersistentReminder; activeCount: number }

export function validateReminderIntervalMinutes(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1 || Number(value) > 1440) {
    throw new Error('提醒间隔应为 1～1440 分钟的整数。')
  }
  return Number(value)
}

export function validateSnoozeMinutes(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1 || Number(value) > 43200) {
    throw new Error('延后时长应为 1～43200 分钟的整数。')
  }
  return Number(value)
}
