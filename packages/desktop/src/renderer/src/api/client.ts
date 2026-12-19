import type {
  AuthUser,
  DashboardRange,
  PersistentReminder,
  PersistentReminderActionInput,
  ServerWsEvent,
  TaskBackupPreview,
  TaskCreateInput,
  TaskListOptions,
  TaskSelectFieldInput,
  TaskSelectFieldUpdateInput,
  TasksAPI,
  TasksReminderEvent,
  TaskUISettings,
  TaskUpdateInput,
  TaskViewInput,
  UserCloudSettings
} from '@chopchop/shared'

export interface ChopChopClientState {
  serverUrl: string
  token: string | null
}

type ChangedListener = () => void
type ReminderEventListener = (payload: TasksReminderEvent) => void
type OpenPanelListener = (taskId?: string) => void
type PersistentReminderListener = (reminders: PersistentReminder[], activeCount: number) => void
type WsStatusListener = (connected: boolean) => void

export class ChopChopClient {
  private serverUrl = 'https://chop.cone387.top'
  private token: string | null = null
  private ws: WebSocket | null = null
  private hasConnectedOnce = false
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private disposed = false

  private readonly changedListeners = new Set<ChangedListener>()
  private readonly reminderListeners = new Set<ReminderEventListener>()
  private readonly openPanelListeners = new Set<OpenPanelListener>()
  private readonly persistentReminderListeners = new Set<PersistentReminderListener>()
  private readonly alertListeners = new Set<(reminder: PersistentReminder) => void>()
  private readonly wsStatusListeners = new Set<WsStatusListener>()
  private readonly reconnectListeners = new Set<() => void>()
  private readonly pendingBackups = new Map<string, string>()

  configure(state: ChopChopClientState) {
    this.serverUrl = state.serverUrl.replace(/\/+$/, '')
    this.token = state.token
  }

