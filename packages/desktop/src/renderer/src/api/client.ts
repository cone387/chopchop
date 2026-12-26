import {
  parseTaskLocally,
  type AuthUser,
  type DashboardRange,
  type PersistentReminder,
  type PersistentReminderActionInput,
  type ServerWsEvent,
  type TaskBackupPreview,
  type TaskCreateInput,
  type TaskGroup,
  type TaskListOptions,
  type TaskListResult,
  type TaskParseProjectHint,
  type TaskParseResult,
  type TaskProject,
  type TaskRecord,
  type TaskSelectField,
  type TaskSelectFieldInput,
  type TaskSelectFieldUpdateInput,
  type TasksAPI,
  type TasksReminderEvent,
  type TaskUISettings,
  type TaskUpdateInput,
  type TaskView,
  type TaskViewInput,
  type UserCloudSettings
} from '@chopchop/shared'
import {
  ApiError,
  OFFLINE_TEMP_PREFIX,
  OfflineError,
  appendFailedMutations,
  applyQueueToListResult,
  buildLocalTaskFromCreate,
  clearFailedMutations,
  clearSnapshot,
  describeMutation,
  dropQueuedMutationsForTask,
  enqueueOfflineMutation,
  findCachedTask,
  isNetworkError,
  isOfflineError,
  isRetryableSyncError,
  isTempTaskId,
  readFailedMutations,
  readOfflineQueue,
  readSnapshot,
  remapQueuedTaskId,
  removeQueuedMutation,
  updateSnapshot,
  type FailedMutation,
  type NetworkState,
  type OfflineMutation,
  type OfflineSnapshot
} from './offlineCache'

import {
  ackAllLocalReminders,
  actOnLocalReminder,
  clearLocalReminders,
  isLocalReminderId,
  listLocalActiveReminders,
  listLocalReminderHistory,
  tickLocalReminders
} from './localReminders'
import {
  GUEST_USER_ID,
  LocalGuestTaskStore,
  isGuestModePersisted,
  setGuestModePersisted
} from './localGuestStore'

export type { FailedMutation, NetworkState }
export { ApiError, OfflineError, isOfflineError, GUEST_USER_ID }

export interface ChopChopClientState {
  serverUrl: string
  token: string | null
}

type ChangedListener = () => void
type ReminderEventListener = (payload: TasksReminderEvent) => void
type OpenPanelListener = (taskId?: string) => void
type PersistentReminderListener = (reminders: PersistentReminder[], activeCount: number) => void
type WsStatusListener = (connected: boolean) => void
type NetworkStateListener = (state: NetworkState) => void
type SyncFailedListener = (failed: FailedMutation[]) => void

declare const __CHOPCHOP_DEV_PROXY_TARGET__: string | undefined

export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000
const WS_RECONNECT_BASE_MS = 2_000
const WS_RECONNECT_MAX_MS = 30_000
const SYNC_RETRY_DELAYS_MS = [5_000, 15_000, 60_000, 180_000, 300_000]
const LOCAL_REMINDER_TICK_MS = 20_000
const OFFLINE_REMINDER_GRACE_MS = 45_000
const GUEST_REMINDER_SCOPE = 'local:guest'

interface RequestOptions extends RequestInit {
  /** Abort and treat as offline after this many ms. */
  timeoutMs?: number
  /** Don't broadcast "session expired" on 401 (used by auth endpoints themselves). */
  skipAuthHandling?: boolean
}

function lastUserKey(serverUrl: string): string {
  return `chopchop:offline-last-user:v1:${serverUrl}`
}

export class ChopChopClient {
  private serverUrl = 'https://gochopchop.com'
  /** Storage scope for offline data: `${serverUrl}#${userId}` once the user is known, so accounts never mix. */
  private scope = this.serverUrl
  private currentUserId: string | null = null
  private token: string | null = null
  private guestMode = false
  private readonly guestStore = new LocalGuestTaskStore()
  private ws: WebSocket | null = null
  private wsOpen = false
  private wsDisconnectedAt = 0
  private wsGeneration = 0
  private wsAttempts = 0
  private hasConnectedOnce = false
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private syncRetryTimer: ReturnType<typeof setTimeout> | null = null
  private localReminderTimer: ReturnType<typeof setInterval> | null = null
  private defaultReminderIntervalMinutes = 5
  private syncRetryAttempt = 0
  private disposed = true
  private flushing = false
  private flushRequested = false
  private unauthorizedNotified = false
  private aiConfigured = false
  private networkState: NetworkState = {
    offline: typeof navigator !== 'undefined' ? navigator.onLine === false : false,
    pendingCount: 0,
    failedCount: 0,
    syncing: false,
    lastSyncedAt: null
  }

