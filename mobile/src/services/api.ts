import type {
  AuthUser,
  DashboardRange,
  PersistentReminder,
  PersistentReminderActionInput,
  PushDeviceRegistration,
  ServerWsEvent,
  TaskCreateInput,
  TaskGroup,
  TaskListOptions,
  TaskListResult,
  TaskProject,
  TaskRecord,
  TaskSelectField,
  TaskSelectFieldInput,
  TaskSelectFieldUpdateInput,
  TaskStatistics,
  TaskTrashEntry,
  TaskUpdateInput,
  TaskView,
  TaskViewInput,
  UserCloudSettings,
} from '@chopchop/shared';

type WsEventListener = (event: ServerWsEvent) => void;
type WsStatusListener = (connected: boolean) => void;

export class ChopChopMobileClient {
  private serverUrl = 'https://chop.cone387.top';
  private token: string | null = null;
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private intentionalClose = false;
  private connected = false;

  private readonly eventListeners = new Set<WsEventListener>();
  private readonly statusListeners = new Set<WsStatusListener>();

  configure(serverUrl: string, token: string | null) {
    this.serverUrl = serverUrl.replace(/\/+$/, '');
    this.token = token;
  }

  getServerUrl(): string {
    return this.serverUrl;
  }

  getToken(): string | null {
    return this.token;
  }