  getServerUrl(): string {
    return this.serverUrl
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers: Record<string, string> = {
      ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {})
    }
    const res = await fetch(`${this.serverUrl}${path}`, {
      ...init,
      credentials: 'include',
      headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) }
    })
    if (!res.ok) {
      let msg = `请求失败 (${res.status})`
      try {
        const data = (await res.json()) as { error?: string }
        if (data?.error) msg = data.error
      } catch { /* ignore */ }
      throw new Error(msg)
    }
    if (res.status === 204) return undefined as T
    return res.json() as Promise<T>
  }

  // ---- Auth ----

  async getMe(): Promise<{ authenticated: boolean; user: AuthUser | null; oidcConfigured: boolean; devAuthBypass: boolean }> {
    return this.request('/auth/me')
  }

  async exchangeCode(code: string, deviceName = 'ChopChop Desktop'): Promise<{ token: string; user: AuthUser }> {
    return this.request('/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({ code, deviceName })
    })
  }

  async logout(): Promise<void> {
    try {
      await this.request('/auth/logout', { method: 'POST' })
    } finally {
      this.disconnectWs()
      this.token = null
    }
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
    this.openWs()
  }

  disconnectWs() {
    this.disposed = true
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.ws) {
      this.ws.close()
      this.ws = null
    }
    for (const fn of this.wsStatusListeners) fn(false)
  }

  private openWs() {
    if (this.disposed) return
    if (this.ws) {
      this.ws.close()
      this.ws = null
    }
    const wsBase = this.serverUrl.replace(/^http/, 'ws')
    const url = this.token
      ? `${wsBase}/ws?token=${encodeURIComponent(this.token)}`
      : `${wsBase}/ws`

    const ws = new WebSocket(url)
    this.ws = ws

    ws.onopen = () => {
      const isReconnect = this.hasConnectedOnce
      this.hasConnectedOnce = true
      for (const fn of this.wsStatusListeners) fn(true)
      if (isReconnect) {
        for (const fn of this.changedListeners) fn()
        for (const fn of this.reconnectListeners) fn()
      }
    }

    ws.onmessage = event => {
      try {
        const msg = JSON.parse(String(event.data)) as ServerWsEvent
        if (msg.type === 'tasks:changed') {
          for (const fn of this.changedListeners) fn()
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
      } catch {
        // ignore malformed frames
      }
    }

    ws.onclose = () => {
      for (const fn of this.wsStatusListeners) fn(false)
      if (!this.disposed) {
        this.reconnectTimer = setTimeout(() => this.openWs(), 4000)
      }
    }

    ws.onerror = () => {
      ws.close()
    }
  }

  // ---- TasksAPI adapter for migrated ChouYu Tasks UI ----

  createTasksAPI(): TasksAPI {
    return {
      list: (options?: TaskListOptions) => this.request('/api/tasks/list', { method: 'POST', body: JSON.stringify(options ?? {}) }),
      todayCount: async () => (await this.request<{ count: number }>('/api/tasks/today-count')).count,
      statistics: (range: DashboardRange) => this.request(`/api/tasks/statistics?range=${range}`),
      get: (id: string) => this.request(`/api/tasks/${encodeURIComponent(id)}`),
      onChanged: (callback: () => void) => {
        this.changedListeners.add(callback)
        return () => this.changedListeners.delete(callback)
      },
      create: (input: TaskCreateInput) => this.request('/api/tasks', { method: 'POST', body: JSON.stringify(input) }),
      update: (id: string, patch: TaskUpdateInput) => this.request(`/api/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
      setChecklistItemDone: (id: string, itemId: string, done: boolean) =>
        this.request(`/api/tasks/${encodeURIComponent(id)}/checklist/${encodeURIComponent(itemId)}`, { method: 'POST', body: JSON.stringify({ done }) }),
      complete: (id: string) => this.request(`/api/tasks/${encodeURIComponent(id)}/complete`, { method: 'POST' }),
      reopen: (id: string) => this.request(`/api/tasks/${encodeURIComponent(id)}/reopen`, { method: 'POST' }),
      remove: (id: string) => this.request(`/api/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
      completeOverdue: async (seriesId: string, ids: string[]) => {
        await this.request('/api/tasks/overdue/complete', { method: 'POST', body: JSON.stringify({ seriesId, ids }) })
      },
      deleteOverdue: async (seriesId: string, ids: string[]) => {
        await this.request('/api/tasks/overdue/delete', { method: 'POST', body: JSON.stringify({ seriesId, ids }) })
      },

      projects: () => this.request('/api/projects'),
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
      deleteProject: (id: string) => this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' }),

      groups: () => this.request('/api/groups'),
      createGroup: (name: string) => this.request('/api/groups', { method: 'POST', body: JSON.stringify({ name }) }),
      renameGroup: (id: string, name: string) =>
        this.request(`/api/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
      setGroupAppearance: (id: string, appearance: { icon?: string | null; color?: string | null }) =>
        this.request(`/api/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(appearance) }),
      deleteGroup: (id: string) => this.request(`/api/groups/${encodeURIComponent(id)}`, { method: 'DELETE' }),

      views: () => this.request('/api/views'),
      createView: (input: TaskViewInput) => this.request('/api/views', { method: 'POST', body: JSON.stringify(input) }),
      updateView: (id: string, patch: Partial<TaskViewInput>) =>
        this.request(`/api/views/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
      deleteView: (id: string) => this.request(`/api/views/${encodeURIComponent(id)}`, { method: 'DELETE' }),

      fields: () => this.request('/api/fields'),
      createField: (input: TaskSelectFieldInput) => this.request('/api/fields', { method: 'POST', body: JSON.stringify(input) }),
      updateField: (id: string, patch: TaskSelectFieldUpdateInput) =>
        this.request(`/api/fields/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
      deleteField: (id: string) => this.request(`/api/fields/${encodeURIComponent(id)}`, { method: 'DELETE' }),

      trash: () => this.request('/api/trash'),
      restoreTrash: (id: string) => this.request(`/api/trash/${encodeURIComponent(id)}/restore`, { method: 'POST' }),
      purgeTrash: (id: string) => this.request(`/api/trash/${encodeURIComponent(id)}`, { method: 'DELETE' }),

      exportBackup: async (settings: TaskUISettings) => {
        const backup = await this.request<Record<string, unknown>>('/api/backup/export', {
          method: 'POST',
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
        const parsed = JSON.parse(raw) as {
          format?: string
          createdAt?: number
          tables?: { tasks?: unknown[]; task_projects?: unknown[]; task_trash?: unknown[] }
        }
        if (parsed.format !== 'chouyu-tasks' || !parsed.tables) {
          throw new Error('请选择有效的 ChouYu / ChopChop 任务备份 JSON 文件。')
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

      restoreBackup: async (token: string, _settings: TaskUISettings) => {
        const raw = this.pendingBackups.get(token)
        if (!raw) throw new Error('备份预览已失效，请重新选择备份文件。')
        this.pendingBackups.delete(token)
        const res = await this.request<{ settings: TaskUISettings }>('/api/backup/restore', {
          method: 'POST',
          body: raw
        })
        return { settings: res.settings, safetyBackupPath: '' }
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
