import type { PersistentReminder, PushDeviceRegistration } from '@chopchop/shared'

export interface PushDispatcher {
  sendReminderAlert(devices: PushDeviceRegistration[], reminder: PersistentReminder, activeCount: number): Promise<void>
}

/**
 * Dispatches persistent reminder alerts to iOS & Android devices via Expo Push Service.
 * Uses Time-Sensitive interruption level on iOS and high priority on Android so alerts
 * are not silently dropped when the app is backgrounded or killed.
 */
export class ExpoPushDispatcher implements PushDispatcher {
  constructor(private readonly accessToken: string | null) {}

  async sendReminderAlert(
    devices: PushDeviceRegistration[],
    reminder: PersistentReminder,
    activeCount: number
  ): Promise<void> {
    const expoTargets = devices.filter(
      d => (d.platform === 'ios' || d.platform === 'android') &&
        (d.token.startsWith('ExponentPushToken[') || d.token.startsWith('ExpoPushToken['))
    )
    if (!expoTargets.length) return

    const body = reminder.subtitle
      ? `${reminder.title} · ${reminder.subtitle}`
      : reminder.title

    const messages = expoTargets.map(device => ({
      to: device.token,
      title: reminder.notifyCount > 1 ? `ChopChop 持续提醒（第 ${reminder.notifyCount} 次）` : 'ChopChop 任务提醒',
      body,
      sound: 'default',
      priority: 'high',
      interruptionLevel: 'time-sensitive',
      badge: activeCount,
      channelId: 'persistent-reminders',
      categoryId: 'persistent-reminder-actions',
      data: {
        reminderId: reminder.id,
        taskId: reminder.taskId,
        checklistItemId: reminder.checklistItemId,
        revision: reminder.revision
      }
    }))

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    }
    if (this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`
    }

    try {
      const response = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers,
        body: JSON.stringify(messages)
      })
      if (!response.ok) {
        const text = await response.text().catch(() => '')
        console.warn(`[push] Expo Push failed (${response.status}): ${text}`)
      }
    } catch (err) {
      console.warn('[push] Expo Push request error:', err)
    }
  }
}
