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
  private sseXhr: XMLHttpRequest | null = null;
  private preferSse = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private sseKeepaliveTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private authCloseRetries = 0;
  private intentionalClose = false;
  private connected = false;
  private lastWsError: string | null = null;

  private readonly eventListeners = new Set<WsEventListener>();
  private readonly statusListeners = new Set<WsStatusListener>();

  configure(serverUrl: string, token: string | null) {
    const normalized = serverUrl.replace(/\/+$/, '');
    if (normalized !== this.serverUrl) {
      this.preferSse = false;
    }
    this.serverUrl = normalized;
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

  getLastWsError(): string | null {
    return this.lastWsError;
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
  }): Promise<{
    ok: boolean;
    verificationMethod?: 'otp' | 'link' | 'none';
    requiresEmailVerification: boolean;
    registerToken?: string;
    cooldownSeconds?: number;
    message: string;
  }> {
    return this.request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async verifyRegisterOtp(
    registerToken: string,
    code: string,
    deviceName = 'ChopChop Mobile'
  ): Promise<{ token: string; user: AuthUser }> {
    return this.request('/auth/register/verify', {
      method: 'POST',
      body: JSON.stringify({ registerToken, code, client: 'mobile', deviceName }),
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

  private clearConnectTimeout() {
    if (this.connectTimeoutTimer) {
      clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
  }

  private clearSseKeepalive() {
    if (this.sseKeepaliveTimer) {
      clearTimeout(this.sseKeepaliveTimer);
      this.sseKeepaliveTimer = null;
    }
  }

  private hasActiveRealtimeTransport(): boolean {
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return true;
    }
    if (this.sseXhr && this.sseXhr.readyState !== 4) {
      return true;
    }
    return false;
  }

  private closeActiveTransport() {
    this.clearConnectTimeout();
    this.clearSseKeepalive();
    if (this.ws) {
      const prev = this.ws;
      this.ws = null;
      try {
        prev.close();
      } catch {
        // ignore
      }
    }
    if (this.sseXhr) {
      const prevXhr = this.sseXhr;
      this.sseXhr = null;
      try {
        prevXhr.abort();
      } catch {
        // ignore
      }
    }
  }

  connectWs(options?: { force?: boolean; resetBackoff?: boolean }) {
    this.intentionalClose = false;
    if (options?.resetBackoff || options?.force) {
      this.reconnectAttempt = 0;
      this.authCloseRetries = 0;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (!options?.force && this.hasActiveRealtimeTransport()) {
      return;
    }
    if (this.ws || this.sseXhr) {
      this.closeActiveTransport();
      this.emitStatus(false);
    }
    const seq = ++this.wsConnectSeq;
    if (this.preferSse && this.token && typeof XMLHttpRequest !== 'undefined') {
      this.openSse(seq);
      return;
    }
    void this.openWsWithTicket(seq);
  }

  private scheduleReconnect() {
    if (this.intentionalClose) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const delay = Math.min(30_000, 1500 * Math.pow(1.6, this.reconnectAttempt));
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => this.connectWs(), delay);
  }

  private openSse(seq: number) {
    if (this.intentionalClose || seq !== this.wsConnectSeq) return;
    if (typeof XMLHttpRequest === 'undefined') {
      this.preferSse = false;
      void this.openWsWithTicket(seq);
      return;
    }

    const xhr = new XMLHttpRequest();
    this.sseXhr = xhr;
    let parsedOffset = 0;
    let lineBuffer = '';
    let opened = false;

    const resetKeepaliveWatchdog = () => {
      this.clearSseKeepalive();
      this.sseKeepaliveTimer = setTimeout(() => {
        if (this.sseXhr !== xhr) return;
        this.lastWsError = '实时通道心跳超时';
        this.closeActiveTransport();
        this.emitStatus(false);
        if (!this.intentionalClose) this.scheduleReconnect();
      }, 75_000);
    };

    const processIncremental = () => {
      const text = xhr.responseText || '';
      if (text.length <= parsedOffset) return;
      const chunk = text.slice(parsedOffset);
      parsedOffset = text.length;
      resetKeepaliveWatchdog();

      lineBuffer += chunk;
      const lines = lineBuffer.split(/\r?\n/);
      lineBuffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload) continue;
        try {
          const parsed = JSON.parse(payload) as ServerWsEvent;
          this.eventListeners.forEach(fn => fn(parsed));
        } catch {
          // ignore malformed SSE payloads
        }
      }

      // Recycle the XHR stream once buffered text exceeds 256 KB so long-lived sessions stay lean
      if (text.length > 256 * 1024 && this.sseXhr === xhr && !this.intentionalClose) {
        this.sseXhr = null;
        this.clearSseKeepalive();
        try {
          xhr.abort();
        } catch {
          // ignore
        }
        const nextSeq = ++this.wsConnectSeq;
        this.openSse(nextSeq);
      }
    };

    this.clearConnectTimeout();
    this.connectTimeoutTimer = setTimeout(() => {
      if (this.sseXhr !== xhr || opened) return;
      this.lastWsError = '实时通道连接超时';
      this.closeActiveTransport();
      this.emitStatus(false);
      if (!this.intentionalClose) this.scheduleReconnect();
    }, 12_000);

    try {
      xhr.open('GET', `${this.serverUrl}/api/events`, true);
      xhr.setRequestHeader('Accept', 'text/event-stream');
      if (this.token) {
        xhr.setRequestHeader('Authorization', `Bearer ${this.token}`);
      }
      xhr.onreadystatechange = () => {
        if (this.sseXhr !== xhr) return;
        if (xhr.readyState === 2 || xhr.readyState === 3) {
          if (xhr.status === 200) {
            if (!opened) {
              opened = true;
              this.clearConnectTimeout();
              this.reconnectAttempt = 0;
              this.authCloseRetries = 0;
              this.lastWsError = null;
              this.emitStatus(true);
              resetKeepaliveWatchdog();
            }
            if (xhr.readyState === 3) {
              processIncremental();
            }
            return;
          }
          if (xhr.status === 401) {
            this.closeActiveTransport();
            this.lastWsError = '登录状态已失效';
            this.emitStatus(false);
            return;
          }
          if (xhr.status === 404 || xhr.status === 405) {
            this.preferSse = false;
            this.closeActiveTransport();
            this.emitStatus(false);
            if (!this.intentionalClose) this.scheduleReconnect();
            return;
          }
        }

        if (xhr.readyState === 4) {
          if (xhr.status === 200 && opened) {
            processIncremental();
          }
          const status = xhr.status;
          this.clearConnectTimeout();
          this.clearSseKeepalive();
          this.sseXhr = null;
          this.emitStatus(false);
          if (this.intentionalClose) return;
          if (status === 401) {
            this.lastWsError = '登录状态已失效';
            return;
          }
          if (status === 404 || status === 405) {
            this.preferSse = false;
          }
          this.scheduleReconnect();
        }
      };
      xhr.send();
    } catch (err) {
      this.closeActiveTransport();
      this.lastWsError = err instanceof Error ? err.message : '实时通道初始化失败';
      this.emitStatus(false);
      this.scheduleReconnect();
    }
  }

  private async openWsWithTicket(seq: number) {
    const wsBase = this.serverUrl.replace(/^http/i, 'ws');
    let url = `${wsBase}/ws`;
    let ticketSucceeded = false;

    if (this.token) {
      try {
        const { ticket } = await this.issueWsTicket();
        if (this.intentionalClose || seq !== this.wsConnectSeq) return;
        ticketSucceeded = true;
        url = `${wsBase}/ws?ticket=${encodeURIComponent(ticket)}`;
      } catch (err) {
        if (this.intentionalClose || seq !== this.wsConnectSeq) return;
        const status = (err as ApiError)?.status;
        if (status === 401) {
          this.lastWsError = '登录状态已失效';
          this.emitStatus(false);
          return;
        }
        if (status === 404 || status === 405) {
          // Fallback for older servers without /api/ws-ticket
          url = `${wsBase}/ws?token=${encodeURIComponent(this.token)}`;
        } else {
          this.lastWsError = err instanceof Error ? err.message : '获取实时通道凭证失败';
          this.emitStatus(false);
          this.scheduleReconnect();
          return;
        }
      }
    }

    if (this.intentionalClose || seq !== this.wsConnectSeq) return;

    try {
      let wsOpened = false;
      const ws = new WebSocket(url);
      this.ws = ws;
      this.clearConnectTimeout();
      this.connectTimeoutTimer = setTimeout(() => {
        if (this.ws !== ws || ws.readyState !== WebSocket.CONNECTING) return;
        this.lastWsError = '实时通道握手超时';
        this.ws = null;
        try {
          ws.close();
        } catch {
          // ignore
        }
        this.emitStatus(false);
        if (!this.intentionalClose) {
          if (!wsOpened && ticketSucceeded && this.token && typeof XMLHttpRequest !== 'undefined') {
            this.preferSse = true;
            this.openSse(seq);
          } else {
            this.scheduleReconnect();
          }
        }
      }, 12_000);

      ws.onopen = () => {
        if (this.ws !== ws) return;
        wsOpened = true;
        this.clearConnectTimeout();
        this.reconnectAttempt = 0;
        this.authCloseRetries = 0;
        this.lastWsError = null;
        this.emitStatus(true);
      };
      ws.onmessage = event => {
        if (this.ws !== ws) return;
        try {
          const parsed = JSON.parse(String(event.data)) as ServerWsEvent;
          this.eventListeners.forEach(fn => fn(parsed));
        } catch {
          // ignore malformed messages
        }
      };
      ws.onerror = event => {
        if (this.ws !== ws) return;
        const msg = (event as { message?: string } | undefined)?.message;
        if (msg) this.lastWsError = msg;
        // onclose will handle reconnect
      };
      ws.onclose = event => {
        if (this.ws !== ws) return;
        this.clearConnectTimeout();
        this.ws = null;
        this.emitStatus(false);
        if (this.intentionalClose) return;
        if (event.code === 4401) {
          if (this.token && this.authCloseRetries < 2) {
            this.authCloseRetries += 1;
            this.scheduleReconnect();
          } else {
            this.lastWsError = event.reason || '实时通道鉴权失败';
          }
          return;
        }
        if (event.reason) this.lastWsError = event.reason;
        // When HTTPS /api/ws-ticket succeeded yet WebSocket failed before opening (e.g., iOS SocketRocket
        // TLS 1.2 handshake failure against a TLS 1.3-only edge), switch immediately to HTTPS SSE streaming.
        if (!wsOpened && ticketSucceeded && this.token && typeof XMLHttpRequest !== 'undefined') {
          this.preferSse = true;
          this.openSse(seq);
          return;
        }
        this.scheduleReconnect();
      };
    } catch (err) {
      this.clearConnectTimeout();
      this.lastWsError = err instanceof Error ? err.message : '实时通道初始化失败';
      this.emitStatus(false);
      if (ticketSucceeded && this.token && typeof XMLHttpRequest !== 'undefined') {
        this.preferSse = true;
        this.openSse(seq);
        return;
      }
      this.scheduleReconnect();
    }
  }

  disconnectWs() {
    this.intentionalClose = true;
    this.wsConnectSeq += 1;
    this.reconnectAttempt = 0;
    this.authCloseRetries = 0;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.closeActiveTransport();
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
