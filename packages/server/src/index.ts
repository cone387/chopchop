import { Pool } from 'pg'
import Redis from 'ioredis'
import { loadConfig } from './config.js'
import { initializeSchema } from './db/schema.js'
import { createChopChopApp } from './app.js'

async function main() {
  const config = loadConfig()
  const pool = new Pool({ connectionString: config.databaseUrl })
  await initializeSchema(pool)

  let redis: Redis | null = null
  if (config.redisUrl) {
    redis = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 2,
      lazyConnect: true
    })
    await redis.connect().catch(err => {
      console.warn('[redis] Failed to connect, continuing without Redis lock:', err instanceof Error ? err.message : err)
      redis = null
    })
  }

  const { app, scheduler } = await createChopChopApp({
    config,
    pool,
    redis,
    enableScheduler: true
  })

  const shutdown = async () => {
    scheduler?.stop()
    await app.close()
    await pool.end()
    if (redis) await redis.quit().catch(() => {})
    process.exit(0)
  }

  process.on('SIGINT', () => { void shutdown() })
  process.on('SIGTERM', () => { void shutdown() })

  await app.listen({ port: config.port, host: config.host })
  console.log(`[chopchop-server] listening on http://${config.host}:${config.port}`)
}

main().catch(err => {
  console.error('[chopchop-server] fatal startup error:', err)
  process.exit(1)
})
