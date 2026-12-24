import {
  TASK_STATUS_LABELS,
  isTaskActiveStatus,
  type AuthUser,
  type TaskCreateInput,
  type TaskGroup,
  type TaskListResult,
  type TaskProject,
  type TaskRecord,
  type TaskSelectField,
  type TaskStatus,
  type TaskStatusScope,
  type TaskUpdateInput,
  type TaskView
} from '@chopchop/shared'

export interface OfflineSnapshot {
  user?: AuthUser | null
  list?: TaskListResult
  projects?: TaskProject[]
  groups?: TaskGroup[]
  views?: TaskView[]
  fields?: TaskSelectField[]
  updatedAt: number
}

interface MutationBase {
  id: string
  createdAt: number
}

export type OfflineMutation =
  | (MutationBase & { kind: 'create'; tempId: string; input: TaskCreateInput })
  | (MutationBase & { kind: 'update'; taskId: string; patch: TaskUpdateInput; baseUpdatedAt?: number | null })
  | (MutationBase & { kind: 'complete'; taskId: string })
  | (MutationBase & { kind: 'reopen'; taskId: string })
  | (MutationBase & { kind: 'setStatus'; taskId: string; status: TaskStatus; scope?: TaskStatusScope })
  | (MutationBase & { kind: 'checklist'; taskId: string; itemId: string; done: boolean })
  | (MutationBase & { kind: 'remove'; taskId: string })

/** A queued mutation the server permanently rejected. Kept so the user can see / dismiss it instead of losing it silently. */
export interface FailedMutation {
  mutation: OfflineMutation
  /** Human readable task title (best effort) so the user knows what failed. */
  title: string
  reason: string
  failedAt: number
}

export interface NetworkState {
  offline: boolean
  pendingCount: number
  failedCount: number
  syncing: boolean
  lastSyncedAt: number | null
}

export const OFFLINE_TEMP_PREFIX = 'offline:'

export function isTempTaskId(id: string): boolean {
  return id.startsWith(OFFLINE_TEMP_PREFIX)
}

function snapshotKey(serverUrl: string): string {
  return `chopchop:offline-snapshot:v1:${serverUrl}`
}

function queueKey(serverUrl: string): string {
  return `chopchop:offline-queue:v1:${serverUrl}`
}

function failedKey(serverUrl: string): string {
  return `chopchop:offline-failed:v1:${serverUrl}`
}

/** Thrown by the API client when the server can't be reached (no network, DNS failure, timeout, ...). */
export class OfflineError extends Error {
  readonly offline = true
  constructor(message = '当前处于离线状态，无法连接到服务器。') {
    super(message)
    this.name = 'OfflineError'
  }
}

/** Thrown by the API client for non-2xx HTTP responses. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = 'ApiError'
  }
}

export function isOfflineError(err: unknown): err is OfflineError {
  return err instanceof OfflineError || (typeof err === 'object' && err !== null && (err as { offline?: unknown }).offline === true)
}

/** Raw fetch() failure detection (before it is wrapped into OfflineError). */
export function isNetworkError(err: unknown): boolean {
  if (isOfflineError(err)) return true
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  if (err instanceof TypeError) return true
  const name = typeof err === 'object' && err !== null ? (err as { name?: unknown }).name : undefined
  if (name === 'AbortError' || name === 'TimeoutError') return true
  const msg = err instanceof Error ? err.message : String(err ?? '')
  return /failed to fetch|networkerror|load failed|network request failed|err_internet|fetch failed|econnrefused|timed out/i.test(msg)
}

/**
 * Whether a failed queued mutation should be retried later (transient) rather than reported as permanently failed.
 * Network errors, auth expiry, rate limits, timeouts and 5xx are transient.
 */
