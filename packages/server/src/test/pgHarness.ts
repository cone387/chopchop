/**
 * Test-only helpers: a real PostgreSQL (PGlite, in-process WASM) behind a node-pg compatible Pool facade, so the
 * stores run their production SQL unchanged. Not part of the server build (see tsconfig exclude).
 */
import { PGlite } from '@electric-sql/pglite'
import type { Pool } from 'pg'
import { initializeSchema } from '../db/schema.js'
import { PostgresTaskStore } from '../db/task-store.js'
import { PostgresReminderStore } from '../db/reminder-store.js'
import type { RealtimeHub } from '../realtime/hub.js'
import type { PushDispatcher } from '../push/expo.js'

type QueryResult = { rows: Record<string, unknown>[]; rowCount: number }

export interface TestDb {
  pool: Pool
  db: PGlite
  close(): Promise<void>
}

export async function createTestDb(): Promise<TestDb> {
  // node-pg returns BIGINT (oid 20) as string; keep that so row mapping is exercised exactly as in production.
  const db = new PGlite({ parsers: { 20: (value: string) => value } })
  await db.waitReady
  const query = async (text: string, params?: unknown[]): Promise<QueryResult> => {
    const result = await db.query<Record<string, unknown>>(text, params as never[])
    return { rows: result.rows, rowCount: Math.max(result.rows.length, result.affectedRows ?? 0) }
  }
  // PGlite is a single connection: serialize checked-out clients so BEGIN/COMMIT blocks never interleave.
  let queue: Promise<void> = Promise.resolve()
  const connect = async () => {
    let release!: () => void
    const done = new Promise<void>(resolve => { release = resolve })
    const previous = queue
    queue = previous.then(() => done)
    await previous
    return { query, release: () => release() }
  }
  await initializeSchema({ query: (sql: string) => db.exec(sql) } as unknown as Pool)
  return { db, pool: { query, connect } as unknown as Pool, close: () => db.close() }
}

export async function createStores(defaultIntervalMinutes = 5) {
  const testDb = await createTestDb()
  return {
    ...testDb,
    taskStore: new PostgresTaskStore(testDb.pool),
    reminderStore: new PostgresReminderStore(testDb.pool, defaultIntervalMinutes)
  }
}

let userSeq = 0
/** Every test gets its own user so tests can share one database without leaking state. */
export const newUserId = (label = 'u') => `${label}-${++userSeq}`

/** Local wall-clock time (vitest pins TZ=Asia/Shanghai). month is 1-based. */
export const at = (year: number, month: number, day: number, hour = 9, minute = 0) =>
  new Date(year, month - 1, day, hour, minute, 0, 0).getTime()

/** 'YYYY-MM-DD HH:mm' in local time, 'null' for empty values — readable assertions for schedules. */
export const fmt = (value: number | null | undefined): string => {
  if (value == null) return 'null'
  const d = new Date(value)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

export interface RecordedEvent { userId: string; event: { type: string; [key: string]: unknown } }

export function fakeHub() {
  const events: RecordedEvent[] = []
  const hub = {
    broadcast: (userId: string, event: RecordedEvent['event']) => { events.push({ userId, event }) }
  } as unknown as RealtimeHub
  return { hub, events }
}

export function fakePush() {
  const alerts: { title: string; activeCount: number }[] = []
  const push = {
    sendReminderAlert: async (_devices: unknown, reminder: { title: string }, activeCount: number) => {
      alerts.push({ title: reminder.title, activeCount })
    }
  } as unknown as PushDispatcher
  return { push, alerts }
}
