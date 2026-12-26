import { ChopChopMobileClient } from '../src/services/api';

describe('ChopChopMobileClient', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('normalizes trailing slashes and builds mobile login URL', () => {
    const client = new ChopChopMobileClient();
    client.configure('https://gochopchop.com///', 'cc_test_token');
    expect(client.getServerUrl()).toBe('https://gochopchop.com');
    expect(client.getMobileLoginUrl()).toBe('https://gochopchop.com/auth/login?client=mobile');
  });

  test('attaches Bearer token header on authenticated API calls', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ count: 3 }),
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const client = new ChopChopMobileClient();
    client.configure('https://gochopchop.com', 'cc_secret_123');
    const res = await client.todayCount();

    expect(res).toEqual({ count: 3 });
    expect(mockFetch).toHaveBeenCalledWith(
      'https://gochopchop.com/api/tasks/today-count',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer cc_secret_123',
        }),
      })
    );
  });

  test('surfaces server error message and HTTP status on failure', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: '未登录或登录已过期。' }),
    }) as unknown as typeof fetch;

    const client = new ChopChopMobileClient();
    client.configure('https://gochopchop.com', null);

    await expect(client.listProjects()).rejects.toMatchObject({
      message: '未登录或登录已过期。',
      status: 401,
    });
  });

  test('supports parseTask, reminder history, ws-ticket, and appearance updates', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ticket: 'ws_t_123', expiresInMs: 60000 }),
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const client = new ChopChopMobileClient();
    client.configure('https://gochopchop.com', 'cc_secret_123');

    const ticketRes = await client.issueWsTicket();
    expect(ticketRes.ticket).toBe('ws_t_123');
    expect(mockFetch).toHaveBeenCalledWith(
      'https://gochopchop.com/api/ws-ticket',
      expect.objectContaining({ method: 'POST' })
    );

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ title: '开会', source: 'llm' }),
    });
    const parsed = await client.parseTask({ text: '明天下午3点开会' });
    expect(parsed).toEqual({ title: '开会', source: 'llm' });

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ reminders: [] }),
    });
    const history = await client.listReminderHistory(30);
    expect(history).toEqual({ reminders: [] });
    expect(mockFetch).toHaveBeenLastCalledWith(
      'https://gochopchop.com/api/reminders/history?limit=30',
      expect.anything()
    );

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ id: 'g1', name: '工作', icon: 'briefcase', color: 'blue' }),
    });
    const group = await client.updateGroup('g1', { icon: 'briefcase', color: 'blue' });
    expect(group).toMatchObject({ icon: 'briefcase', color: 'blue' });
  });

  test('supports 6-digit email OTP registration and verification', async () => {
    const mockFetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          verificationMethod: 'otp',
          requiresEmailVerification: true,
          registerToken: 'reg_tok_123',
          cooldownSeconds: 60,
          message: '6 位注册验证码已发送到你的邮箱，10 分钟内有效。',
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          token: 'cc_new_device_tok',
          user: { id: 'u_new', email: 'new@gochopchop.com', name: 'New' },
        }),
      });
    global.fetch = mockFetch as unknown as typeof fetch;

    const client = new ChopChopMobileClient();
    client.configure('https://gochopchop.com', null);

    const reg = await client.registerWithEmail({
      email: 'new@gochopchop.com',
      password: 'StrongPassword123',
      name: 'New',
    });
    expect(reg.verificationMethod).toBe('otp');
    expect(reg.registerToken).toBe('reg_tok_123');
    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      'https://gochopchop.com/auth/register',
      expect.objectContaining({ method: 'POST' })
    );

    const verified = await client.verifyRegisterOtp('reg_tok_123', '654321', 'ChopChop iOS');
    expect(verified.token).toBe('cc_new_device_tok');
    expect(verified.user.email).toBe('new@gochopchop.com');
    expect(mockFetch).toHaveBeenNthCalledWith(
      2,
      'https://gochopchop.com/auth/register/verify',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          registerToken: 'reg_tok_123',
          code: '654321',
          client: 'mobile',
          deviceName: 'ChopChop iOS',
        }),
      })
    );
  });

  describe('WebSocket lifecycle and resilience', () => {
    const originalWebSocket = global.WebSocket;

    class MockWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      static instances: MockWebSocket[] = [];

      readyState = MockWebSocket.CONNECTING;
      url: string;
      onopen: (() => void) | null = null;
      onmessage: ((event: { data: string }) => void) | null = null;
      onerror: ((event: { message?: string }) => void) | null = null;
      onclose: ((event: { code: number; reason?: string }) => void) | null = null;
      closeCalled = false;

      constructor(url: string) {
        this.url = url;
        MockWebSocket.instances.push(this);
      }

      emitOpen() {
        this.readyState = MockWebSocket.OPEN;
        this.onopen?.();
      }

      emitClose(code = 1006, reason = '') {
        this.readyState = MockWebSocket.CLOSED;
        this.onclose?.({ code, reason });
      }

      close() {
        this.closeCalled = true;
        this.readyState = MockWebSocket.CLOSED;
      }
    }

    beforeEach(() => {
      jest.useFakeTimers();
      MockWebSocket.instances = [];
      (global as unknown as { WebSocket: typeof MockWebSocket }).WebSocket = MockWebSocket;
    });

    afterEach(() => {
      jest.useRealTimers();
      global.WebSocket = originalWebSocket;
    });

    const flushMicrotasks = async () => {
      for (let i = 0; i < 8; i++) {
        await Promise.resolve();
      }
    };

    test('connects using a ws-ticket and ignores stale close events after forced reconnect', async () => {
      let ticketSeq = 0;
      global.fetch = jest.fn().mockImplementation(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ ticket: `t_${++ticketSeq}`, expiresInMs: 60000 }),
      })) as unknown as typeof fetch;

      const client = new ChopChopMobileClient();
      client.configure('https://gochopchop.com', 'cc_token_1');
      const statuses: boolean[] = [];
      client.onWsStatus(s => statuses.push(s));

      client.connectWs();
      await flushMicrotasks();
      expect(MockWebSocket.instances).toHaveLength(1);
      expect(MockWebSocket.instances[0].url).toBe('wss://gochopchop.com/ws?ticket=t_1');

      MockWebSocket.instances[0].emitOpen();
      expect(client.isWsConnected()).toBe(true);

      // Force reconnect (e.g. after returning from iOS background)
      client.connectWs({ force: true, resetBackoff: true });
      await flushMicrotasks();
      expect(MockWebSocket.instances).toHaveLength(2);
      expect(MockWebSocket.instances[0].closeCalled).toBe(true);

      MockWebSocket.instances[1].emitOpen();
      expect(client.isWsConnected()).toBe(true);

      // Late close from old socket must NOT mark the new socket disconnected
      MockWebSocket.instances[0].emitClose(1000, 'stale');
      expect(client.isWsConnected()).toBe(true);
      expect(statuses[statuses.length - 1]).toBe(true);

      client.disconnectWs();
    });

    test('retries once on 4401 close with a fresh ticket and aborts handshake timeout after 12s', async () => {
      let ticketSeq = 0;
      global.fetch = jest.fn().mockImplementation(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ ticket: `t_${++ticketSeq}`, expiresInMs: 60000 }),
      })) as unknown as typeof fetch;

      const client = new ChopChopMobileClient();
      client.configure('https://gochopchop.com', 'cc_token_2');

      client.connectWs();
      await flushMicrotasks();
      expect(MockWebSocket.instances).toHaveLength(1);

      // Server restarted and rejected the first single-use ticket with 4401
      MockWebSocket.instances[0].emitClose(4401, 'Unauthorized');
      expect(client.isWsConnected()).toBe(false);

      // Advance past initial backoff (1500ms) -> client requests a fresh ticket and reconnects
      jest.advanceTimersByTime(1600);
      await flushMicrotasks();
      expect(MockWebSocket.instances).toHaveLength(2);
      expect(MockWebSocket.instances[1].url).toBe('wss://gochopchop.com/ws?ticket=t_2');

      // Second socket hangs in CONNECTING for 12s -> timeout closes it and schedules retry
      jest.advanceTimersByTime(12_100);
      expect(MockWebSocket.instances[1].closeCalled).toBe(true);
      expect(client.getLastWsError()).toBe('实时通道握手超时');

      client.disconnectWs();
    });

    test('automatically falls back to HTTPS SSE (/api/events) when WS handshake fails after ws-ticket succeeds', async () => {
      const originalXhr = global.XMLHttpRequest;
      class MockXhr {
        static instances: MockXhr[] = [];
        readyState = 0;
        status = 0;
        responseText = '';
        method = '';
        url = '';
        headers: Record<string, string> = {};
        aborted = false;
        onreadystatechange: (() => void) | null = null;

        constructor() {
          MockXhr.instances.push(this);
        }
        open(method: string, url: string) {
          this.method = method;
          this.url = url;
          this.readyState = 1;
        }
        setRequestHeader(k: string, v: string) {
          this.headers[k] = v;
        }
        send() {}
        abort() {
          this.aborted = true;
          this.readyState = 4;
        }
        emitChunk(chunk: string, status = 200) {
          this.status = status;
          this.responseText += chunk;
          this.readyState = 3;
          this.onreadystatechange?.();
        }
      }
      (global as unknown as { XMLHttpRequest: typeof MockXhr }).XMLHttpRequest = MockXhr;

      try {
        global.fetch = jest.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({ ticket: 't_sse_1', expiresInMs: 60000 }),
        }) as unknown as typeof fetch;

        const client = new ChopChopMobileClient();
        client.configure('https://gochopchop.com', 'cc_token_sse');
        const received: unknown[] = [];
        client.onWsEvent(ev => received.push(ev));

        client.connectWs();
        await flushMicrotasks();
        expect(MockWebSocket.instances).toHaveLength(1);

        // Simulate iOS SocketRocket TLS 1.2 failure (closes 1006 before opening)
        MockWebSocket.instances[0].emitClose(1006, 'Connection reset by peer');

        // Immediately falls back to SSE over XMLHttpRequest
        expect(MockXhr.instances).toHaveLength(1);
        expect(MockXhr.instances[0].url).toBe('https://gochopchop.com/api/events');
        expect(MockXhr.instances[0].headers.Authorization).toBe('Bearer cc_token_sse');

        // Server streams connected + tasks:changed events
        MockXhr.instances[0].emitChunk(
          'data: {"type":"connected","userId":"u1","activeReminderCount":2}\n\n'
        );
        expect(client.isWsConnected()).toBe(true);

        MockXhr.instances[0].emitChunk(
          ': keepalive\n\ndata: {"type":"tasks:changed","revisionAt":123}\n\n'
        );
        expect(received).toEqual([
          { type: 'connected', userId: 'u1', activeReminderCount: 2 },
          { type: 'tasks:changed', revisionAt: 123 },
        ]);

        client.disconnectWs();
        expect(MockXhr.instances[0].aborted).toBe(true);
        expect(client.isWsConnected()).toBe(false);
      } finally {
        global.XMLHttpRequest = originalXhr;
      }
    });
  });
});