export function isRetryableSyncError(err: unknown): boolean {
  if (isOfflineError(err) || isNetworkError(err)) return true
  if (err instanceof ApiError) {
    return err.status === 401 || err.status === 408 || err.status === 425 || err.status === 429 || err.status >= 500
  }
  // Unknown error types (e.g. JSON parse of a proxy error page) are treated as transient so data is never dropped.
  return true
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function readSnapshot(serverUrl: string): OfflineSnapshot | null {
  return readJson<OfflineSnapshot>(snapshotKey(serverUrl))
}

export function updateSnapshot(serverUrl: string, patch: Partial<OfflineSnapshot>): void {
  const current = readSnapshot(serverUrl) ?? { updatedAt: Date.now() }
  const next: OfflineSnapshot = {
    ...current,
    ...patch,
    updatedAt: Date.now()
  }
  // Cap cached done tasks so localStorage stays well below its ~5MB quota
  if (next.list && next.list.done.length > 100) {
    next.list = {
      ...next.list,
      done: next.list.done.slice(0, 100)
    }
  }
  writeJson(snapshotKey(serverUrl), next)
}

/** Clears everything cached for a server (snapshot, pending queue and failed list). */
export function clearSnapshot(serverUrl: string): void {
  try {
    localStorage.removeItem(snapshotKey(serverUrl))
    localStorage.removeItem(queueKey(serverUrl))
    localStorage.removeItem(failedKey(serverUrl))
  } catch {
    // Ignore
  }
}

export function readOfflineQueue(serverUrl: string): OfflineMutation[] {
  const parsed = readJson<unknown>(queueKey(serverUrl))
  return Array.isArray(parsed) ? (parsed as OfflineMutation[]) : []
}

/** Persists the queue. Returns false when storage is full so callers can surface the problem instead of losing edits. */
export function writeOfflineQueue(serverUrl: string, items: OfflineMutation[]): boolean {
  try {
    if (items.length === 0) {
      localStorage.removeItem(queueKey(serverUrl))
      return true
    }
  } catch {
    return false
  }
  return writeJson(queueKey(serverUrl), items)
}

export function enqueueOfflineMutation(serverUrl: string, mutation: OfflineMutation): OfflineMutation[] {
  const queue = readOfflineQueue(serverUrl)

  // Deleting a task that only exists locally: drop its create + every dependent mutation, nothing to send.
  if (mutation.kind === 'remove' && isTempTaskId(mutation.taskId)) {
    const next = queue.filter(m => (m.kind === 'create' ? m.tempId !== mutation.taskId : m.taskId !== mutation.taskId))
    if (!writeOfflineQueue(serverUrl, next)) throw new Error('本地存储空间不足，离线修改无法保存。')
    return next
  }

  queue.push(mutation)
  if (!writeOfflineQueue(serverUrl, queue)) {
    throw new Error('本地存储空间不足，离线修改无法保存。')
  }
  return queue
}

/** Removes a processed mutation from the persisted queue (re-reading it so concurrent enqueues are never lost). */
export function removeQueuedMutation(serverUrl: string, mutationId: string): OfflineMutation[] {
  const next = readOfflineQueue(serverUrl).filter(m => m.id !== mutationId)
  writeOfflineQueue(serverUrl, next)
  return next
}

/** After a temp task is created on the server, point every queued mutation at its real id. */
export function remapQueuedTaskId(serverUrl: string, tempId: string, realId: string): OfflineMutation[] {
  const next = readOfflineQueue(serverUrl).map(m => (m.kind !== 'create' && m.taskId === tempId ? { ...m, taskId: realId } : m))
  writeOfflineQueue(serverUrl, next)
  return next
}

/** Removes every queued mutation that targets the given (temp) task id. Returns the removed items. */
export function dropQueuedMutationsForTask(serverUrl: string, taskId: string): OfflineMutation[] {
  const queue = readOfflineQueue(serverUrl)
  const dropped = queue.filter(m => m.kind !== 'create' && m.taskId === taskId)
  if (dropped.length) writeOfflineQueue(serverUrl, queue.filter(m => !dropped.includes(m)))
  return dropped
}

export function readFailedMutations(serverUrl: string): FailedMutation[] {
  const parsed = readJson<unknown>(failedKey(serverUrl))
  return Array.isArray(parsed) ? (parsed as FailedMutation[]) : []
}

export function appendFailedMutations(serverUrl: string, items: FailedMutation[]): FailedMutation[] {
  if (!items.length) return readFailedMutations(serverUrl)
  // Keep the newest 200 so the list itself can't blow the storage quota
  const next = [...readFailedMutations(serverUrl), ...items].slice(-200)
  writeJson(failedKey(serverUrl), next)
  return next
}

export function clearFailedMutations(serverUrl: string, mutationIds?: string[]): FailedMutation[] {
  try {
    if (!mutationIds) {
      localStorage.removeItem(failedKey(serverUrl))
      return []
    }
    const next = readFailedMutations(serverUrl).filter(f => !mutationIds.includes(f.mutation.id))
    if (next.length) writeJson(failedKey(serverUrl), next)
    else localStorage.removeItem(failedKey(serverUrl))
    return next
  } catch {
    return readFailedMutations(serverUrl)
  }
}

export function describeMutation(m: OfflineMutation): string {
  switch (m.kind) {
    case 'create': return '新建任务'
    case 'update': return '编辑任务'
    case 'complete': return '完成任务'
    case 'reopen': return '重新打开任务'
    case 'setStatus': return `改为${TASK_STATUS_LABELS[m.status]}`
    case 'checklist': return m.done ? '勾选子项' : '取消勾选子项'
    case 'remove': return '删除任务'
  }
}

export function buildLocalTaskFromCreate(tempId: string, input: TaskCreateInput, now = Date.now()): TaskRecord {
  return {
    id: tempId,
    title: input.title.trim(),
    note: input.note ?? '',
    projectId: input.projectId ?? null,
    priority: input.priority ?? 'medium',
    status: input.status && isTaskActiveStatus(input.status) ? input.status : 'open',
    startAt: input.startAt ?? null,
    dueAt: input.dueAt ?? null,
    remindAt: input.remindAt ?? (input.reminderTimes?.[0] ?? null),
    remindFiredAt: null,
    recurrence: input.recurrence ?? 'none',
    repeatRule: input.repeatRule ?? null,
    reminders: (input.reminderTimes ?? []).map(at => ({ at, firedAt: null })),
    checklist: input.checklist ?? [],
    source: input.source ?? null,
    recurrenceAnchorAt: input.dueAt ?? null,
    customFields: Object.fromEntries(
      Object.entries(input.customFields ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].length > 0)
    ),
    createdAt: now,
    updatedAt: now,
    completedAt: null
  }
}

