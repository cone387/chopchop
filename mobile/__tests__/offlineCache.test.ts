const mockMemStore = new Map<string, string>();

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockMemStore.get(key) ?? null),
  setItem: jest.fn(async (key: string, val: string) => {
    mockMemStore.set(key, val);
  }),
  removeItem: jest.fn(async (key: string) => {
    mockMemStore.delete(key);
  }),
}));

import {
  clearOfflineCache,
  createMutationId,
  describeMutation,
  enqueueMutation,
  loadMutationQueue,
  loadOfflineSnapshot,
  loadSyncIssues,
  recordSyncIssue,
  remapTempTaskId,
  saveOfflineSnapshot,
  type OfflineMutation,
} from '../src/services/offlineCache';

describe('offlineCache', () => {
  beforeEach(() => {
    mockMemStore.clear();
  });

  test('saves and loads snapshots scoped by serverUrl and userId', async () => {
    await saveOfflineSnapshot({
      serverUrl: 'https://chop.cone387.top',
      userId: 'u1',
      cachedAt: 123456,
      tasks: [],
      doneTasks: [],
      totalDone: 0,
      projects: [],
      groups: [],
      views: [],
      fields: [],
      reminders: [],
      activeReminderCount: 0,
      cloudSettings: { defaultReminderIntervalMinutes: 5 },
    });

    const hit = await loadOfflineSnapshot('https://chop.cone387.top', 'u1');
    expect(hit?.cachedAt).toBe(123456);

    const missUser = await loadOfflineSnapshot('https://chop.cone387.top', 'u2');
    expect(missUser).toBeNull();

    const missServer = await loadOfflineSnapshot('https://other.example.com', 'u1');
    expect(missServer).toBeNull();
  });

  test('enqueues mutations and remaps temporary task IDs after createTask', async () => {
    const m1: OfflineMutation = {
      id: createMutationId(),
      createdAt: Date.now(),
      type: 'createTask',
      tempId: 'local_1',
      input: { title: '离线任务' },
    };
    const m2: OfflineMutation = {
      id: createMutationId(),
      createdAt: Date.now(),
      type: 'completeTask',
      taskId: 'local_1',
    };
    await enqueueMutation(m1);
    await enqueueMutation(m2);

    const queue = await loadMutationQueue();
    expect(queue).toHaveLength(2);
    expect(describeMutation(queue[0])).toBe('创建任务「离线任务」');

    const remapped = remapTempTaskId(queue.slice(1), 'local_1', 'real_99');
    expect(remapped[0]).toMatchObject({ type: 'completeTask', taskId: 'real_99' });
  });

  test('records sync issues and clears all offline data on logout', async () => {
    const m: OfflineMutation = {
      id: createMutationId(),
      createdAt: Date.now(),
      type: 'deleteTask',
      taskId: 't_missing',
    };
    await recordSyncIssue(m, '任务不存在', 404);
    const issues = await loadSyncIssues();
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      summary: '删除任务',
      reason: '任务不存在',
      status: 404,
    });

    await clearOfflineCache();
    expect(await loadSyncIssues()).toHaveLength(0);
    expect(await loadMutationQueue()).toHaveLength(0);
  });
});
