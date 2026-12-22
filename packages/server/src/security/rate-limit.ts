import type Redis from 'ioredis'

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
}

interface MemoryBucket {
  count: number
  resetAt: number
}

/**
 * Sliding/fixed-window rate limiter backed by Redis when available, with an automatic bounded in-memory fallback.
 */
export class RateLimiter {
  private readonly memory = new Map<string, MemoryBucket>()
  private lastSweepAt = 0

  constructor(
    private readonly redis?: Redis | null,
    private readonly prefix = 'chopchop:rl:'
  ) {}

  async check(key: string, limit: number, windowMs: number, now = Date.now()): Promise<RateLimitResult> {
    if (limit <= 0 || windowMs <= 0) {
      return { allowed: true, remaining: 0, retryAfterSeconds: 0 }
    }
    if (this.redis) {
      try {
        const fullKey = `${this.prefix}${key}`
        const count = await this.redis.incr(fullKey)
        if (count === 1) {
          await this.redis.pexpire(fullKey, windowMs)
        }
        const ttl = await this.redis.pttl(fullKey)
        const retryAfterSeconds = Math.max(1, Math.ceil((ttl > 0 ? ttl : windowMs) / 1000))
        return {
          allowed: count <= limit,
          remaining: Math.max(0, limit - count),
          retryAfterSeconds
        }
      } catch {
        // Fall back to in-memory limiter if Redis is transiently unreachable
      }
    }

    if (now - this.lastSweepAt > 60_000 || this.memory.size > 10_000) {
      this.lastSweepAt = now
      for (const [k, v] of this.memory.entries()) {
        if (v.resetAt <= now) this.memory.delete(k)
      }
    }

    let bucket = this.memory.get(key)
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs }
      this.memory.set(key, bucket)
    }
    bucket.count += 1
    const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
    return {
      allowed: bucket.count <= limit,
      remaining: Math.max(0, limit - bucket.count),
      retryAfterSeconds
    }
  }
}
