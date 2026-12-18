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
});
