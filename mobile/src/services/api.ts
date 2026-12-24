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
  TaskParseRequest,
  TaskParseResult,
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

export interface ApiError extends Error {
  status?: number;
  isNetwork?: boolean;
}

export function isNetworkError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as ApiError;
  if (e.isNetwork) return true;
  if (typeof e.status === 'number') return false;
  const msg = String(e.message || '').toLowerCase();
  return (
    e.name === 'AbortError' ||
    e.name === 'TypeError' ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('aborted')
  );
}

type WsEventListener = (event: ServerWsEvent) => void;
type WsStatusListener = (connected: boolean) => void;

export class ChopChopMobileClient {
  private serverUrl = 'https://gochopchop.com';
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

  private async request<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
    const headers: Record<string, string> = {
      ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
    };
    const timeoutMs = init?.timeoutMs ?? 15_000;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(`${this.serverUrl}${path}`, {
        ...init,
        headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) },
        ...(controller && !init?.signal ? { signal: controller.signal } : {}),
      });
      if (!res.ok) {
        let msg = `请求失败 (${res.status})`;
        try {
          const data = (await res.json()) as { error?: string };
          if (data?.error) msg = data.error;
        } catch {
          // ignore parse failure
        }
        const err = new Error(msg) as ApiError;
        err.status = res.status;
        throw err;
      }
      if (res.status === 204) return undefined as T;
      return res.json() as Promise<T>;
    } catch (err) {
      if ((err as ApiError)?.status !== undefined) throw err;
      const netErr = (
        err instanceof Error ? err : new Error('网络连接失败，请检查网络或服务器地址')
      ) as ApiError;
      if (netErr.name === 'AbortError') {
        netErr.message = '请求超时，请检查网络连接';
      }
      netErr.isNetwork = true;
      throw netErr;
    } finally {
      if (timer) clearTimeout(timer);
    }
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
    aiConfigured?: boolean;
  }> {
    return this.request('/auth/me');
  }

  async exchangeCode(code: string, deviceName = 'ChopChop Mobile'): Promise<{ token: string; user: AuthUser }> {
    return this.request('/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({ code, deviceName }),
    });
  }

  async loginWithPassword(
    email: string,
    password: string,
    deviceName = 'ChopChop Mobile'
  ): Promise<
    | { mfaRequired?: false; token: string; user: AuthUser }
    | { mfaRequired: true; mfaToken: string; deviceClasses: string[] }
  > {
    return this.request('/auth/password-login', {
      method: 'POST',
      body: JSON.stringify({ email, password, client: 'mobile', deviceName }),
    });
  }

  async sendLoginOtp(email: string): Promise<{ ok: boolean; otpToken: string; cooldownSeconds: number }> {
    return this.request('/auth/otp-login/send', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  async verifyLoginOtp(
    otpToken: string,
    code: string,
    deviceName = 'ChopChop Mobile'
  ): Promise<{ token: string; user: AuthUser }> {
    return this.request('/auth/otp-login/verify', {
      method: 'POST',
      body: JSON.stringify({ otpToken, code, client: 'mobile', deviceName }),
    });
  }

  async verifyMfa(
    mfaToken: string,
    code: string,
    deviceName = 'ChopChop Mobile'
  ): Promise<{ token: string; user: AuthUser }> {
    return this.request('/auth/mfa-verify', {
      method: 'POST',
      body: JSON.stringify({ mfaToken, code, client: 'mobile', deviceName }),
    });
  }

  async registerWithEmail(input: {
    email: string;
    name?: string;
    password: string;
  }): Promise<{ ok: boolean; requiresEmailVerification: boolean; message: string }> {
    return this.request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async forgotPassword(email: string): Promise<{ ok: boolean; message: string }> {
    return this.request('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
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

  private wsConnectSeq = 0;

  async issueWsTicket(): Promise<{ ticket: string; expiresInMs: number }> {
    return this.request('/api/ws-ticket', { method: 'POST', timeoutMs: 8_000 });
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
    const seq = ++this.wsConnectSeq;
    void this.openWsWithTicket(seq);
  }

  private scheduleReconnect() {
    if (this.intentionalClose) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const delay = Math.min(30_000, 1500 * Math.pow(1.6, this.reconnectAttempt));
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => this.connectWs(), delay);
  }

  private async openWsWithTicket(seq: number) {
    const wsBase = this.serverUrl.replace(/^http/i, 'ws');
    let url = `${wsBase}/ws`;

    if (this.token) {
      try {
        const { ticket } = await this.issueWsTicket();
        if (this.intentionalClose || seq !== this.wsConnectSeq) return;
        url = `${wsBase}/ws?ticket=${encodeURIComponent(ticket)}`;
      } catch (err) {
        if (this.intentionalClose || seq !== this.wsConnectSeq) return;
        const status = (err as ApiError)?.status;
        if (status === 401) {
          this.emitStatus(false);
          return;
        }
        if (status === 404 || status === 405) {
          // Fallback for older servers without /api/ws-ticket
          url = `${wsBase}/ws?token=${encodeURIComponent(this.token)}`;
        } else {
          this.emitStatus(false);
          this.scheduleReconnect();
          return;
        }
      }
    }

    if (this.intentionalClose || seq !== this.wsConnectSeq) return;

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
        this.scheduleReconnect();
      };
    } catch {
      this.emitStatus(false);
      this.scheduleReconnect();
    }
  }

  disconnectWs() {
    this.intentionalClose = true;
    this.wsConnectSeq += 1;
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

  async parseTask(input: TaskParseRequest): Promise<TaskParseResult> {
    return this.request('/api/tasks/parse', {
      method: 'POST',
      body: JSON.stringify(input),
      timeoutMs: 12_000,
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

  async setTaskStatus(
    id: string,
    status: import('@chopchop/shared').TaskStatus,
    scope: import('@chopchop/shared').TaskStatusScope = 'single'
  ): Promise<{ task: TaskRecord; next?: TaskRecord | null; affectedIds?: string[] }> {
    return this.request(`/api/tasks/${encodeURIComponent(id)}/status`, {
      method: 'POST',
      body: JSON.stringify({ status, scope }),
    });
  }

  async deleteTask(id: string, mode?: 'default' | 'single' | 'series'): Promise<{ ok: boolean }> {
    const q = mode && mode !== 'default' ? `?mode=${encodeURIComponent(mode)}` : '';
    return this.request(`/api/tasks/${encodeURIComponent(id)}${q}`, { method: 'DELETE' });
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
      defaultTaskKind?: import('@chopchop/shared').TaskKind | null;
      archived?: boolean;
      icon?: string | null;
      color?: string | null;
    }
  ): Promise<TaskProject> {
    return this.request(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  async applyProjectTaskKind(
    id: string,
    kind: import('@chopchop/shared').TaskKind
  ): Promise<{ updated: number }> {
    return this.request(`/api/projects/${encodeURIComponent(id)}/apply-task-kind`, {
      method: 'POST',
      body: JSON.stringify({ kind }),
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

  async updateGroup(
    id: string,
    patch: {
      name?: string;
      icon?: string | null;
      color?: string | null;
      defaultTaskKind?: import('@chopchop/shared').TaskKind | null;
    }
  ): Promise<TaskGroup> {
    return this.request(`/api/groups/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  async applyGroupTaskKind(
    id: string,
    kind: import('@chopchop/shared').TaskKind
  ): Promise<{ updated: number }> {
    return this.request(`/api/groups/${encodeURIComponent(id)}/apply-task-kind`, {
      method: 'POST',
      body: JSON.stringify({ kind }),
    });
  }

  async renameGroup(id: string, name: string): Promise<TaskGroup> {
    return this.updateGroup(id, { name });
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

  // ---- Account Compliance ----

  async deleteAccount(): Promise<{ ok: boolean }> {
    return this.request('/api/account', {
      method: 'DELETE',
      body: JSON.stringify({ confirm: 'DELETE' }),
    });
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

  async listReminderHistory(limit = 60): Promise<{ reminders: PersistentReminder[] }> {
    return this.request(`/api/reminders/history?limit=${Math.max(1, Math.min(200, limit))}`);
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
