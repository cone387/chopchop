import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  TASK_STATUS_LABELS,
  type PersistentReminder,
  type PersistentReminderActionInput,
  type TaskCreateInput,
  type TaskGroup,
  type TaskProject,
  type TaskRecord,
  type TaskSelectField,
  type TaskStatus,
  type TaskStatusScope,
  type TaskUpdateInput,
  type TaskView,
  type UserCloudSettings,
} from '@chopchop/shared';

const SNAPSHOT_KEY = 'chopchop_offline_snapshot_v1';
const QUEUE_KEY = 'chopchop_offline_queue_v1';
const ISSUES_KEY = 'chopchop_sync_issues_v1';
const MAX_ISSUES = 30;

export interface OfflineSnapshot {
  serverUrl: string;
  userId: string;
  cachedAt: number;
  tasks: TaskRecord[];
  doneTasks: TaskRecord[];
  totalDone: number;
  projects: TaskProject[];
  groups: TaskGroup[];
  views: TaskView[];
  fields: TaskSelectField[];
  reminders: PersistentReminder[];
  activeReminderCount: number;
  cloudSettings: UserCloudSettings;
}

export type OfflineMutation =
  | { id: string; createdAt: number; type: 'createTask'; tempId: string; input: TaskCreateInput }
  | { id: string; createdAt: number; type: 'updateTask'; taskId: string; input: TaskUpdateInput }
  | { id: string; createdAt: number; type: 'completeTask'; taskId: string }
  | { id: string; createdAt: number; type: 'reopenTask'; taskId: string }
  | { id: string; createdAt: number; type: 'setTaskStatus'; taskId: string; status: TaskStatus; scope?: TaskStatusScope }
  | { id: string; createdAt: number; type: 'deleteTask'; taskId: string }
  | { id: string; createdAt: number; type: 'toggleChecklist'; taskId: string; itemId: string; done: boolean }
  | { id: string; createdAt: number; type: 'actOnReminder'; reminderId: string; input: PersistentReminderActionInput }
  | { id: string; createdAt: number; type: 'ackAllReminders' };

export interface SyncIssue {
  id: string;
  mutation: OfflineMutation;
  summary: string;
  reason: string;
  status?: number;
  failedAt: number;
}

export function describeMutation(m: OfflineMutation): string {
  switch (m.type) {
    case 'createTask':
      return `创建任务「${m.input.title}」`;
    case 'updateTask':
      return `更新任务${m.input.title ? `「${m.input.title}」` : ''}`;
    case 'completeTask':
      return '完成任务';
    case 'reopenTask':
      return '重新打开任务';
    case 'setTaskStatus':
      return `将任务改为${TASK_STATUS_LABELS[m.status]}`;
    case 'deleteTask':
      return '删除任务';
    case 'toggleChecklist':
      return m.done ? '勾选子任务' : '取消勾选子任务';
    case 'actOnReminder':
      return m.input.action === 'done'
        ? '完成提醒任务'
        : m.input.action === 'snooze'
          ? '延后提醒'
          : '确认提醒';
    case 'ackAllReminders':
      return '全部确认提醒';
  }
}

export function createMutationId(): string {
  return `mut_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function loadOfflineSnapshot(
  serverUrl: string,
  userId: string
): Promise<OfflineSnapshot | null> {
  try {
    const raw = await AsyncStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineSnapshot;
    if (parsed.serverUrl !== serverUrl || parsed.userId !== userId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveOfflineSnapshot(snapshot: OfflineSnapshot): Promise<void> {
  try {
    await AsyncStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadMutationQueue(): Promise<OfflineMutation[]> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineMutation[]) : [];
  } catch {
    return [];
  }
}

export async function saveMutationQueue(queue: OfflineMutation[]): Promise<void> {
  try {
    if (queue.length === 0) {
      await AsyncStorage.removeItem(QUEUE_KEY);
    } else {
      await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    }
  } catch {
    // ignore
  }
}

export async function enqueueMutation(mutation: OfflineMutation): Promise<OfflineMutation[]> {
  const queue = await loadMutationQueue();
  const next = [...queue, mutation];
  await saveMutationQueue(next);
  return next;
}

/** Rewrites references to a temporary task ID after a queued createTask succeeds on the server. */
export function remapTempTaskId(
  queue: OfflineMutation[],
  tempId: string,
  realId: string
): OfflineMutation[] {
  return queue.map(m => {
    if ('taskId' in m && m.taskId === tempId) {
      return { ...m, taskId: realId };
    }
    return m;
  });
}

export async function loadSyncIssues(): Promise<SyncIssue[]> {
  try {
    const raw = await AsyncStorage.getItem(ISSUES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SyncIssue[]) : [];
  } catch {
    return [];
  }
}

export async function saveSyncIssues(issues: SyncIssue[]): Promise<void> {
  try {
    if (issues.length === 0) {
      await AsyncStorage.removeItem(ISSUES_KEY);
    } else {
      await AsyncStorage.setItem(ISSUES_KEY, JSON.stringify(issues.slice(0, MAX_ISSUES)));
    }
  } catch {
    // ignore
  }
}

export async function recordSyncIssue(
  mutation: OfflineMutation,
  reason: string,
  status?: number
): Promise<SyncIssue[]> {
  const existing = await loadSyncIssues();
  const issue: SyncIssue = {
    id: `issue_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    mutation,
    summary: describeMutation(mutation),
    reason,
    status,
    failedAt: Date.now(),
  };
  const next = [issue, ...existing].slice(0, MAX_ISSUES);
  await saveSyncIssues(next);
  return next;
}

export async function clearOfflineCache(): Promise<void> {
  await Promise.all([
    AsyncStorage.removeItem(SNAPSHOT_KEY),
    AsyncStorage.removeItem(QUEUE_KEY),
    AsyncStorage.removeItem(ISSUES_KEY),
  ]);
}