/** Apply queued local mutations onto a cached TaskListResult so offline reloads keep user edits visible. */
export function applyQueueToListResult(base: TaskListResult, queue: OfflineMutation[]): TaskListResult {
  if (!queue.length) return base
  let open = [...base.open]
  let done = [...base.done]

  for (const m of queue) {
    if (m.kind === 'create') {
      const created = buildLocalTaskFromCreate(m.tempId, m.input, m.createdAt)
      open = [created, ...open.filter(t => t.id !== m.tempId)]
    } else if (m.kind === 'remove') {
      open = open.filter(t => t.id !== m.taskId)
      done = done.filter(t => t.id !== m.taskId)
    } else if (m.kind === 'complete') {
      const target = open.find(t => t.id === m.taskId)
      if (target) {
        open = open.filter(t => t.id !== m.taskId)
        done = [{ ...target, status: 'done', completedAt: m.createdAt, updatedAt: m.createdAt }, ...done.filter(t => t.id !== m.taskId)]
      }
    } else if (m.kind === 'reopen') {
      const target = done.find(t => t.id === m.taskId)
      if (target) {
        done = done.filter(t => t.id !== m.taskId)
        open = [{ ...target, status: 'open', completedAt: null, updatedAt: m.createdAt }, ...open.filter(t => t.id !== m.taskId)]
      }
    } else if (m.kind === 'setStatus') {
      const fromOpen = open.find(t => t.id === m.taskId)
      const fromDone = done.find(t => t.id === m.taskId)
      const target = fromOpen ?? fromDone
      if (target) {
        const targetActive = isTaskActiveStatus(m.status)
        if (targetActive) {
          done = done.filter(t => t.id !== m.taskId)
          const updated: TaskRecord = { ...target, status: m.status, completedAt: null, updatedAt: m.createdAt }
          open = fromOpen ? open.map(t => (t.id === m.taskId ? updated : t)) : [updated, ...open.filter(t => t.id !== m.taskId)]
        } else {
          open = open.filter(t => t.id !== m.taskId)
          const updated: TaskRecord = { ...target, status: m.status, completedAt: fromOpen ? m.createdAt : (target.completedAt ?? m.createdAt), updatedAt: m.createdAt }
          done = fromDone ? done.map(t => (t.id === m.taskId ? updated : t)) : [updated, ...done.filter(t => t.id !== m.taskId)]
        }
      }
    } else if (m.kind === 'checklist') {
      const patchChecklist = (t: TaskRecord): TaskRecord =>
        t.id !== m.taskId
          ? t
          : {
              ...t,
              checklist: (t.checklist ?? []).map(item => (item.id === m.itemId ? { ...item, done: m.done } : item)),
              updatedAt: m.createdAt
            }
      open = open.map(patchChecklist)
      done = done.map(patchChecklist)
    } else if (m.kind === 'update') {
      const patchTask = (t: TaskRecord): TaskRecord => {
        if (t.id !== m.taskId) return t
        const nextCf = m.patch.customFields
          ? Object.fromEntries(
              Object.entries({ ...t.customFields, ...m.patch.customFields }).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].length > 0)
            )
          : t.customFields
        return {
          ...t,
          ...(m.patch.title !== undefined ? { title: m.patch.title } : {}),
          ...(m.patch.note !== undefined ? { note: m.patch.note ?? '' } : {}),
          ...(m.patch.projectId !== undefined ? { projectId: m.patch.projectId } : {}),
          ...(m.patch.priority !== undefined ? { priority: m.patch.priority } : {}),
          ...(m.patch.startAt !== undefined ? { startAt: m.patch.startAt } : {}),
          ...(m.patch.dueAt !== undefined ? { dueAt: m.patch.dueAt } : {}),
          ...(m.patch.recurrence !== undefined ? { recurrence: m.patch.recurrence } : {}),
          ...(m.patch.repeatRule !== undefined ? { repeatRule: m.patch.repeatRule } : {}),
          ...(m.patch.reminderTimes !== undefined ? { reminders: m.patch.reminderTimes.map(at => ({ at, firedAt: null })), remindAt: m.patch.reminderTimes[0] ?? null } : {}),
          ...(m.patch.checklist !== undefined ? { checklist: m.patch.checklist } : {}),
          customFields: nextCf,
          updatedAt: m.createdAt
        }
      }
      open = open.map(patchTask)
      done = done.map(patchTask)
    }
  }

  return { ...base, open, done }
}

/** Finds a task in the cached snapshot with the pending queue applied. */
export function findCachedTask(serverUrl: string, id: string, queue = readOfflineQueue(serverUrl)): TaskRecord | null {
  const snap = readSnapshot(serverUrl)
  if (!snap?.list) {
    const created = queue.find(m => m.kind === 'create' && m.tempId === id)
    return created && created.kind === 'create' ? buildLocalTaskFromCreate(created.tempId, created.input, created.createdAt) : null
  }
  const merged = applyQueueToListResult(snap.list, queue)
  return merged.open.find(t => t.id === id) ?? merged.done.find(t => t.id === id) ?? null
}
