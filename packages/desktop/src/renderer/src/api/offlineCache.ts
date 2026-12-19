import type {
  AuthUser,
  TaskCreateInput,
  TaskGroup,
  TaskListResult,
  TaskProject,
  TaskRecord,
  TaskSelectField,
  TaskUpdateInput,
  TaskView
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

export type OfflineMutation =
  | { id: string; kind: 'create'; tempId: string; input: TaskCreateInput; createdAt: number }
  | { id: string; kind: 'update'; taskId: string; patch: TaskUpdateInput; createdAt: number }
  | { id: string; kind: 'complete'; taskId: string; createdAt: number }
  | { id: string; kind: 'reopen'; taskId: string; createdAt: number }
  | { id: string; kind: 'checklist'; taskId: string; itemId: string; done: boolean; createdAt: number }

export interface NetworkState {
  offline: boolean
  pendingCount: number
  syncing: boolean
  lastSyncedAt: number | null
}

function snapshotKey(serverUrl: string): string {
  return `chopchop:offline-snapshot:v1:${serverUrl}`
}

function queueKey(serverUrl: string): string {
  return `chopchop:offline-queue:v1:${serverUrl}`
}

export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  if (err instanceof TypeError) return true
  const msg = err instanceof Error ? err.message : String(err ?? '')
  return /failed to fetch|networkerror|load failed|network request failed|err_internet|fetch failed|econnrefused/i.test(msg)
}

export function readSnapshot(serverUrl: string): OfflineSnapshot | null {
  try {
    const raw = localStorage.getItem(snapshotKey(serverUrl))
    if (!raw) return null
    return JSON.parse(raw) as OfflineSnapshot
  } catch {
    return null
  }
}

export function updateSnapshot(serverUrl: string, patch: Partial<OfflineSnapshot>): void {
  try {
    const current = readSnapshot(serverUrl) ?? { updatedAt: Date.now() }
    const next: OfflineSnapshot = {
      ...current,
      ...patch,
      updatedAt: Date.now()
    }
    // Cap cached done tasks to 100 so localStorage never overflows 5MB quota
    if (next.list && next.list.done.length > 100) {
      next.list = {
        ...next.list,
        done: next.list.done.slice(0, 100)
      }
    }
    localStorage.setItem(snapshotKey(serverUrl), JSON.stringify(next))
  } catch {
    // Ignore storage quota errors
  }
}

export function clearSnapshot(serverUrl: string): void {
  try {
    localStorage.removeItem(snapshotKey(serverUrl))
    localStorage.removeItem(queueKey(serverUrl))
  } catch {
    // Ignore
  }
}

export function readOfflineQueue(serverUrl: string): OfflineMutation[] {
  try {
    const raw = localStorage.getItem(queueKey(serverUrl))
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as OfflineMutation[]) : []
  } catch {
    return []
  }
}

export function writeOfflineQueue(serverUrl: string, items: OfflineMutation[]): void {
  try {
    if (items.length === 0) localStorage.removeItem(queueKey(serverUrl))
    else localStorage.setItem(queueKey(serverUrl), JSON.stringify(items))
  } catch {
    // Ignore
  }
}

export function enqueueOfflineMutation(serverUrl: string, mutation: OfflineMutation): OfflineMutation[] {
  const queue = readOfflineQueue(serverUrl)
  queue.push(mutation)
  writeOfflineQueue(serverUrl, queue)
  return queue
}

export function buildLocalTaskFromCreate(tempId: string, input: TaskCreateInput, now = Date.now()): TaskRecord {
  return {
    id: tempId,
    title: input.title.trim(),
    note: input.note ?? '',
    projectId: input.projectId ?? null,
    priority: input.priority ?? 'medium',
    status: 'open',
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