  isWsConnected(): boolean {
    return this.connected;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers: Record<string, string> = {
      ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
    };
    const res = await fetch(`${this.serverUrl}${path}`, {
      ...init,
      headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) },
    });
    if (!res.ok) {
      let msg = `请求失败 (${res.status})`;
      try {
        const data = (await res.json()) as { error?: string };
        if (data?.error) msg = data.error;
      } catch {
        // ignore parse failure
      }
      const err = new Error(msg) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    if (res.status === 204) return undefined as T;
    return res.json() as Promise<T>;
  }

  // ---- Auth ----

  getMobileLoginUrl(): string {
    return `${this.serverUrl}/auth/login?client=mobile`;
  }

  async getMe(): Promise<{
    authenticated: boolean;
    user: AuthUser | null;
    oidcConfigured: boolean;
    devAuthBypass: boolean;
  }> {
    return this.request('/auth/me');
  }

  async exchangeCode(code: string, deviceName = 'ChopChop Mobile'): Promise<{ token: string; user: AuthUser }> {
    return this.request('/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({ code, deviceName }),
    });
  }

  async logout(): Promise<void> {
    try {
      await this.request('/auth/logout', { method: 'POST' });
    } catch {
      // ignore network errors on logout
    } finally {
      this.disconnectWs();
      this.token = null;
    }
  }

  // ---- WebSocket ----

  onWsEvent(listener: WsEventListener): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  onWsStatus(listener: WsStatusListener): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  private emitStatus(connected: boolean) {
    if (this.connected === connected) return;
    this.connected = connected;
    this.statusListeners.forEach(fn => fn(connected));
  }

  connectWs() {
    this.intentionalClose = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const wsBase = this.serverUrl.replace(/^http/i, 'ws');
    const url = this.token
      ? `${wsBase}/ws?token=${encodeURIComponent(this.token)}`
      : `${wsBase}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;
      ws.onopen = () => {
        this.reconnectAttempt = 0;
        this.emitStatus(true);
      };
      ws.onmessage = event => {
        try {
          const parsed = JSON.parse(String(event.data)) as ServerWsEvent;
          this.eventListeners.forEach(fn => fn(parsed));
        } catch {
          // ignore malformed messages
        }
      };
      ws.onerror = () => {
        // onclose will handle reconnect
      };
      ws.onclose = event => {
        if (this.ws === ws) this.ws = null;
        this.emitStatus(false);
        if (this.intentionalClose || event.code === 4401) return;
        const delay = Math.min(30_000, 1500 * Math.pow(1.6, this.reconnectAttempt));
        this.reconnectAttempt += 1;
        this.reconnectTimer = setTimeout(() => this.connectWs(), delay);
      };
    } catch {
      this.emitStatus(false);
    }
  }

  disconnectWs() {
    this.intentionalClose = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.emitStatus(false);
  }

  // ---- Tasks ----

  async listTasks(options: TaskListOptions = {}): Promise<TaskListResult> {
    return this.request('/api/tasks/list', {
      method: 'POST',
      body: JSON.stringify(options),
    });
  }

  async getTask(id: string): Promise<TaskRecord> {
    return this.request(`/api/tasks/${encodeURIComponent(id)}`);
  }

  async createTask(input: TaskCreateInput): Promise<TaskRecord> {
    return this.request('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async updateTask(id: string, input: TaskUpdateInput): Promise<TaskRecord> {
    return this.request(`/api/tasks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  }

  async setChecklistItemDone(taskId: string, itemId: string, done: boolean): Promise<TaskRecord> {
    return this.request(
      `/api/tasks/${encodeURIComponent(taskId)}/checklist/${encodeURIComponent(itemId)}`,
      {
        method: 'POST',
        body: JSON.stringify({ done }),
      }
    );
  }

  async completeTask(id: string): Promise<{ completed: TaskRecord; next: TaskRecord | null }> {
    return this.request(`/api/tasks/${encodeURIComponent(id)}/complete`, { method: 'POST' });
  }

  async reopenTask(id: string): Promise<TaskRecord> {
    return this.request(`/api/tasks/${encodeURIComponent(id)}/reopen`, { method: 'POST' });
  }

  async deleteTask(id: string): Promise<{ ok: boolean }> {
    return this.request(`/api/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async completeOverdue(seriesId: string, ids: string[]): Promise<{ count: number }> {
    return this.request('/api/tasks/overdue/complete', {
      method: 'POST',
      body: JSON.stringify({ seriesId, ids }),
    });
  }

  async deleteOverdue(seriesId: string, ids: string[]): Promise<{ count: number }> {
    return this.request('/api/tasks/overdue/delete', {
      method: 'POST',
      body: JSON.stringify({ seriesId, ids }),
    });
  }

  async todayCount(): Promise<{ count: number }> {
    return this.request('/api/tasks/today-count');
  }

  async statistics(range: DashboardRange = 7): Promise<TaskStatistics> {
    return this.request(`/api/tasks/statistics?range=${range}`);
  }

  // ---- Projects ----

  async listProjects(): Promise<TaskProject[]> {
    return this.request('/api/projects');
  }

  async createProject(name: string, groupId?: string | null): Promise<TaskProject> {
    return this.request('/api/projects', {
      method: 'POST',
      body: JSON.stringify({ name, groupId }),
    });
  }

  async updateProject(
    id: string,
    patch: {
      name?: string;
      groupId?: string | null;
      isFavorite?: boolean;
      excludeFromUnplanned?: boolean;
      archived?: boolean;
    }
  ): Promise<TaskProject> {
    return this.request(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  async deleteProject(id: string): Promise<{ ok: boolean }> {
    return this.request(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ---- Groups ----

  async listGroups(): Promise<TaskGroup[]> {
    return this.request('/api/groups');
  }

  async createGroup(name: string): Promise<TaskGroup> {
    return this.request('/api/groups', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  }

  async renameGroup(id: string, name: string): Promise<TaskGroup> {
    return this.request(`/api/groups/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    });
  }

  async deleteGroup(id: string): Promise<{ ok: boolean }> {
    return this.request(`/api/groups/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ---- Views ----

  async listViews(): Promise<TaskView[]> {
    return this.request('/api/views');
  }

  async createView(input: TaskViewInput): Promise<TaskView> {
    return this.request('/api/views', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async updateView(id: string, input: Partial<TaskViewInput>): Promise<TaskView> {
    return this.request(`/api/views/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  }

  async deleteView(id: string): Promise<{ ok: boolean }> {
    return this.request(`/api/views/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ---- Custom Fields ----

  async listFields(): Promise<TaskSelectField[]> {
    return this.request('/api/fields');
  }

  async createField(input: TaskSelectFieldInput): Promise<TaskSelectField> {
    return this.request('/api/fields', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async updateField(id: string, input: TaskSelectFieldUpdateInput): Promise<TaskSelectField> {
    return this.request(`/api/fields/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  }

  async deleteField(id: string): Promise<{ ok: boolean }> {
    return this.request(`/api/fields/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ---- Trash ----

  async listTrash(): Promise<TaskTrashEntry[]> {
    return this.request('/api/trash');
  }

  async restoreTrash(id: string): Promise<{ ok: boolean }> {
    return this.request(`/api/trash/${encodeURIComponent(id)}/restore`, { method: 'POST' });
  }

  async purgeTrash(id: string): Promise<{ ok: boolean }> {
    return this.request(`/api/trash/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ---- Cloud Settings ----

  async getCloudSettings(): Promise<UserCloudSettings> {
    return this.request('/api/settings');
  }

  async updateCloudSettings(patch: Partial<UserCloudSettings>): Promise<UserCloudSettings> {
    return this.request('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  }

  // ---- Persistent Reminders ----

  async listReminders(): Promise<{ reminders: PersistentReminder[]; activeCount: number }> {
    return this.request('/api/reminders');
  }

  async actOnReminder(id: string, input: PersistentReminderActionInput): Promise<PersistentReminder> {
    return this.request(`/api/reminders/${encodeURIComponent(id)}/act`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async ackAllReminders(): Promise<{ count: number }> {
    return this.request('/api/reminders/ack-all', { method: 'POST' });
  }

  // ---- Push Devices ----

  async registerDevice(payload: PushDeviceRegistration): Promise<{ ok: boolean }> {
    return this.request('/api/devices/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async unregisterDevice(token: string): Promise<{ ok: boolean }> {
    return this.request('/api/devices/unregister', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  }
}

export const apiClient = new ChopChopMobileClient();