  private readonly changedListeners = new Set<ChangedListener>()
  private readonly reminderListeners = new Set<ReminderEventListener>()
  private readonly openPanelListeners = new Set<OpenPanelListener>()
  private readonly persistentReminderListeners = new Set<PersistentReminderListener>()
  private readonly alertListeners = new Set<(reminder: PersistentReminder) => void>()
  private readonly wsStatusListeners = new Set<WsStatusListener>()
  private readonly reconnectListeners = new Set<() => void>()
  private readonly networkListeners = new Set<NetworkStateListener>()
  private readonly unauthorizedListeners = new Set<() => void>()
  private readonly syncFailedListeners = new Set<SyncFailedListener>()
  private readonly pendingBackups = new Map<string, string>()

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('offline', () => {
        this.setNetworkState({ offline: true })
      })
      window.addEventListener('online', () => {
        this.setNetworkState({ offline: false })
        if (!this.disposed) this.reconnectNow()
      })
    }
  }

  // ---- State & listeners ----

  private setNetworkState(patch: Partial<NetworkState>) {
    const next = { ...this.networkState, ...patch }
    const changed = (Object.keys(next) as (keyof NetworkState)[]).some(k => next[k] !== this.networkState[k])
    this.networkState = next
    if (!changed) return
    for (const fn of this.networkListeners) fn(this.networkState)
  }

  getNetworkState(): NetworkState {
    return this.networkState
  }

  onNetworkState(listener: NetworkStateListener): () => void {
    this.networkListeners.add(listener)
    listener(this.networkState)
    return () => this.networkListeners.delete(listener)
  }

  /** Fired once per session when the server rejects our credentials (token expired / revoked). */
  onUnauthorized(listener: () => void): () => void {
    this.unauthorizedListeners.add(listener)
    return () => this.unauthorizedListeners.delete(listener)
  }

  /** Fired when queued offline edits were permanently rejected by the server. */
  onSyncFailed(listener: SyncFailedListener): () => void {
    this.syncFailedListeners.add(listener)
    return () => this.syncFailedListeners.delete(listener)
  }

  private emitUnauthorized() {
    if (this.unauthorizedNotified) return
    this.unauthorizedNotified = true
    this.stopWs()
    for (const fn of this.unauthorizedListeners) fn()
  }

  private emitChanged() {
    for (const fn of this.changedListeners) fn()
  }

  private refreshQueueCounts() {
    this.setNetworkState({
      pendingCount: readOfflineQueue(this.scope).length,
      failedCount: readFailedMutations(this.scope).length
    })
  }

  configure(state: ChopChopClientState) {
    this.serverUrl = state.serverUrl.replace(/\/+$/, '')
    this.token = state.token
    this.unauthorizedNotified = false
    let lastUser: string | null = null
    try { lastUser = localStorage.getItem(lastUserKey(this.serverUrl)) } catch { /* ignore */ }
    this.scope = lastUser ? `${this.serverUrl}#${lastUser}` : this.serverUrl
    const snap = readSnapshot(this.scope)
    this.setNetworkState({ lastSyncedAt: snap?.updatedAt ?? null })
    this.refreshQueueCounts()
  }

  /** Bind offline storage to the signed-in user so another account on the same machine never sees / syncs it. */
  private setUserScope(userId: string) {
    this.currentUserId = userId
    const scope = `${this.serverUrl}#${userId}`
    if (scope === this.scope) return
    // One-time migration of data cached before offline storage was per-user.
    const legacy = readSnapshot(this.serverUrl)
    if (legacy?.user?.id === userId) {
      try {
        for (const prefix of ['chopchop:offline-snapshot:v1:', 'chopchop:offline-queue:v1:', 'chopchop:offline-failed:v1:']) {
          const raw = localStorage.getItem(prefix + this.serverUrl)
          if (raw !== null && localStorage.getItem(prefix + scope) === null) localStorage.setItem(prefix + scope, raw)
          localStorage.removeItem(prefix + this.serverUrl)
        }
      } catch { /* ignore */ }
    }
    this.scope = scope
    try { localStorage.setItem(lastUserKey(this.serverUrl), userId) } catch { /* ignore */ }
    const snap = readSnapshot(this.scope)
    this.setNetworkState({ lastSyncedAt: snap?.updatedAt ?? null })
    this.refreshQueueCounts()
  }

  getServerUrl(): string {
    return this.serverUrl
  }

  hasToken(): boolean {
    return Boolean(this.token)
  }

  isAiConfigured(): boolean {
    return this.aiConfigured
  }

  isGuestMode(): boolean {
    return this.guestMode
  }

  hasPersistedGuestMode(): boolean {
    return isGuestModePersisted()
  }

  hasGuestDataToMigrate(): boolean {
    return this.guestStore.hasUserCreatedData()
  }

  setDefaultReminderIntervalMinutes(minutes: number): void {
    if (Number.isFinite(minutes) && minutes >= 1 && minutes <= 1440) {
      this.defaultReminderIntervalMinutes = Math.round(minutes)
    }
  }

  enterGuestMode(): AuthUser {
    this.guestMode = true
    setGuestModePersisted(true)
    this.disconnectWs()
    this.setNetworkState({ offline: false, pendingCount: 0, failedCount: 0, syncing: false, lastSyncedAt: null })
    this.startLocalReminderMonitor()
    this.tickLocalReminderFallback()
    this.emitChanged()
    return { id: GUEST_USER_ID, name: '本地试用', preferredUsername: 'local' }
  }

  exitGuestMode(clearData = false): void {
    this.guestMode = false
    setGuestModePersisted(false)
    this.stopLocalReminderMonitor()
    if (clearData) {
      this.guestStore.clear()
      clearLocalReminders(GUEST_REMINDER_SCOPE)
    }
    window.chopchopDesktop?.setActiveReminderCount(0)
    window.chopchopDesktop?.setTrayTaskCounts?.({ overdueCount: 0, unplannedCount: 0 })
  }

  /** Non-destructively imports tasks/projects/groups created during local trial into the active cloud account. */
  async migrateGuestDataToCloud(): Promise<{ importedTasks: number; importedProjects: number }> {
    const snap = this.guestStore.getMigrationSnapshot()
    const groupIdMap = new Map<string, string>()
    const projectIdMap = new Map<string, string>()
    let importedProjects = 0
    let importedTasks = 0

    for (const g of snap.groups) {
      const created = await this.request<TaskGroup>('/api/groups', {
        method: 'POST',
        body: JSON.stringify({ name: g.name })
      })
      groupIdMap.set(g.id, created.id)
      if (g.icon || g.color) {
        await this.request(`/api/groups/${encodeURIComponent(created.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ icon: g.icon ?? null, color: g.color ?? null })
        }).catch(() => {})
      }
    }

    for (const p of snap.projects) {
      const mappedGroupId = p.groupId ? (groupIdMap.get(p.groupId) ?? null) : null
      const created = await this.request<TaskProject>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({ name: p.name, groupId: mappedGroupId })
      })
      projectIdMap.set(p.id, created.id)
      importedProjects++
      if (p.icon || p.color || p.isFavorite || p.excludeFromUnplanned || p.archivedAt) {
        await this.request(`/api/projects/${encodeURIComponent(created.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...(p.icon || p.color ? { icon: p.icon ?? null, color: p.color ?? null } : {}),
            ...(p.isFavorite ? { isFavorite: true } : {}),
            ...(p.excludeFromUnplanned ? { excludeFromUnplanned: true } : {}),
            ...(p.archivedAt ? { archived: true } : {})
          })
        }).catch(() => {})
      }
    }

    const cloudProjects = await this.request<TaskProject[]>('/api/projects')
    const defaultCloudProjectId = cloudProjects.find(p => p.isDefault && !p.archivedAt)?.id ?? cloudProjects[0]?.id ?? null

    for (const t of snap.tasks) {
      const targetProjectId = t.projectId ? (projectIdMap.get(t.projectId) ?? defaultCloudProjectId) : defaultCloudProjectId
      const created = await this.request<TaskRecord>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: t.title,
          note: t.note,
          projectId: targetProjectId,
          priority: t.priority,
          startAt: t.startAt ?? null,
          dueAt: t.dueAt,
          reminderTimes: (t.reminders ?? []).filter(r => r.firedAt == null && r.at > Date.now()).map(r => r.at),
          recurrence: t.recurrence,
          repeatRule: t.repeatRule ?? null,
          checklist: (t.checklist ?? []).map(c => ({ ...c, id: crypto.randomUUID() }))
        })
      })
      if (t.status !== 'open') {
        await this.request(`/api/tasks/${encodeURIComponent(created.id)}/status`, {
          method: 'POST',
          body: JSON.stringify({ status: t.status, scope: 'single' })
        }).catch(() => {})
      }
      importedTasks++
    }

    this.guestStore.clear()
    clearLocalReminders(GUEST_REMINDER_SCOPE)
    this.emitChanged()
    return { importedTasks, importedProjects }
  }

  private startLocalReminderMonitor(): void {
    if (this.localReminderTimer) return
    this.localReminderTimer = setInterval(() => {
      this.tickLocalReminderFallback()
    }, LOCAL_REMINDER_TICK_MS)
  }

  private stopLocalReminderMonitor(): void {
    if (this.localReminderTimer) {
      clearInterval(this.localReminderTimer)
      this.localReminderTimer = null
    }
  }

  private dispatchLocalAlerts(alerts: PersistentReminder[], activeCount: number): void {
    if (!alerts.length) return
    if (alerts.length > 3) {
      const latest = alerts[alerts.length - 1]
      const summaryReminder: PersistentReminder = {
        ...latest,
        title: `你有 ${activeCount} 条待处理持续提醒`,
        subtitle: `包含「${latest.title}」等`
      }
      window.chopchopDesktop?.notifyReminder({
        title: 'ChopChop 持续提醒',
        body: `${summaryReminder.title} · ${summaryReminder.subtitle}`,
        taskId: summaryReminder.taskId
      })
      for (const fn of this.alertListeners) fn(summaryReminder)
      return
    }
    for (const r of alerts) {
      const body = r.subtitle ? `${r.title} · ${r.subtitle}` : r.title
      window.chopchopDesktop?.notifyReminder({
        title: r.notifyCount > 1 ? `ChopChop 持续提醒（第 ${r.notifyCount} 次）` : 'ChopChop 任务提醒',
        body,
        taskId: r.taskId
      })
      for (const fn of this.alertListeners) fn(r)
      for (const fn of this.reminderListeners) {
        fn({ task: { id: r.taskId, title: r.title, dueAt: r.dueAt, priority: r.priority } })
      }
    }
  }

  private refreshRemindersIfWsClosed(): void {
    if (this.disposed || this.wsOpen || this.guestMode || this.networkState.offline) return
    void this.listPersistentReminders()
      .then(res => {
        window.chopchopDesktop?.setActiveReminderCount(res.activeCount)
        for (const fn of this.persistentReminderListeners) fn(res.reminders, res.activeCount)
      })
      .catch(() => {})
  }

  /** Evaluates due reminders locally when in guest mode or when offline / disconnected from cloud WS. */
  tickLocalReminderFallback(now = Date.now()): void {
    if (this.guestMode) {
      const res = tickLocalReminders(
        GUEST_REMINDER_SCOPE,
        GUEST_USER_ID,
        this.guestStore.getOpenTasks(),
        now,
        this.defaultReminderIntervalMinutes
      )
      if (res.changed || res.alerts.length > 0) {
        window.chopchopDesktop?.setActiveReminderCount(res.activeCount)
        for (const fn of this.persistentReminderListeners) fn(res.reminders, res.activeCount)
        this.dispatchLocalAlerts(res.alerts, res.activeCount)
      }
      return
    }

    if (this.disposed || this.wsOpen) return
    const disconnectedLongEnough = this.wsDisconnectedAt > 0 && now - this.wsDisconnectedAt >= OFFLINE_REMINDER_GRACE_MS
    if (!this.networkState.offline && !disconnectedLongEnough) return

    const snap = readSnapshot(this.scope)
    if (!snap?.list) return
    const merged = applyQueueToListResult(snap.list, readOfflineQueue(this.scope))
    const res = tickLocalReminders(
      this.scope,
      this.currentUserId ?? snap.user?.id ?? 'offline',
      merged.open,
      now,
      this.defaultReminderIntervalMinutes
    )
    if (res.changed || res.alerts.length > 0) {
      window.chopchopDesktop?.setActiveReminderCount(res.activeCount)
      for (const fn of this.persistentReminderListeners) fn(res.reminders, res.activeCount)
      this.dispatchLocalAlerts(res.alerts, res.activeCount)
    }
  }

  async parseTaskNaturalLanguage(input: {
    text: string
    defaultProjectId?: string | null
    projects?: TaskParseProjectHint[]
  }): Promise<TaskParseResult> {
    const now = Date.now()
    const timezoneOffsetMinutes = -new Date(now).getTimezoneOffset()
    if (this.guestMode || this.networkState.offline) {
      return parseTaskLocally({ ...input, now, timezoneOffsetMinutes })
    }
    try {
      return await this.request<TaskParseResult>('/api/tasks/parse', {
        method: 'POST',
        timeoutMs: 10_000,
        body: JSON.stringify({
          text: input.text,
          now,
          timezoneOffsetMinutes,
          defaultProjectId: input.defaultProjectId ?? null
        })
      })
    } catch {
      return parseTaskLocally({ ...input, now, timezoneOffsetMinutes })
    }
  }

  // ---- HTTP ----

  /**
   * In `electron-vite dev` (desktop dev mode), the renderer is served from `http://localhost:5173`,
   * so direct cross-origin fetches to production `https://gochopchop.com` are rejected by CORS.
   * When targeting the configured Vite proxy target in dev mode, route HTTP/WS through the
   * same-origin Vite dev proxy while keeping `this.serverUrl` intact for storage scopes and links.
   */
  private shouldUseDevProxy(): boolean {
    if (typeof window === 'undefined') return false
    if (!import.meta.env?.DEV) return false
    const loc = window.location
    if (!loc || (loc.protocol !== 'http:' && loc.protocol !== 'https:')) return false
    const proxyTarget = typeof __CHOPCHOP_DEV_PROXY_TARGET__ === 'string'
      ? __CHOPCHOP_DEV_PROXY_TARGET__.replace(/\/+$/, '')
      : ''
    return Boolean(proxyTarget) && this.serverUrl === proxyTarget && loc.origin !== proxyTarget
  }

  private resolveHttpUrl(path: string): string {
    return this.shouldUseDevProxy() ? path : `${this.serverUrl}${path}`
  }

  private resolveWsBaseUrl(): string {
    const base = this.shouldUseDevProxy() ? window.location.origin : this.serverUrl
    return `${base.replace(/^http/, 'ws')}/ws`
  }

  private async request<T>(path: string, init: RequestOptions = {}): Promise<T> {
    const { timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS, skipAuthHandling = false, ...fetchInit } = init
    const isDesktop = typeof window !== 'undefined' && Boolean(window.chopchopDesktop)
    const headers: Record<string, string> = {
      ...(fetchInit.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {})
    }
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeoutMs)
    try {
      let res: Response
      try {
        res = await fetch(this.resolveHttpUrl(path), {
          ...fetchInit,
          signal: controller.signal,
          credentials: isDesktop ? 'omit' : 'include',
          headers: { ...headers, ...(fetchInit.headers as Record<string, string> | undefined) }
        })
      } catch (err) {
        if (timedOut || isNetworkError(err)) {
          this.setNetworkState({ offline: true })
          throw new OfflineError(timedOut ? '连接服务器超时，请检查网络后重试。' : undefined)
        }
        throw err
      }
      if (this.networkState.offline) {
        this.setNetworkState({ offline: false })
      }
      if (!res.ok) {
        let msg = `请求失败 (${res.status})`
        try {
          const data = (await res.json()) as { error?: string }
          if (data?.error) msg = data.error
        } catch { /* non-JSON error body */ }
        if (res.status === 401 && !skipAuthHandling) this.emitUnauthorized()
        throw new ApiError(msg, res.status)
      }
      if (res.status === 204) return undefined as T
      let text: string
      try {
        text = await res.text()
      } catch (err) {
        if (timedOut || isNetworkError(err)) {
          this.setNetworkState({ offline: true })
          throw new OfflineError(timedOut ? '连接服务器超时，请检查网络后重试。' : undefined)
        }
        throw err
      }
      if (!text) return undefined as T
      try {
        return JSON.parse(text) as T
      } catch {
        throw new ApiError('服务器返回了无法识别的数据。', res.status)
      }
    } finally {
      clearTimeout(timer)
    }
  }

  // ---- Offline queue sync ----

  /** Sends one queued mutation. Returns the real id for creates. Throws on failure. */
  private async syncMutation(item: OfflineMutation): Promise<string | void> {
    if (item.kind === 'create') {
      const created = await this.request<TaskRecord>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify(item.input)
      })
      return created.id
    }
    if (isTempTaskId(item.taskId)) {
      throw new ApiError('关联的离线新建任务未能同步。', 0)
    }
    const path = `/api/tasks/${encodeURIComponent(item.taskId)}`
    if (item.kind === 'remove') {
      await this.request(path, { method: 'DELETE' })
      return
    }
    // Re-read the server copy so we never act on a task that changed/vanished meanwhile.
    const current = await this.request<TaskRecord | null>(path)
    if (!current) throw new ApiError('任务已在其他设备上被删除。', 404)
    if (item.kind === 'update') {
      // Patches only carry the fields edited offline; drop stale expectedUpdatedAt so consecutive offline edits don't self-conflict.
      const { expectedUpdatedAt: _stale, ...replayPatch } = item.patch
      await this.request(path, { method: 'PATCH', body: JSON.stringify(replayPatch) })
    } else if (item.kind === 'complete') {
      if (current.status !== 'done') await this.request(`${path}/complete`, { method: 'POST' })
    } else if (item.kind === 'reopen') {
      if (current.status !== 'open') await this.request(`${path}/reopen`, { method: 'POST' })
    } else if (item.kind === 'setStatus') {
      if (current.status !== item.status) {
        await this.request(`${path}/status`, {
          method: 'POST',
          body: JSON.stringify({ status: item.status, scope: item.scope ?? 'single' })
        })
      }
    } else if (item.kind === 'checklist') {
      const entry = current.checklist?.find(c => c.id === item.itemId)
      if (!entry) throw new ApiError('该子项已在其他设备上被删除。', 404)
      if (entry.done !== item.done) {
        await this.request(`${path}/checklist/${encodeURIComponent(item.itemId)}`, {
          method: 'POST',
          body: JSON.stringify({ done: item.done })
        })
      }
    }
  }

  private mutationTitle(item: OfflineMutation): string {
    if (item.kind === 'create') return item.input.title
    if (item.kind === 'update' && item.patch.title) return item.patch.title
    return findCachedTask(this.scope, item.taskId)?.title || '未命名任务'
  }

  private scheduleSyncRetry() {
    if (this.syncRetryTimer || this.disposed) return
    const delay = SYNC_RETRY_DELAYS_MS[Math.min(this.syncRetryAttempt, SYNC_RETRY_DELAYS_MS.length - 1)]
    this.syncRetryAttempt++
    this.syncRetryTimer = setTimeout(() => {
      this.syncRetryTimer = null
      void this.flushOfflineQueue().then(synced => { if (synced) this.emitChanged() })
    }, delay)
  }

  /**
   * Replays queued offline mutations in order.
   * - Transient failures (offline, timeout, 401, 429, 5xx) stop the run and keep the rest queued for a later retry.
   * - Permanent rejections (other 4xx, task deleted elsewhere) are moved to a visible "failed" list, never dropped silently.
   * Every step is persisted immediately, and the queue is re-read each iteration so edits made during a sync are kept.
   */
  async flushOfflineQueue(): Promise<boolean> {
    if (this.flushing) {
      this.flushRequested = true
      return false
    }
    if (!readOfflineQueue(this.scope).length) {
      this.refreshQueueCounts()
      return false
    }
    this.flushing = true
    this.setNetworkState({ syncing: true })
    let syncedAny = false
    let transient = false
    const failed: FailedMutation[] = []
    const scope = this.scope
    try {
      for (let guard = 0; guard < 5000; guard++) {
        const item = readOfflineQueue(scope)[0]
        if (!item) break
        try {
          const realId = await this.syncMutation(item)
          if (item.kind === 'create' && typeof realId === 'string') {
            remapQueuedTaskId(scope, item.tempId, realId)
          }
          removeQueuedMutation(scope, item.id)
          syncedAny = true
        } catch (err) {
          if (isRetryableSyncError(err)) {
            transient = true
            break
          }
          const now = Date.now()
          const title = this.mutationTitle(item)
          const reason = err instanceof Error ? err.message : String(err)
          removeQueuedMutation(scope, item.id)
          failed.push({ mutation: item, title, reason, failedAt: now })
          if (item.kind === 'create') {
            for (const dep of dropQueuedMutationsForTask(scope, item.tempId)) {
              failed.push({ mutation: dep, title, reason: '所属的新建任务同步失败。', failedAt: now })
            }
          }
        }
      }
    } finally {
      this.flushing = false
      if (failed.length) appendFailedMutations(scope, failed)
      this.setNetworkState({
        syncing: false,
        ...(syncedAny ? { lastSyncedAt: Date.now() } : {})
      })
      this.refreshQueueCounts()
    }
    if (failed.length) {
      for (const fn of this.syncFailedListeners) fn(failed)
    }
    if (transient && readOfflineQueue(scope).length) {
      this.scheduleSyncRetry()
    } else {
      this.syncRetryAttempt = 0
    }
    if (this.flushRequested) {
      this.flushRequested = false
      if (!transient) return (await this.flushOfflineQueue()) || syncedAny
    }
    return syncedAny
  }

  getFailedMutations(): FailedMutation[] {
    return readFailedMutations(this.scope)
  }

  dismissFailedMutations(mutationIds?: string[]) {
    clearFailedMutations(this.scope, mutationIds)
    this.refreshQueueCounts()
  }

  /** Put a failed mutation back into the queue and try again. */
  retryFailedMutation(mutationId: string) {
    const entry = readFailedMutations(this.scope).find(f => f.mutation.id === mutationId)
    if (!entry) return
    clearFailedMutations(this.scope, [mutationId])
    enqueueOfflineMutation(this.scope, entry.mutation)
    this.refreshQueueCounts()
    void this.flushOfflineQueue().then(synced => { if (synced) this.emitChanged() })
  }

  describeFailed(entry: FailedMutation): string {
    return `${describeMutation(entry.mutation)}「${entry.title}」`
  }

  private enqueue(mutation: OfflineMutation): OfflineMutation[] {
    const q = enqueueOfflineMutation(this.scope, mutation)
    this.setNetworkState({ pendingCount: q.length })
    // If we're actually online (e.g. editing a task created offline before sync finished), sync right away.
    if (!this.networkState.offline) void this.flushOfflineQueue().then(synced => { if (synced) this.emitChanged() })
    return q
  }

  // ---- Auth ----

  async getMe(): Promise<{ authenticated: boolean; user: AuthUser | null; oidcConfigured: boolean; devAuthBypass: boolean; aiConfigured?: boolean }> {
    try {
      const res = await this.request<{ authenticated: boolean; user: AuthUser | null; oidcConfigured: boolean; devAuthBypass: boolean; aiConfigured?: boolean }>('/auth/me', {
        skipAuthHandling: true,
        timeoutMs: 10_000
      })
      this.aiConfigured = Boolean(res.aiConfigured)
      if (res.authenticated && res.user) {
        this.unauthorizedNotified = false
        this.setUserScope(res.user.id)
        updateSnapshot(this.scope, { user: res.user })
      }
      return res
    } catch (err) {
      // Unreachable server or server outage (5xx from a proxy): fall back to the cached account so the app stays usable.
      if (isOfflineError(err) || (err instanceof ApiError && err.status >= 500)) {
        const snap = readSnapshot(this.scope)
        const canOfflineResume = Boolean(snap?.user) && (!window.chopchopDesktop || Boolean(this.token))
        if (canOfflineResume && snap?.user) {
          this.setNetworkState({ offline: true })
          return { authenticated: true, user: snap.user, oidcConfigured: true, devAuthBypass: false, aiConfigured: false }
        }
      }
      throw err
    }
  }

  async exchangeCode(code: string, deviceName = 'ChopChop Desktop'): Promise<{ token: string; user: AuthUser }> {
    const res = await this.request<{ token: string; user: AuthUser }>('/auth/exchange', {
      method: 'POST',
      skipAuthHandling: true,
      body: JSON.stringify({ code, deviceName })
    })
    this.applyAuthenticatedSession(res)
    return res
  }

  private applyAuthenticatedSession(res: { token?: string; user: AuthUser }) {
    if (res.token) this.token = res.token
    this.unauthorizedNotified = false
    this.setUserScope(res.user.id)
    updateSnapshot(this.scope, { user: res.user })
  }

  async loginWithPassword(
    email: string,
    password: string
  ): Promise<{ mfaRequired?: false; token?: string; user: AuthUser } | { mfaRequired: true; mfaToken: string; deviceClasses: string[] }> {
    const client = window.chopchopDesktop ? 'desktop' : 'web'
    const res = await this.request<
      { mfaRequired?: false; token?: string; user: AuthUser } | { mfaRequired: true; mfaToken: string; deviceClasses: string[] }
    >('/auth/password-login', {
      method: 'POST',
      skipAuthHandling: true,
      body: JSON.stringify({ email, password, client, deviceName: 'ChopChop Desktop' })
    })
    if (!('mfaRequired' in res && res.mfaRequired)) {
      this.applyAuthenticatedSession(res as { token?: string; user: AuthUser })
    }
    return res
  }

  async sendLoginOtp(email: string): Promise<{ ok: boolean; otpToken: string; cooldownSeconds: number }> {
    return this.request<{ ok: boolean; otpToken: string; cooldownSeconds: number }>('/auth/otp-login/send', {
      method: 'POST',
      skipAuthHandling: true,
      body: JSON.stringify({ email })
    })
  }

  async verifyLoginOtp(otpToken: string, code: string): Promise<{ token?: string; user: AuthUser }> {
    const client = window.chopchopDesktop ? 'desktop' : 'web'
    const res = await this.request<{ token?: string; user: AuthUser }>('/auth/otp-login/verify', {
      method: 'POST',
      skipAuthHandling: true,
      body: JSON.stringify({ otpToken, code, client, deviceName: 'ChopChop Desktop' })
    })
    this.applyAuthenticatedSession(res)
    return res
  }

  async verifyMfa(mfaToken: string, code: string): Promise<{ token?: string; user: AuthUser }> {
    const client = window.chopchopDesktop ? 'desktop' : 'web'
    const res = await this.request<{ token?: string; user: AuthUser }>('/auth/mfa-verify', {
      method: 'POST',
      skipAuthHandling: true,
      body: JSON.stringify({ mfaToken, code, client, deviceName: 'ChopChop Desktop' })
    })
    this.applyAuthenticatedSession(res)
    return res
  }

  async registerWithEmail(input: {
    email: string
    name?: string
    password: string
  }): Promise<{
    ok: boolean
    verificationMethod?: 'otp' | 'link' | 'none'
    requiresEmailVerification: boolean
    registerToken?: string
    cooldownSeconds?: number
    message: string
  }> {
    return this.request<{
      ok: boolean
      verificationMethod?: 'otp' | 'link' | 'none'
      requiresEmailVerification: boolean
      registerToken?: string
      cooldownSeconds?: number
      message: string
    }>('/auth/register', {
      method: 'POST',
      skipAuthHandling: true,
      body: JSON.stringify(input)
    })
  }

  async verifyRegisterOtp(registerToken: string, code: string): Promise<{ token?: string; user: AuthUser }> {
    const client = window.chopchopDesktop ? 'desktop' : 'web'
    const res = await this.request<{ token?: string; user: AuthUser }>('/auth/register/verify', {
      method: 'POST',
      skipAuthHandling: true,
      body: JSON.stringify({ registerToken, code, client, deviceName: 'ChopChop Desktop' })
    })
    this.applyAuthenticatedSession(res)
    return res
  }

  async forgotPassword(email: string): Promise<{ ok: boolean; message: string }> {
    return this.request<{ ok: boolean; message: string }>('/auth/forgot-password', {
      method: 'POST',
      skipAuthHandling: true,
      body: JSON.stringify({ email })
    })
  }

  /** Signs out and wipes this account's local cache (callers should warn first if there are unsynced edits). */
  async logout(): Promise<void> {
    if (this.guestMode) {
      this.exitGuestMode(false)
      return
    }
    try {
      await this.request('/auth/logout', { method: 'POST', skipAuthHandling: true, timeoutMs: 5_000 })
    } catch {
      // Server unreachable: the token is still forgotten locally below.
    } finally {
      clearSnapshot(this.scope)
      clearLocalReminders(this.scope)
      try { localStorage.removeItem(lastUserKey(this.serverUrl)) } catch { /* ignore */ }
      this.scope = this.serverUrl
      this.currentUserId = null
      this.disconnectWs()
      this.token = null
      this.setNetworkState({ pendingCount: 0, failedCount: 0, syncing: false, lastSyncedAt: null })
    }
  }

  /** Permanently deletes the signed-in user's cloud account data and clears all local state. */
  async deleteAccount(): Promise<void> {
    await this.request<{ ok: boolean }>('/api/account', {
      method: 'DELETE',
      body: JSON.stringify({ confirm: 'DELETE' }),
      timeoutMs: 30_000
    })
    clearSnapshot(this.scope)
    clearLocalReminders(this.scope)
    try { localStorage.removeItem(lastUserKey(this.serverUrl)) } catch { /* ignore */ }
    this.scope = this.serverUrl
    this.currentUserId = null
    this.disconnectWs()
    this.token = null
    this.setNetworkState({ pendingCount: 0, failedCount: 0, syncing: false, lastSyncedAt: null })
  }

  /** Session expired: forget the token but KEEP the offline queue so edits sync after signing in again. */
  expireSession() {
    this.disconnectWs()
    this.token = null
  }

  // ---- Persistent Reminders ----

  async listPersistentReminders(): Promise<{ reminders: PersistentReminder[]; activeCount: number }> {
    if (this.guestMode) {
      return listLocalActiveReminders(GUEST_REMINDER_SCOPE)
    }
    try {
      return await this.request('/api/reminders')
    } catch (err) {
      if (isOfflineError(err)) {
        const local = listLocalActiveReminders(this.scope)
        if (local.reminders.length > 0) return local
      }
      throw err
    }
  }

  async listReminderHistory(limit = 60): Promise<{ reminders: PersistentReminder[] }> {
    if (this.guestMode) {
      return { reminders: listLocalReminderHistory(GUEST_REMINDER_SCOPE, limit) }
    }
    try {
      return await this.request(`/api/reminders/history?limit=${encodeURIComponent(String(limit))}`)
    } catch (err) {
      if (isOfflineError(err)) {
        return { reminders: listLocalReminderHistory(this.scope, limit) }
      }
      throw err
    }
  }

  async actOnReminder(id: string, input: PersistentReminderActionInput): Promise<PersistentReminder> {
    if (this.guestMode || isLocalReminderId(id)) {
      const targetScope = this.guestMode ? GUEST_REMINDER_SCOPE : this.scope
      const updated = actOnLocalReminder(targetScope, id, input)
      if (input.action === 'done') {
        try {
          if (this.guestMode) {
            if (updated.checklistItemId) this.guestStore.setChecklistItemDone(updated.taskId, updated.checklistItemId, true)
            else this.guestStore.complete(updated.taskId)
          } else {
            const api = this.createTasksAPI()
            if (updated.checklistItemId) await api.setChecklistItemDone(updated.taskId, updated.checklistItemId, true)
            else await api.complete(updated.taskId)
          }
          this.emitChanged()
        } catch {
          // Task may already be completed or deleted
        }
      }
      const active = listLocalActiveReminders(targetScope)
      window.chopchopDesktop?.setActiveReminderCount(active.activeCount)
      for (const fn of this.persistentReminderListeners) fn(active.reminders, active.activeCount)
      return updated
    }
    return this.request(`/api/reminders/${encodeURIComponent(id)}/act`, {
      method: 'POST',
      body: JSON.stringify(input)
    })
  }

  async ackAllReminders(): Promise<{ count: number }> {
    if (this.guestMode) {
      const count = ackAllLocalReminders(GUEST_REMINDER_SCOPE)
      window.chopchopDesktop?.setActiveReminderCount(0)
      for (const fn of this.persistentReminderListeners) fn([], 0)
      return { count }
    }
    try {
      return await this.request('/api/reminders/ack-all', { method: 'POST' })
    } catch (err) {
      if (isOfflineError(err)) {
        const count = ackAllLocalReminders(this.scope)
        window.chopchopDesktop?.setActiveReminderCount(0)
        for (const fn of this.persistentReminderListeners) fn([], 0)
        return { count }
      }
      throw err
    }
  }

  async getCloudSettings(): Promise<UserCloudSettings> {
    if (this.guestMode) return { defaultReminderIntervalMinutes: this.defaultReminderIntervalMinutes }
    const s = await this.request<UserCloudSettings>('/api/settings')
    this.setDefaultReminderIntervalMinutes(s.defaultReminderIntervalMinutes)
    return s
  }

  async updateCloudSettings(patch: Partial<UserCloudSettings>): Promise<UserCloudSettings> {
    if (patch.defaultReminderIntervalMinutes !== undefined) {
      this.setDefaultReminderIntervalMinutes(patch.defaultReminderIntervalMinutes)
    }
    if (this.guestMode) return { defaultReminderIntervalMinutes: this.defaultReminderIntervalMinutes }
    return this.request('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch)
    })
  }

  onPersistentReminders(listener: PersistentReminderListener): () => void {
    this.persistentReminderListeners.add(listener)
    return () => this.persistentReminderListeners.delete(listener)
  }

  onReminderAlert(listener: (reminder: PersistentReminder) => void): () => void {
    this.alertListeners.add(listener)
    return () => this.alertListeners.delete(listener)
  }

  onReconnected(listener: () => void): () => void {
    this.reconnectListeners.add(listener)
    return () => this.reconnectListeners.delete(listener)
  }

  onWsStatus(listener: WsStatusListener): () => void {
    this.wsStatusListeners.add(listener)
    return () => this.wsStatusListeners.delete(listener)
  }

  emitOpenPanel(taskId?: string) {
    for (const fn of this.openPanelListeners) fn(taskId)
  }

  // ---- WebSocket ----

  connectWs() {
    if (this.guestMode) return
    this.disposed = false
    this.wsAttempts = 0
    this.wsDisconnectedAt = Date.now()
    this.startLocalReminderMonitor()
    void this.openWs()
  }

  /** Force an immediate reconnect + sync (network came back, machine resumed from sleep, user pressed retry). */
  reconnectNow() {
    if (this.disposed || this.guestMode) return
    this.wsAttempts = 0
    void this.openWs()
  }

  private stopWs() {
    this.wsGeneration++
    this.wsOpen = false
    this.wsDisconnectedAt = Date.now()
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.syncRetryTimer) {
      clearTimeout(this.syncRetryTimer)
      this.syncRetryTimer = null
    }
    const ws = this.ws
    this.ws = null
    if (ws) {
      try { ws.close() } catch { /* ignore */ }
    }
    for (const fn of this.wsStatusListeners) fn(false)
  }

  disconnectWs() {
    this.disposed = true
    this.stopWs()
    if (!this.guestMode) this.stopLocalReminderMonitor()
  }

  private scheduleReconnect() {
    if (this.disposed || this.reconnectTimer) return
    const delay = Math.min(WS_RECONNECT_MAX_MS, WS_RECONNECT_BASE_MS * 2 ** Math.min(this.wsAttempts, 4))
    this.wsAttempts++
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      void this.openWs()
    }, delay)
  }

  private async buildWsUrl(): Promise<string | null> {
    const wsBase = this.resolveWsBaseUrl()
    if (!this.token) return wsBase
    // Exchange the long-lived device token for a short-lived single-use ticket so it never appears in URLs / logs.
    try {
      const { ticket } = await this.request<{ ticket: string }>('/api/ws-ticket', { method: 'POST', timeoutMs: 10_000 })
      return `${wsBase}?ticket=${encodeURIComponent(ticket)}`
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        // Older self-hosted servers without ticket support
        return `${wsBase}?token=${encodeURIComponent(this.token)}`
      }
      if (err instanceof ApiError && err.status === 401) return null // session expired, already broadcast
      this.scheduleReconnect()
      return null
    }
  }

  private async openWs() {
    if (this.disposed) return
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    const generation = ++this.wsGeneration
    const previous = this.ws
    this.ws = null
    if (previous) {
      try { previous.close() } catch { /* ignore */ }
    }

    const url = await this.buildWsUrl()
    if (!url || this.disposed || generation !== this.wsGeneration) return

    let ws: WebSocket
    try {
      ws = new WebSocket(url)
    } catch {
      this.scheduleReconnect()
      return
    }
    this.ws = ws
    const isCurrent = () => this.ws === ws && generation === this.wsGeneration

    ws.onopen = () => {
      if (!isCurrent()) return
      const isReconnect = this.hasConnectedOnce
      this.hasConnectedOnce = true
      this.wsOpen = true
      this.wsDisconnectedAt = 0
      this.wsAttempts = 0
      // Cloud connection is live: clear synthetic offline fallback reminders so cloud reminders take over cleanly.
      clearLocalReminders(this.scope)
      for (const fn of this.wsStatusListeners) fn(true)
      this.setNetworkState({ offline: false })
      void this.flushOfflineQueue().finally(() => {
        // Always refresh after a (re)connect: we may have missed tasks:changed events while disconnected.
        if (isReconnect) {
          this.emitChanged()
          for (const fn of this.reconnectListeners) fn()
        }
      })
    }

    ws.onmessage = event => {
      if (!isCurrent()) return
      let msg: ServerWsEvent
      try {
        msg = JSON.parse(String(event.data)) as ServerWsEvent
      } catch {
        return // ignore malformed frames
      }
      if (msg.type === 'tasks:changed') {
        this.emitChanged()
      } else if (msg.type === 'reminders:changed') {
        window.chopchopDesktop?.setActiveReminderCount(msg.activeCount)
        for (const fn of this.persistentReminderListeners) fn(msg.reminders, msg.activeCount)
      } else if (msg.type === 'reminders:alert') {
        window.chopchopDesktop?.setActiveReminderCount(msg.activeCount)
        const body = msg.reminder.subtitle
          ? `${msg.reminder.title} · ${msg.reminder.subtitle}`
          : msg.reminder.title
        window.chopchopDesktop?.notifyReminder({
          title: msg.reminder.notifyCount > 1
            ? `ChopChop 持续提醒（第 ${msg.reminder.notifyCount} 次）`
            : 'ChopChop 任务提醒',
          body,
          taskId: msg.reminder.taskId
        })
        for (const fn of this.alertListeners) fn(msg.reminder)
        for (const fn of this.reminderListeners) {
          fn({
            task: {
              id: msg.reminder.taskId,
              title: msg.reminder.title,
              dueAt: msg.reminder.dueAt,
              priority: msg.reminder.priority
            }
          })
        }
      } else if (msg.type === 'connected') {
        window.chopchopDesktop?.setActiveReminderCount(msg.activeReminderCount)
      }
    }

    ws.onclose = event => {
      if (!isCurrent()) return
      this.ws = null
      this.wsOpen = false
      this.wsDisconnectedAt = Date.now()
      for (const fn of this.wsStatusListeners) fn(false)
      if (event.code === 4401) {
        this.emitUnauthorized()
        return
      }
      this.scheduleReconnect()
    }

    ws.onerror = () => {
      try { ws.close() } catch { /* ignore */ }
    }
  }

  // ---- Backup helpers ----

  /** Saves a copy of the current workspace before it gets replaced. Throws if it can't, so restore is aborted. */
  private async saveSafetyBackup(settings: TaskUISettings): Promise<string> {
    const current = await this.request<Record<string, unknown>>('/api/backup/export', {
      method: 'POST',
      timeoutMs: 60_000,
      body: JSON.stringify(settings)
    })
    const json = JSON.stringify(current, null, 2)
    if (window.chopchopDesktop?.saveSafetyBackup) {
      return window.chopchopDesktop.saveSafetyBackup(json)
    }
    const filename = `chopchop-before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return `浏览器下载目录 / ${filename}`
  }

  // ---- TasksAPI adapter ----

  createTasksAPI(): TasksAPI {
    const offlineCached = <T>(key: keyof Omit<OfflineSnapshot, 'updatedAt' | 'user' | 'list'>, path: string) => async (): Promise<T> => {
      try {
        const res = await this.request<T>(path)
        updateSnapshot(this.scope, { [key]: res } as Partial<OfflineSnapshot>)
        return res
      } catch (err) {
        if (isOfflineError(err)) {
          const cached = readSnapshot(this.scope)?.[key]
          if (cached) return cached as T
        }
        throw err
      }
    }

    const requireCached = (id: string): TaskRecord => {
      const cached = findCachedTask(this.scope, id)
      if (!cached) throw new OfflineError('离线时无法修改尚未缓存到本机的任务，请联网后重试。')
      return cached
    }

    return {
      list: async (options?: TaskListOptions): Promise<TaskListResult> => {
        if (this.guestMode) return this.guestStore.list(options)
        try {
          const res = await this.request<TaskListResult>('/api/tasks/list', { method: 'POST', body: JSON.stringify(options ?? {}) })
          const isUnfiltered = !options?.doneQuery && !options?.donePriorities?.length && !options?.doneProjectIds?.length
          if (isUnfiltered) {
            updateSnapshot(this.scope, { list: res })
            this.setNetworkState({ lastSyncedAt: Date.now() })
          }
          const queue = readOfflineQueue(this.scope)
          return queue.length ? applyQueueToListResult(res, queue) : res
        } catch (err) {
          if (isOfflineError(err)) {
            const snap = readSnapshot(this.scope)
            if (snap?.list) {
              return applyQueueToListResult(snap.list, readOfflineQueue(this.scope))
            }
          }
          throw err
        }
      },
      todayCount: async () => {
        if (this.guestMode) return this.guestStore.todayCount()
        return (await this.request<{ count: number }>('/api/tasks/today-count')).count
      },
      statistics: async (range: DashboardRange) => {
        if (this.guestMode) return this.guestStore.statistics(range)
        return this.request(`/api/tasks/statistics?range=${range}`)
      },
      get: async (id: string) => {
        if (this.guestMode) return this.guestStore.get(id)
        if (isTempTaskId(id)) return findCachedTask(this.scope, id)
        try {
          return await this.request<TaskRecord | null>(`/api/tasks/${encodeURIComponent(id)}`)
        } catch (err) {
          if (isOfflineError(err)) return findCachedTask(this.scope, id)
          throw err
        }
      },
      onChanged: (callback: () => void) => {
        this.changedListeners.add(callback)
        return () => this.changedListeners.delete(callback)
      },
      create: async (input: TaskCreateInput): Promise<TaskRecord> => {
        if (this.guestMode) {
          const created = this.guestStore.create(input)
          this.tickLocalReminderFallback()
          return created
        }
        try {
          return await this.request<TaskRecord>('/api/tasks', { method: 'POST', body: JSON.stringify(input) })
        } catch (err) {
          if (!isOfflineError(err)) throw err
          const tempId = `${OFFLINE_TEMP_PREFIX}${crypto.randomUUID()}`
          const now = Date.now()
          this.enqueue({ id: crypto.randomUUID(), kind: 'create', tempId, input, createdAt: now })
          return buildLocalTaskFromCreate(tempId, input, now)
        }
      },
      update: async (id: string, patch: TaskUpdateInput): Promise<TaskRecord> => {
        if (this.guestMode) {
          const updated = this.guestStore.update(id, patch)
          this.tickLocalReminderFallback()
          return updated
        }
        if (!isTempTaskId(id)) {
          try {
            return await this.request<TaskRecord>(`/api/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) })
          } catch (err) {
            if (!isOfflineError(err)) throw err
          }
        }
        const cached = requireCached(id)
        const q = this.enqueue({ id: crypto.randomUUID(), kind: 'update', taskId: id, patch, baseUpdatedAt: cached.updatedAt, createdAt: Date.now() })
        return findCachedTask(this.scope, id, q) ?? cached
      },
      setChecklistItemDone: async (id: string, itemId: string, done: boolean): Promise<TaskRecord> => {
        if (this.guestMode) {
          const updated = this.guestStore.setChecklistItemDone(id, itemId, done)
          this.tickLocalReminderFallback()
          return updated
        }
        if (!isTempTaskId(id)) {
          try {
            const updated = await this.request<TaskRecord>(`/api/tasks/${encodeURIComponent(id)}/checklist/${encodeURIComponent(itemId)}`, { method: 'POST', body: JSON.stringify({ done }) })
            if (done) this.refreshRemindersIfWsClosed()
            return updated
          } catch (err) {
            if (!isOfflineError(err)) throw err
          }
        }
        const cached = requireCached(id)
        const q = this.enqueue({ id: crypto.randomUUID(), kind: 'checklist', taskId: id, itemId, done, createdAt: Date.now() })
        if (done) this.tickLocalReminderFallback()
        return findCachedTask(this.scope, id, q) ?? cached
      },
      complete: async (id: string): Promise<TaskRecord> => {
        if (this.guestMode) {
          const completed = this.guestStore.complete(id)
          this.tickLocalReminderFallback()
          return completed
        }
        if (!isTempTaskId(id)) {
          try {
            const completed = await this.request<TaskRecord>(`/api/tasks/${encodeURIComponent(id)}/complete`, { method: 'POST' })
            this.refreshRemindersIfWsClosed()
            return completed
          } catch (err) {
            if (!isOfflineError(err)) throw err
          }
        }
        const cached = requireCached(id)
        const now = Date.now()
        const q = this.enqueue({ id: crypto.randomUUID(), kind: 'complete', taskId: id, createdAt: now })
        this.tickLocalReminderFallback()
        return findCachedTask(this.scope, id, q) ?? { ...cached, status: 'done', completedAt: now, updatedAt: now }
      },
      reopen: async (id: string): Promise<TaskRecord> => {
        if (this.guestMode) {
          const reopened = this.guestStore.reopen(id)
          this.tickLocalReminderFallback()
          return reopened
        }
        if (!isTempTaskId(id)) {
          try {
            return await this.request<TaskRecord>(`/api/tasks/${encodeURIComponent(id)}/reopen`, { method: 'POST' })
          } catch (err) {
            if (!isOfflineError(err)) throw err
          }
        }
        const cached = requireCached(id)
        const now = Date.now()
        const q = this.enqueue({ id: crypto.randomUUID(), kind: 'reopen', taskId: id, createdAt: now })
        return findCachedTask(this.scope, id, q) ?? { ...cached, status: 'open', completedAt: null, updatedAt: now }
      },
      setStatus: async (id: string, status: import('@chopchop/shared').TaskStatus, options?: import('@chopchop/shared').TaskStatusChangeOptions): Promise<TaskRecord> => {
        if (this.guestMode) {
          const updated = this.guestStore.setStatus(id, status, options)
          this.tickLocalReminderFallback()
          return updated
        }
        const scope = options?.scope ?? 'single'
        const isClosed = status === 'done' || status === 'abandoned' || status === 'cancelled'
        if (!isTempTaskId(id)) {
          try {
            const res = await this.request<{ task: TaskRecord; next?: TaskRecord; affectedIds?: string[] }>(
              `/api/tasks/${encodeURIComponent(id)}/status`,
              { method: 'POST', body: JSON.stringify({ status, scope }) }
            )
            if (isClosed) this.refreshRemindersIfWsClosed()
            return res.task
          } catch (err) {
            if (!isOfflineError(err)) throw err
          }
        }
        const cached = requireCached(id)
        const now = Date.now()
        const q = this.enqueue({ id: crypto.randomUUID(), kind: 'setStatus', taskId: id, status, scope, createdAt: now })
        if (isClosed) this.tickLocalReminderFallback()
        return findCachedTask(this.scope, id, q) ?? {
          ...cached,
          status,
          completedAt: isClosed ? (cached.completedAt ?? now) : null,
          updatedAt: now
        }
      },
      remove: async (id: string, options?: { mode?: import('@chopchop/shared').TaskDeleteMode }): Promise<void> => {
        if (this.guestMode) {
          this.guestStore.remove(id, options)
          this.tickLocalReminderFallback()
          return
        }
        const mode = options?.mode && options.mode !== 'default' ? `?mode=${encodeURIComponent(options.mode)}` : ''
        if (!isTempTaskId(id)) {
          try {
            await this.request(`/api/tasks/${encodeURIComponent(id)}${mode}`, { method: 'DELETE' })
            this.refreshRemindersIfWsClosed()
            return
          } catch (err) {
            if (!isOfflineError(err)) throw err
          }
        }
        this.enqueue({ id: crypto.randomUUID(), kind: 'remove', taskId: id, createdAt: Date.now() })
        this.tickLocalReminderFallback()
      },
      completeOverdue: async (seriesId: string, ids: string[]) => {
        if (this.guestMode) {
          this.guestStore.completeOverdue(ids)
          this.tickLocalReminderFallback()
          return
        }
        await this.request('/api/tasks/overdue/complete', { method: 'POST', body: JSON.stringify({ seriesId, ids }) })
      },
      deleteOverdue: async (seriesId: string, ids: string[]) => {
        if (this.guestMode) {
          this.guestStore.deleteOverdue(ids)
          this.tickLocalReminderFallback()
          return
        }
        await this.request('/api/tasks/overdue/delete', { method: 'POST', body: JSON.stringify({ seriesId, ids }) })
      },

      projects: async () => (this.guestMode ? this.guestStore.projects() : offlineCached<TaskProject[]>('projects', '/api/projects')()),
      createProject: async (name: string, groupId?: string | null) =>
        this.guestMode ? this.guestStore.createProject(name, groupId) : this.request('/api/projects', { method: 'POST', body: JSON.stringify({ name, groupId }) }),
      renameProject: async (id: string, name: string) =>
        this.guestMode ? this.guestStore.patchProject(id, { name }) : this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
      moveProject: async (id: string, groupId: string | null) =>
        this.guestMode ? this.guestStore.patchProject(id, { groupId }) : this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ groupId }) }),
      favoriteProject: async (id: string, favorite: boolean) =>
        this.guestMode ? this.guestStore.patchProject(id, { isFavorite: favorite }) : this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ isFavorite: favorite }) }),
      setProjectExcludeFromUnplanned: async (id: string, exclude: boolean) =>
        this.guestMode ? this.guestStore.patchProject(id, { excludeFromUnplanned: exclude }) : this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ excludeFromUnplanned: exclude }) }),
      setProjectDefaultTaskKind: async (id: string, defaultTaskKind: import('@chopchop/shared').TaskKind | null) =>
        this.guestMode ? this.guestStore.patchProject(id, { defaultTaskKind }) : this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ defaultTaskKind }) }),
      applyProjectDefaultTaskKind: async (id: string, kind: import('@chopchop/shared').TaskKind) =>
        this.guestMode ? this.guestStore.applyTaskKindToProject(id, kind) : this.request<{ updated: number }>(`/api/projects/${encodeURIComponent(id)}/apply-task-kind`, { method: 'POST', body: JSON.stringify({ kind }) }),
      setProjectAppearance: async (id: string, appearance: { icon?: string | null; color?: string | null }) =>
        this.guestMode ? this.guestStore.patchProject(id, appearance) : this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(appearance) }),
      archiveProject: async (id: string, archived: boolean) =>
        this.guestMode ? this.guestStore.patchProject(id, { archived }) : this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ archived }) }),
      deleteProject: async (id: string) => {
        if (this.guestMode) {
          this.guestStore.deleteProject(id)
          return
        }
        await this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' })
      },

      groups: async () => (this.guestMode ? this.guestStore.groups() : offlineCached<TaskGroup[]>('groups', '/api/groups')()),
      createGroup: async (name: string) =>
        this.guestMode ? this.guestStore.createGroup(name) : this.request('/api/groups', { method: 'POST', body: JSON.stringify({ name }) }),
      renameGroup: async (id: string, name: string) =>
        this.guestMode ? this.guestStore.patchGroup(id, { name }) : this.request(`/api/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
      setGroupAppearance: async (id: string, appearance: { icon?: string | null; color?: string | null }) =>
        this.guestMode ? this.guestStore.patchGroup(id, appearance) : this.request(`/api/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(appearance) }),
      setGroupDefaultTaskKind: async (id: string, defaultTaskKind: import('@chopchop/shared').TaskKind | null) =>
        this.guestMode ? this.guestStore.patchGroup(id, { defaultTaskKind }) : this.request(`/api/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ defaultTaskKind }) }),
      applyGroupDefaultTaskKind: async (id: string, kind: import('@chopchop/shared').TaskKind) =>
        this.guestMode ? this.guestStore.applyTaskKindToGroup(id, kind) : this.request<{ updated: number }>(`/api/groups/${encodeURIComponent(id)}/apply-task-kind`, { method: 'POST', body: JSON.stringify({ kind }) }),
      deleteGroup: async (id: string, deleteContents?: boolean) => {
        if (this.guestMode) {
          this.guestStore.deleteGroup(id, deleteContents)
          return
        }
        await this.request(`/api/groups/${encodeURIComponent(id)}${deleteContents ? '?deleteContents=1' : ''}`, { method: 'DELETE' })
      },

      views: async () => (this.guestMode ? this.guestStore.views() : offlineCached<TaskView[]>('views', '/api/views')()),
      createView: async (input: TaskViewInput) =>
        this.guestMode ? this.guestStore.createView(input) : this.request('/api/views', { method: 'POST', body: JSON.stringify(input) }),
      updateView: async (id: string, patch: Partial<TaskViewInput>) =>
        this.guestMode ? this.guestStore.updateView(id, patch) : this.request(`/api/views/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
      deleteView: async (id: string) => {
        if (this.guestMode) {
          this.guestStore.deleteView(id)
          return
        }
        await this.request(`/api/views/${encodeURIComponent(id)}`, { method: 'DELETE' })
      },

      fields: async () => (this.guestMode ? this.guestStore.fields() : offlineCached<TaskSelectField[]>('fields', '/api/fields')()),
      createField: async (input: TaskSelectFieldInput) =>
        this.guestMode ? this.guestStore.createField(input) : this.request('/api/fields', { method: 'POST', body: JSON.stringify(input) }),
      updateField: async (id: string, patch: TaskSelectFieldUpdateInput) =>
        this.guestMode ? this.guestStore.updateField(id, patch) : this.request(`/api/fields/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
      deleteField: async (id: string) => {
        if (this.guestMode) {
          this.guestStore.deleteField(id)
          return
        }
        await this.request(`/api/fields/${encodeURIComponent(id)}`, { method: 'DELETE' })
      },

      trash: async () => (this.guestMode ? this.guestStore.trash() : this.request('/api/trash')),
      restoreTrash: async (id: string) => {
        if (this.guestMode) {
          this.guestStore.restoreTrash(id)
          return
        }
        await this.request(`/api/trash/${encodeURIComponent(id)}/restore`, { method: 'POST' })
      },
      purgeTrash: async (id: string) => {
        if (this.guestMode) {
          this.guestStore.purgeTrash(id)
          return
        }
        await this.request(`/api/trash/${encodeURIComponent(id)}`, { method: 'DELETE' })
      },

      exportBackup: async (settings: TaskUISettings) => {
        let json: string
        if (this.guestMode) {
          json = this.guestStore.buildBackupJson(settings)
        } else {
          const backup = await this.request<Record<string, unknown>>('/api/backup/export', {
            method: 'POST',
            timeoutMs: 60_000,
            body: JSON.stringify(settings)
          })
          json = JSON.stringify(backup, null, 2)
        }
        if (window.chopchopDesktop) {
          const savedPath = await window.chopchopDesktop.saveBackupFile(json)
          return Boolean(savedPath)
        }
        const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `chopchop-backup-${new Date().toISOString().slice(0, 10)}.json`
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
        return true
      },

      selectBackup: async (): Promise<TaskBackupPreview | null> => {
        let raw: string | null = null
        if (window.chopchopDesktop) {
          raw = await window.chopchopDesktop.openBackupFile()
        } else {
          raw = await new Promise<string | null>(resolve => {
            const input = document.createElement('input')
            input.type = 'file'
            input.accept = '.json,application/json'
            input.onchange = () => {
              const file = input.files?.[0]
              if (!file) { resolve(null); return }
              const reader = new FileReader()
              reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
              reader.onerror = () => resolve(null)
              reader.readAsText(file, 'utf8')
            }
            input.click()
          })
        }
        if (!raw) return null
        if (this.guestMode) return this.guestStore.registerBackupPreview(raw)
        let parsed: {
          format?: string
          createdAt?: number
          tables?: { tasks?: unknown[]; task_projects?: unknown[]; task_trash?: unknown[] }
        }
        try {
          parsed = JSON.parse(raw) as typeof parsed
        } catch {
          throw new Error('备份文件不是有效的 JSON，请选择 ChopChop 导出的备份文件。')
        }
        if ((parsed.format !== 'chouyu-tasks' && parsed.format !== 'chopchop-tasks') || !parsed.tables) {
          throw new Error('请选择有效的 ChopChop 任务备份 JSON 文件。')
        }
        const token = crypto.randomUUID()
        this.pendingBackups.set(token, raw)
        return {
          token,
          createdAt: parsed.createdAt ?? Date.now(),
          taskCount: parsed.tables.tasks?.length ?? 0,
          projectCount: parsed.tables.task_projects?.length ?? 0,
          trashCount: parsed.tables.task_trash?.length ?? 0
        }
      },

      restoreBackup: async (token: string, currentSettings: TaskUISettings) => {
        if (this.guestMode) {
          const safetyJson = this.guestStore.buildBackupJson(currentSettings)
          let safetyBackupPath = '本机自动备份'
          if (window.chopchopDesktop?.saveSafetyBackup) {
            safetyBackupPath = await window.chopchopDesktop.saveSafetyBackup(safetyJson)
          }
          const settings = this.guestStore.restoreFromBackupToken(token)
          this.emitChanged()
          return { settings, safetyBackupPath }
        }
        const raw = this.pendingBackups.get(token)
        if (!raw) throw new Error('备份预览已失效，请重新选择备份文件。')
        if (readOfflineQueue(this.scope).length) {
          throw new Error('还有离线修改尚未同步，请联网同步完成后再恢复备份。')
        }
        let safetyBackupPath: string
        try {
          safetyBackupPath = await this.saveSafetyBackup(currentSettings)
        } catch (err) {
          throw new Error(`无法先备份当前数据，已取消恢复：${err instanceof Error ? err.message : String(err)}`)
        }
        this.pendingBackups.delete(token)
        const res = await this.request<{ settings: TaskUISettings }>('/api/backup/restore', {
          method: 'POST',
          timeoutMs: 120_000,
          body: raw
        })
        return { settings: res.settings, safetyBackupPath }
      },

      ready: () => { /* no-op in remote mode */ },
      onTasksReminder: (callback: (payload: TasksReminderEvent) => void) => {
        this.reminderListeners.add(callback)
        return () => this.reminderListeners.delete(callback)
      },
      onOpenTasksPanel: (callback: (taskId?: string) => void) => {
        this.openPanelListeners.add(callback)
        return () => this.openPanelListeners.delete(callback)
      },
      onTasksStoreRebuilt: () => () => {}
    }
  }
}

export const chopchopClient = new ChopChopClient()

export function installElectronTasksShim() {
  window.electronAPI = {
    tasks: chopchopClient.createTasksAPI()
  }
}
