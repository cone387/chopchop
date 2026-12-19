import { describe, expect, it, vi } from 'vitest'
import { NotificationBatcher, type BatchedNotification } from './notification-batcher'

function setup(windowMs = 3000) {
  let now = 0
  const shown: BatchedNotification[] = []
  const timers: { fn: () => void; at: number }[] = []
  const batcher = new NotificationBatcher({
    windowMs,
    show: n => shown.push(n),
    now: () => now,
    setTimer: (fn, ms) => {
      const t = { fn, at: now + ms }
      timers.push(t)
      return t
    },
    clearTimer: handle => {
      const i = timers.indexOf(handle as (typeof timers)[number])
      if (i >= 0) timers.splice(i, 1)
    }
  })
  const advance = (ms: number) => {
    now += ms
    for (const t of [...timers]) {
      if (t.at <= now) {
        timers.splice(timers.indexOf(t), 1)
        t.fn()
      }
    }
  }
  return { batcher, shown, advance }
}

describe('NotificationBatcher', () => {
  it('shows the first notification immediately', () => {
    const { batcher, shown } = setup()
    batcher.push({ title: 'T', body: 'a', taskId: '1' })
    expect(shown).toEqual([{ title: 'T', body: 'a', taskId: '1', summary: false }])
  })

  it('never drops notifications arriving inside the window; merges them into one summary', () => {
    const { batcher, shown, advance } = setup()
    batcher.push({ title: 'T', body: 'a', taskId: '1' })
    advance(500)
    batcher.push({ title: 'T', body: 'b', taskId: '2' })
    batcher.push({ title: 'T', body: 'c', taskId: '3' })
    expect(shown).toHaveLength(1)
    advance(2500)
    expect(shown).toHaveLength(2)
    expect(shown[1].summary).toBe(true)
    expect(shown[1].title).toContain('2 条')
    expect(shown[1].body).toContain('b')
    expect(shown[1].body).toContain('c')
    expect(shown[1].taskId).toBeUndefined()
  })

  it('delivers a single buffered item as a normal notification', () => {
    const { batcher, shown, advance } = setup()
    batcher.push({ title: 'T', body: 'a', taskId: '1' })
    advance(100)
    batcher.push({ title: 'T2', body: 'b', taskId: '2' })
    advance(3000)
    expect(shown[1]).toEqual({ title: 'T2', body: 'b', taskId: '2', summary: false })
  })

  it('keeps only the latest copy of the same task within a burst', () => {
    const { batcher, shown, advance } = setup()
    batcher.push({ title: 'T', body: 'first', taskId: '0' })
    batcher.push({ title: 'T', body: 'x1', taskId: '9' })
    batcher.push({ title: 'T', body: 'x2', taskId: '9' })
    advance(3000)
    expect(shown[1].body).toBe('x2')
    expect(shown[1].summary).toBe(false)
  })

  it('caps summary body length', () => {
    const { batcher, shown, advance } = setup()
    batcher.push({ title: 'T', body: 'first' })
    for (let i = 0; i < 6; i++) batcher.push({ title: 'T', body: `n${i}` })
    advance(3000)
    expect(shown[1].title).toContain('6 条')
    expect(shown[1].body).toContain('另有 3 条')
  })

  it('shows immediately again once the window has passed', () => {
    const { batcher, shown, advance } = setup()
    batcher.push({ title: 'T', body: 'a' })
    advance(3000)
    batcher.push({ title: 'T', body: 'b' })
    expect(shown).toHaveLength(2)
  })

  it('flush() delivers pending items right away (e.g. on quit)', () => {
    const { batcher, shown } = setup()
    batcher.push({ title: 'T', body: 'a' })
    batcher.push({ title: 'T', body: 'b' })
    batcher.flush()
    expect(shown).toHaveLength(2)
  })

  it('works with real timers by default', () => {
    vi.useFakeTimers()
    const shown: BatchedNotification[] = []
    const b = new NotificationBatcher({ show: n => shown.push(n) })
    b.push({ title: 'T', body: 'a' })
    b.push({ title: 'T', body: 'b' })
    vi.advanceTimersByTime(3000)
    expect(shown).toHaveLength(2)
    vi.useRealTimers()
  })
})
