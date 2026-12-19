import { ChopChopMobileClient } from '../src/services/api';

describe('ChopChopMobileClient', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('normalizes trailing slashes and builds mobile login URL', () => {
    const client = new ChopChopMobileClient();
    client.configure('https://chop.cone387.top///', 'cc_test_token');
    expect(client.getServerUrl()).toBe('https://chop.cone387.top');
    expect(client.getMobileLoginUrl()).toBe('https://chop.cone387.top/auth/login?client=mobile');
  });

  test('attaches Bearer token header on authenticated API calls', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ count: 3 }),
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const client = new ChopChopMobileClient();
    client.configure('https://chop.cone387.top', 'cc_secret_123');
    const res = await client.todayCount();

    expect(res).toEqual({ count: 3 });
    expect(mockFetch).toHaveBeenCalledWith(
      'https://chop.cone387.top/api/tasks/today-count',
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
    client.configure('https://chop.cone387.top', null);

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
    client.configure('https://chop.cone387.top', 'cc_secret_123');

    const ticketRes = await client.issueWsTicket();
    expect(ticketRes.ticket).toBe('ws_t_123');
    expect(mockFetch).toHaveBeenCalledWith(
      'https://chop.cone387.top/api/ws-ticket',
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
      'https://chop.cone387.top/api/reminders/history?limit=30',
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
});
