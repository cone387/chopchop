import { beforeEach, describe, expect, it } from 'vitest'
import type { TaskRecord } from '@chopchop/shared'
import { installBrowserGlobals } from './testEnv'
import { buildLocalTaskFromCreate } from './offlineCache'
import {
  ackAllLocalReminders,
  actOnLocalReminder,
  clearLocalReminders,
  listLocalActiveReminders,
  listLocalReminderHistory,
  tickLocalReminders
} from './localReminders'

const SCOPE = 'https://srv.test#u1'
const USER = 'u1'
const MIN = 60_000

function taskWithReminder(id: string, remindAt: number, patch: Partial<TaskRecord> = {}): TaskRecord {
  return {
    ...buildLocalTaskFromCreate(id, { title: `Task ${id}`, dueAt: remindAt, reminderTimes: [remindAt] }, remindAt - 10 * MIN),
    ...patch
  }
}

beforeEach(() => {
  installBrowserGlobals()
  clearLocalReminders(SCOPE)
})

describe('localReminders', () => {
  it('triggers due reminders and repeats on the configured interval until acked', () => {
    const t0 = 1_700_000_000_000
    const tasks = [taskWithReminder('t1', t0)]

    // Before due time: nothing fires
    const early = tickLocalReminders(SCOPE, USER, tasks, t0 - 1000, 5)
    expect(early.alerts).toHaveLength(0)
    expect(early.activeCount).toBe(0)

    // At due time: first alert fires
    const first = tickLocalReminders(SCOPE, USER, tasks, t0, 5)
    expect(first.alerts).toHaveLength(1)
    expect(first.alerts[0]).toMatchObject({ taskId: 't1', notifyCount: 1, status: 'pending' })
    expect(first.activeCount).toBe(1)

    // 4 min later: still inside interval
    const mid = tickLocalReminders(SCOPE, USER, tasks, t0 + 4 * MIN, 5)
    expect(mid.alerts).toHaveLength(0)
    expect(mid.activeCount).toBe(1)

    // 5 min later: repeats
    const repeat = tickLocalReminders(SCOPE, USER, tasks, t0 + 5 * MIN, 5)
    expect(repeat.alerts).toHaveLength(1)
    expect(repeat.alerts[0].notifyCount).toBe(2)

    // Acknowledge stops further alerts and records history
    actOnLocalReminder(SCOPE, first.alerts[0].id, { action: 'ack', revision: 1 }, t0 + 6 * MIN)
    const afterAck = tickLocalReminders(SCOPE, USER, tasks, t0 + 20 * MIN, 5)
    expect(afterAck.alerts).toHaveLength(0)
    expect(afterAck.activeCount).toBe(0)
    expect(listLocalReminderHistory(SCOPE)).toHaveLength(1)
  })

  it('supports snooze, interval change, and auto-resolves when task completes', () => {
    const t0 = 1_700_000_000_000
    const tasks = [taskWithReminder('t1', t0)]
    const first = tickLocalReminders(SCOPE, USER, tasks, t0, 5)
    const id = first.alerts[0].id

    actOnLocalReminder(SCOPE, id, { action: 'snooze', minutes: 15, revision: 1 }, t0 + MIN)
    expect(listLocalActiveReminders(SCOPE, t0 + 5 * MIN).activeCount).toBe(0)
    expect(tickLocalReminders(SCOPE, USER, tasks, t0 + 10 * MIN, 5).alerts).toHaveLength(0)
    expect(tickLocalReminders(SCOPE, USER, tasks, t0 + 16 * MIN, 5).alerts).toHaveLength(1)

    // Completing task removes it from open tasks -> auto-resolves reminder
    const resolved = tickLocalReminders(SCOPE, USER, [], t0 + 17 * MIN, 5)
    expect(resolved.activeCount).toBe(0)
    expect(resolved.reminders).toHaveLength(0)
  })

  it('tracks checklist item reminders and ack-all', () => {
    const t0 = 1_700_000_000_000
    const tasks = [
      taskWithReminder('t1', t0, {
        checklist: [
          { id: 'c1', title: 'Subtask A', done: false, dueAt: t0, reminders: [{ at: t0, firedAt: null }] }
        ]
      })
    ]
    const res = tickLocalReminders(SCOPE, USER, tasks, t0, 5)
    expect(res.alerts).toHaveLength(2)
    expect(ackAllLocalReminders(SCOPE, t0 + MIN)).toBe(2)
    expect(listLocalActiveReminders(SCOPE).reminders).toHaveLength(0)
  })
})
