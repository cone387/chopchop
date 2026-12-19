import { beforeEach, describe, expect, it } from 'vitest'
import type { TaskListResult, TaskRecord } from '@chopchop/shared'
import { installBrowserGlobals, type MemoryStorage } from './testEnv'
import {
  ApiError,
  OfflineError,
  appendFailedMutations,
  applyQueueToListResult,
  buildLocalTaskFromCreate,
  clearFailedMutations,
  enqueueOfflineMutation,
  findCachedTask,
  isRetryableSyncError,
  readFailedMutations,
  readOfflineQueue,
  remapQueuedTaskId,
  removeQueuedMutation,
  updateSnapshot,
  type OfflineMutation
} from './offlineCache'

const S = 'https://srv#u1'
let storage: MemoryStorage

function task(id: string, patch: Partial<TaskRecord> = {}): TaskRecord {
  return { ...buildLocalTaskFromCreate(id, { title: `task ${id}` }, 1000), ...patch }
}

function list(open: TaskRecord[], done: TaskRecord[] = []): TaskListResult {
  return { open, done } as unknown as TaskListResult
}

beforeEach(() => {
  storage = installBrowserGlobals()
})

describe('isRetryableSyncError', () => {
  it('treats network, auth, throttling and server errors as transient', () => {
    expect(isRetryableSyncError(new OfflineError())).toBe(true)
    expect(isRetryableSyncError(new ApiError('x', 401))).toBe(true)
    expect(isRetryableSyncError(new ApiError('x', 429))).toBe(true)
    expect(isRetryableSyncError(new ApiError('x', 500))).toBe(true)
    expect(isRetryableSyncError(new ApiError('x', 503))).toBe(true)
    expect(isRetryableSyncError(new Error('weird'))).toBe(true)
  })

  it('treats other client errors as permanent', () => {
    expect(isRetryableSyncError(new ApiError('x', 400))).toBe(false)
    expect(isRetryableSyncError(new ApiError('x', 404))).toBe(false)
    expect(isRetryableSyncError(new ApiError('x', 0))).toBe(false)
  })
})

describe('queue persistence', () => {
  it('enqueues, remaps temp ids and removes processed items', () => {
    enqueueOfflineMutation(S, { id: 'm1', kind: 'create', tempId: 'offline:a', input: { title: 'A' }, createdAt: 1 })
    enqueueOfflineMutation(S, { id: 'm2', kind: 'complete', taskId: 'offline:a', createdAt: 2 })
    remapQueuedTaskId(S, 'offline:a', 'real-a')
    removeQueuedMutation(S, 'm1')
    expect(readOfflineQueue(S)).toEqual([{ id: 'm2', kind: 'complete', taskId: 'real-a', createdAt: 2 }])
  })

  it('deleting a task that only exists locally drops its whole history', () => {
    enqueueOfflineMutation(S, { id: 'm1', kind: 'create', tempId: 'offline:a', input: { title: 'A' }, createdAt: 1 })
    enqueueOfflineMutation(S, { id: 'm2', kind: 'update', taskId: 'offline:a', patch: { title: 'B' }, createdAt: 2 })
    enqueueOfflineMutation(S, { id: 'm3', kind: 'complete', taskId: 'other', createdAt: 3 })
    const q = enqueueOfflineMutation(S, { id: 'm4', kind: 'remove', taskId: 'offline:a', createdAt: 4 })
    expect(q.map(m => m.id)).toEqual(['m3'])
  })

  it('throws instead of silently losing an edit when storage is full', () => {
    storage.quotaExceeded = true
    expect(() => enqueueOfflineMutation(S, { id: 'm1', kind: 'complete', taskId: 't', createdAt: 1 })).toThrow(/存储空间不足/)
  })

  it('keeps failed mutations until dismissed and caps the list', () => {
    const m: OfflineMutation = { id: 'f1', kind: 'complete', taskId: 't', createdAt: 1 }
    appendFailedMutations(S, [{ mutation: m, title: 't', reason: 'gone', failedAt: 1 }])
    expect(readFailedMutations(S)).toHaveLength(1)
    clearFailedMutations(S, ['f1'])
    expect(readFailedMutations(S)).toHaveLength(0)
    appendFailedMutations(S, Array.from({ length: 250 }, (_, i) => ({ mutation: { ...m, id: `x${i}` }, title: '', reason: '', failedAt: i })))
    expect(readFailedMutations(S)).toHaveLength(200)
    expect(readFailedMutations(S)[0].mutation.id).toBe('x50')
  })
})

describe('applyQueueToListResult', () => {
  it('replays creates, completes, reopens, checklist, updates and removes', () => {
    const base = list(
      [task('1'), task('2', { checklist: [{ id: 'c1', title: 'sub', done: false }] as TaskRecord['checklist'] }), task('3')],
      [task('4', { status: 'done' })]
    )
    const q: OfflineMutation[] = [
      { id: 'a', kind: 'create', tempId: 'offline:n', input: { title: 'New' }, createdAt: 5 },
      { id: 'b', kind: 'complete', taskId: '1', createdAt: 6 },
      { id: 'c', kind: 'reopen', taskId: '4', createdAt: 7 },
      { id: 'd', kind: 'checklist', taskId: '2', itemId: 'c1', done: true, createdAt: 8 },
      { id: 'e', kind: 'update', taskId: '2', patch: { title: 'Renamed', priority: 'high' }, createdAt: 9 },
      { id: 'f', kind: 'remove', taskId: '3', createdAt: 10 }
    ]
    const out = applyQueueToListResult(base, q)
    expect(out.open.map(t => t.id)).toEqual(['4', 'offline:n', '2'])
    expect(out.done.map(t => t.id)).toEqual(['1'])
    const t2 = out.open.find(t => t.id === '2')!
    expect(t2.title).toBe('Renamed')
    expect(t2.priority).toBe('high')
    expect(t2.checklist?.[0].done).toBe(true)
  })
})

describe('findCachedTask', () => {
  it('finds tasks from the snapshot with queued edits applied', () => {
    updateSnapshot(S, { list: list([task('1')]) })
    enqueueOfflineMutation(S, { id: 'm', kind: 'update', taskId: '1', patch: { title: 'X' }, createdAt: 2 })
    expect(findCachedTask(S, '1')?.title).toBe('X')
    expect(findCachedTask(S, 'missing')).toBeNull()
  })

  it('finds offline-created tasks even without a snapshot', () => {
    enqueueOfflineMutation(S, { id: 'm', kind: 'create', tempId: 'offline:z', input: { title: 'Z' }, createdAt: 2 })
    expect(findCachedTask(S, 'offline:z')?.title).toBe('Z')
  })
})
