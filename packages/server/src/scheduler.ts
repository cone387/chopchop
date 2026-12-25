import type Redis from 'ioredis'
import type { PostgresTaskStore } from './db/task-store.js'
import type { PostgresReminderStore } from './db/reminder-store.js'
import type { RealtimeHub } from './realtime/hub.js'
import type { PushDispatcher } from './push/expo.js'

export interface SchedulerHandle {
  tick(now?: number): Promise<void>
  stop(): void
}

export function startServerScheduler(options: {
  taskStore: PostgresTaskStore
  reminderStore: PostgresReminderStore
  hub: RealtimeHub
  push: PushDispatcher
  redis?: Redis | null
  redisPrefix?: string
  intervalMs?: number
  concurrency?: number
}): SchedulerHandle {
  const intervalMs = options.intervalMs ?? 30_000
  const concurrency = Math.max(1, Math.min(32, options.concurrency ?? 8))
  const lockKey = `${options.redisPrefix ?? 'chopchop:'}scheduler:lock`
  let running = false

  const acquireLock = async (): Promise<boolean> => {
    if (!options.redis) return true
    try {
      const result = await options.redis.set(lockKey, String(process.pid), 'PX', Math.max(intervalMs - 2000, 10_000), 'NX')
      return result === 'OK'
    } catch {
      return true
    }
  }

  const tick = async (now = Date.now()): Promise<void> => {
    if (running) return
    running = true
    try {
      if (!(await acquireLock())) return

      const [taskUsers, reminderUsers] = await Promise.all([
        options.taskStore.listUsersWithDueWork(now),
        options.reminderStore.listUsersWithDueNotifications(now)
      ])
      const users = [...new Set([...taskUsers, ...reminderUsers])]

      const processUser = async (userId: string) => {
        try {
          const generated = await options.taskStore.generateScheduledOccurrences(userId, now)
          if (generated) {
            options.hub.broadcast(userId, { type: 'tasks:changed', revisionAt: now })
          }

          const claimed = await options.taskStore.claimDueReminders(userId, now)
          if (claimed.length > 0) {
            await options.reminderStore.createFromClaimed(userId, claimed, now)
          }

          const dueAlerts = await options.reminderStore.claimDueNotifications(userId, now)
          if (dueAlerts.length > 0) {
            const activeReminders = await options.reminderStore.listActive(userId)
            const activeCount = await options.reminderStore.listPendingAlertCount(userId, now)
            const devices = await options.reminderStore.listPushDevices(userId)

            options.hub.broadcast(userId, {
              type: 'reminders:changed',
              activeCount,
              reminders: activeReminders
            })

            // Anti-storm: if >3 reminders trigger in the same tick, coalesce into one summary alert
            if (dueAlerts.length > 3) {
              const latest = dueAlerts[dueAlerts.length - 1]
              const summaryReminder = {
                ...latest,
                title: `你有 ${activeCount} 条待处理持续提醒`,
                subtitle: `包含「${latest.title}」等`
              }
              options.hub.broadcast(userId, {
                type: 'reminders:alert',
                reminder: summaryReminder,
                activeCount
              })
              await options.push.sendReminderAlert(devices, summaryReminder, activeCount)
            } else {
              for (const reminder of dueAlerts) {
                options.hub.broadcast(userId, {
                  type: 'reminders:alert',
                  reminder,
                  activeCount
                })
                await options.push.sendReminderAlert(devices, reminder, activeCount)
              }
            }
          } else if (generated) {
            // Habit-mode auto-archive in generateScheduledOccurrences may have obsoleted active reminders.
            const [activeReminders, activeCount] = await Promise.all([
              options.reminderStore.listActive(userId),
              options.reminderStore.listPendingAlertCount(userId, now)
            ])
            options.hub.broadcast(userId, {
              type: 'reminders:changed',
              activeCount,
              reminders: activeReminders
            })
          }
        } catch (err) {
          console.error(`[scheduler] tick error for user ${userId}:`, err)
        }
      }

      if (users.length > 0) {
        let cursor = 0
        const workerCount = Math.min(concurrency, users.length)
        await Promise.all(
          Array.from({ length: workerCount }, async () => {
            while (cursor < users.length) {
              const userId = users[cursor++]
              await processUser(userId)
            }
          })
        )
      }
    } finally {
      running = false
    }
  }

  const timer = setInterval(() => {
    void tick()
  }, intervalMs)
  timer.unref()

  // Initial tick shortly after startup
  const bootTimer = setTimeout(() => {
    void tick()
  }, 1500)
  bootTimer.unref()

  return {
    tick,
    stop: () => {
      clearTimeout(bootTimer)
      clearInterval(timer)
    }
  }
}
