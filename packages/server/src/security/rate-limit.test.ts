import { describe, expect, it } from 'vitest'
import { RateLimiter } from './rate-limit.js'

describe('RateLimiter', () => {
  it('enforces limits per bucket and resets after window expires', async () => {
    const rl = new RateLimiter(null)
    const t0 = 1_700_000_000_000

    expect((await rl.check('ip:1', 2, 60_000, t0)).allowed).toBe(true)
    expect((await rl.check('ip:1', 2, 60_000, t0 + 1000)).allowed).toBe(true)
    const blocked = await rl.check('ip:1', 2, 60_000, t0 + 2000)
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(58)

    // Different bucket unaffected
    expect((await rl.check('ip:2', 2, 60_000, t0 + 2000)).allowed).toBe(true)

    // Window expired -> allowed again
    expect((await rl.check('ip:1', 2, 60_000, t0 + 60_001)).allowed).toBe(true)
  })
})
