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

export type { FailedMutation, NetworkState }
export { ApiError, OfflineError, isOfflineError }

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

export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000
const WS_RECONNECT_BASE_MS = 2_000
const WS_RECONNECT_MAX_MS = 30_000
const SYNC_RETRY_DELAYS_MS = [5_000, 15_000, 60_000, 180_000, 300_000]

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
  private serverUrl = 'https://chop.cone387.top'
  /** Storage scope for offline data: `${serverUrl}#${userId}` once the user is known, so accounts never mix. */
  private scope = this.serverUrl
  private token: string | null = null
  private ws: WebSocket | null = null
  private wsGeneration = 0
  private wsAttempts = 0
  private hasConnectedOnce = false
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private syncRetryTimer: ReturnType<typeof setTimeout> | null = null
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

  async parseTaskNaturalLanguage(input: {
    text: string
    defaultProjectId?: string | null
    projects?: TaskParseProjectHint[]
  }): Promise<TaskParseResult> {
    const now = Date.now()
    const timezoneOffsetMinutes = -new Date(now).getTimezoneOffset()
    if (this.networkState.offline) {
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

  private async request<T>(path: string, init: RequestOptions = {}): Promise<T> {
    const { timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS, skipAuthHandling = false, ...fetchInit } = init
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
        res = await fetch(`${this.serverUrl}${path}`, {
          ...fetchInit,
          signal: controller.signal,
          credentials: 'include',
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
    this.token = res.token
    this.unauthorizedNotified = false
    this.setUserScope(res.user.id)
    updateSnapshot(this.scope, { user: res.user })
    return res
  }

  /** Signs out and wipes this account's local cache (callers should warn first if there are unsynced edits). */
  async logout(): Promise<void> {
    try {
      await this.request('/auth/logout', { method: 'POST', skipAuthHandling: true, timeoutMs: 5_000 })
    } catch {
      // Server unreachable: the token is still forgotten locally below.
    } finally {
      clearSnapshot(this.scope)
      try { localStorage.removeItem(lastUserKey(this.serverUrl)) } catch { /* ignore */ }
      this.scope = this.serverUrl
      this.disconnectWs()
      this.token = null
      this.setNetworkState({ pendingCount: 0, failedCount: 0, syncing: false, lastSyncedAt: null })
    }
  }

  /** Session expired: forget the token but KEEP the offline queue so edits sync after signing in again. */
  expireSession() {
    this.disconnectWs()
    this.token = null
  }

  // ---- Persistent Reminders ----

  async listPersistentReminders(): Promise<{ reminders: PersistentReminder[]; activeCount: number }> {
    return this.request('/api/reminders')
  }

  async listReminderHistory(limit = 60): Promise<{ reminders: PersistentReminder[] }> {
    return this.request(`/api/reminders/history?limit=${encodeURIComponent(String(limit))}`)
  }

  async actOnReminder(id: string, input: PersistentReminderActionInput): Promise<PersistentReminder> {
    return this.request(`/api/reminders/${encodeURIComponent(id)}/act`, {
      method: 'POST',
      body: JSON.stringify(input)
    })
  }

  async ackAllReminders(): Promise<{ count: number }> {
    return this.request('/api/reminders/ack-all', { method: 'POST' })
  }

  async getCloudSettings(): Promise<UserCloudSettings> {
    return this.request('/api/settings')
  }

  async updateCloudSettings(patch: Partial<UserCloudSettings>): Promise<UserCloudSettings> {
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
    this.disposed = false
    this.wsAttempts = 0
    void this.openWs()
  }

  /** Force an immediate reconnect + sync (network came back, machine resumed from sleep, user pressed retry). */
  reconnectNow() {
    if (this.disposed) return
    this.wsAttempts = 0
    void this.openWs()
  }

  private stopWs() {
    this.wsGeneration++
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
    const wsBase = `${this.serverUrl.replace(/^http/, 'ws')}/ws`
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
      this.wsAttempts = 0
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

  // ---- TasksAPI adapter for migrated ChouYu Tasks UI ----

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
      todayCount: async () => (await this.request<{ count: number }>('/api/tasks/today-count')).count,
      statistics: (range: DashboardRange) => this.request(`/api/tasks/statistics?range=${range}`),
      get: async (id: string) => {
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
        if (!isTempTaskId(id)) {
          try {
            return await this.request<TaskRecord>(`/api/tasks/${encodeURIComponent(id)}/checklist/${encodeURIComponent(itemId)}`, { method: 'POST', body: JSON.stringify({ done }) })
          } catch (err) {
            if (!isOfflineError(err)) throw err
          }
        }
        const cached = requireCached(id)
        const q = this.enqueue({ id: crypto.randomUUID(), kind: 'checklist', taskId: id, itemId, done, createdAt: Date.now() })
        return findCachedTask(this.scope, id, q) ?? cached
      },
      complete: async (id: string): Promise<TaskRecord> => {
        if (!isTempTaskId(id)) {
          try {
            return await this.request<TaskRecord>(`/api/tasks/${encodeURIComponent(id)}/complete`, { method: 'POST' })
          } catch (err) {
            if (!isOfflineError(err)) throw err
          }
        }
        const cached = requireCached(id)
        const now = Date.now()
        const q = this.enqueue({ id: crypto.randomUUID(), kind: 'complete', taskId: id, createdAt: now })
        return findCachedTask(this.scope, id, q) ?? { ...cached, status: 'done', completedAt: now, updatedAt: now }
      },
      reopen: async (id: string): Promise<TaskRecord> => {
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
      remove: async (id: string, options?: { mode?: import('@chopchop/shared').TaskDeleteMode }): Promise<void> => {
        const mode = options?.mode && options.mode !== 'default' ? `?mode=${encodeURIComponent(options.mode)}` : ''
        if (!isTempTaskId(id)) {
          try {
            await this.request(`/api/tasks/${encodeURIComponent(id)}${mode}`, { method: 'DELETE' })
            return
          } catch (err) {
            if (!isOfflineError(err)) throw err
          }
        }
        this.enqueue({ id: crypto.randomUUID(), kind: 'remove', taskId: id, createdAt: Date.now() })
      },
      completeOverdue: async (seriesId: string, ids: string[]) => {
        await this.request('/api/tasks/overdue/complete', { method: 'POST', body: JSON.stringify({ seriesId, ids }) })
      },
      deleteOverdue: async (seriesId: string, ids: string[]) => {
        await this.request('/api/tasks/overdue/delete', { method: 'POST', body: JSON.stringify({ seriesId, ids }) })
      },

      projects: offlineCached<TaskProject[]>('projects', '/api/projects'),
      createProject: (name: string, groupId?: string | null) =>
        this.request('/api/projects', { method: 'POST', body: JSON.stringify({ name, groupId }) }),
      renameProject: (id: string, name: string) =>
        this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
      moveProject: (id: string, groupId: string | null) =>
        this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ groupId }) }),
      favoriteProject: (id: string, favorite: boolean) =>
        this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ isFavorite: favorite }) }),
      setProjectExcludeFromUnplanned: (id: string, exclude: boolean) =>
        this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ excludeFromUnplanned: exclude }) }),
      setProjectAppearance: (id: string, appearance: { icon?: string | null; color?: string | null }) =>
        this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(appearance) }),
      archiveProject: (id: string, archived: boolean) =>
        this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ archived }) }),
      deleteProject: async (id: string) => {
        await this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' })
      },

      groups: offlineCached<TaskGroup[]>('groups', '/api/groups'),
      createGroup: (name: string) => this.request('/api/groups', { method: 'POST', body: JSON.stringify({ name }) }),
      renameGroup: (id: string, name: string) =>
        this.request(`/api/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
      setGroupAppearance: (id: string, appearance: { icon?: string | null; color?: string | null }) =>
        this.request(`/api/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(appearance) }),
      deleteGroup: async (id: string, deleteContents?: boolean) => {
        await this.request(`/api/groups/${encodeURIComponent(id)}${deleteContents ? '?deleteContents=1' : ''}`, { method: 'DELETE' })
      },

      views: offlineCached<TaskView[]>('views', '/api/views'),
      createView: (input: TaskViewInput) => this.request('/api/views', { method: 'POST', body: JSON.stringify(input) }),
      updateView: (id: string, patch: Partial<TaskViewInput>) =>
        this.request(`/api/views/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
      deleteView: async (id: string) => {
        await this.request(`/api/views/${encodeURIComponent(id)}`, { method: 'DELETE' })
      },

      fields: offlineCached<TaskSelectField[]>('fields', '/api/fields'),
      createField: (input: TaskSelectFieldInput) => this.request('/api/fields', { method: 'POST', body: JSON.stringify(input) }),
      updateField: (id: string, patch: TaskSelectFieldUpdateInput) =>
        this.request(`/api/fields/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
      deleteField: async (id: string) => {
        await this.request(`/api/fields/${encodeURIComponent(id)}`, { method: 'DELETE' })
      },

      trash: () => this.request('/api/trash'),
      restoreTrash: async (id: string) => {
        await this.request(`/api/trash/${encodeURIComponent(id)}/restore`, { method: 'POST' })
      },
      purgeTrash: async (id: string) => {
        await this.request(`/api/trash/${encodeURIComponent(id)}`, { method: 'DELETE' })
      },

      exportBackup: async (settings: TaskUISettings) => {
        const backup = await this.request<Record<string, unknown>>('/api/backup/export', {
          method: 'POST',
          timeoutMs: 60_000,
          body: JSON.stringify(settings)
        })
        const json = JSON.stringify(backup, null, 2)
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
        if (parsed.format !== 'chouyu-tasks' || !parsed.tables) {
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
