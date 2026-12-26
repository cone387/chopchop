import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import * as Notifications from 'expo-notifications';
import * as Haptics from 'expo-haptics';
import {
  parseTaskLocally,
  type AuthUser,
  type PersistentReminder,
  type PersistentReminderActionInput,
  type TaskCreateInput,
  type TaskGroup,
  type TaskParseRequest,
  type TaskParseResult,
  type TaskProject,
  type TaskRecord,
  type TaskSelectField,
  type TaskSelectFieldInput,
  type TaskSelectFieldUpdateInput,
  type TaskUpdateInput,
  type TaskView,
  type TaskViewInput,
  type UserCloudSettings,
} from '@chopchop/shared';
import { apiClient, isNetworkError, type ApiError } from '../services/api';
import {
  DEFAULT_UI_PREFS,
  getCachedUser,
  getLegalConsentAgreed,
  getMobileUIPrefs,
  getRememberedEmail,
  getStoredServerUrl,
  getStoredToken,
  getWelcomeGuideSeen,
  setCachedUser,
  setLegalConsentAgreed,
  setMobileUIPrefs,
  setRememberedEmail,
  setStoredServerUrl,
  setStoredToken,
  setWelcomeGuideSeen,
  type MobileUIPreferences,
} from '../services/storage';
import {
  clearOfflineCache,
  createMutationId,
  enqueueMutation,
  loadMutationQueue,
  loadOfflineSnapshot,
  loadSyncIssues,
  recordSyncIssue,
  remapTempTaskId,
  saveMutationQueue,
  saveOfflineSnapshot,
  saveSyncIssues,
  type OfflineMutation,
  type SyncIssue,
} from '../services/offlineCache';
import {
  NOTIFICATION_ACTION_ACK,
  NOTIFICATION_ACTION_DONE,
  NOTIFICATION_ACTION_SNOOZE_10,
  registerForPushNotificationsAsync,
  unregisterPushDeviceAsync,
  updateAppBadgeCount,
  type PushRegistrationStatus,
} from '../services/notifications';
import type { TaskSelection } from '../utils/taskHelpers';

WebBrowser.maybeCompleteAuthSession();

interface AppContextValue {
  // Auth
  ready: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  serverUrl: string;
  legalAgreed: boolean;
  rememberedEmail: string;
  oidcConfigured: boolean;
  devAuthBypass: boolean;
  aiConfigured: boolean;
  wsConnected: boolean;
  isOffline: boolean;
  pendingSyncCount: number;
  syncIssues: SyncIssue[];
  syncIssuesOpen: boolean;
  setSyncIssuesOpen: (open: boolean) => void;
  trashOpen: boolean;
  setTrashOpen: (open: boolean) => void;
  welcomeGuideOpen: boolean;
  setWelcomeGuideOpen: (open: boolean) => void;
  dismissWelcomeGuide: () => void;
  pushStatus: PushRegistrationStatus | null;

  // Data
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
  refreshing: boolean;
  error: string | null;

  // Navigation & UI state
  selection: TaskSelection;
  setSelection: (sel: TaskSelection) => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  drawerDragRef: React.MutableRefObject<{
    updateOpenDrag: (dx: number) => void;
    finishOpenDrag: (dx: number, vx: number) => void;
    cancelOpenDrag: () => void;
    isDraggingOpen: () => boolean;
  } | null>;
  uiPrefs: MobileUIPreferences;
  updateUiPrefs: (patch: Partial<MobileUIPreferences>) => void;
  reminderModalOpen: boolean;
  setReminderModalOpen: (open: boolean) => void;
  editingTask: TaskRecord | null;
  setEditingTask: (task: TaskRecord | null) => void;
  clearError: () => void;

  // Auth actions
  updateServerUrl: (url: string) => Promise<void>;
  setLegalAgreed: (agreed: boolean) => void;
  saveRememberedEmail: (email: string) => void;
  loginWithPassword: (email: string, password: string) => Promise<{ mfaRequired: boolean; mfaToken?: string }>;
  sendLoginOtp: (email: string) => Promise<{ otpToken: string; cooldownSeconds: number }>;
  verifyLoginOtp: (otpToken: string, code: string) => Promise<void>;
  verifyMfa: (mfaToken: string, code: string) => Promise<void>;
  registerWithEmail: (input: { email: string; name?: string; password: string }) => Promise<{
    verificationMethod?: 'otp' | 'link' | 'none';
    requiresEmailVerification: boolean;
    registerToken?: string;
    cooldownSeconds?: number;
    message: string;
  }>;
  verifyRegisterOtp: (registerToken: string, code: string) => Promise<void>;
  forgotPassword: (email: string) => Promise<{ message: string }>;
  loginWithOidc: () => Promise<void>;
  loginWithCode: (code: string) => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  refreshPushRegistration: () => Promise<PushRegistrationStatus>;

  // Data actions
  refreshAll: (silent?: boolean) => Promise<void>;
  flushOfflineQueue: () => Promise<void>;
  retrySyncIssue: (issueId: string) => Promise<void>;
  dismissSyncIssue: (issueId: string) => Promise<void>;
  clearAllSyncIssues: () => Promise<void>;
  parseTaskText: (text: string, defaultProjectId?: string | null) => Promise<TaskParseResult>;
  loadMoreDone: () => Promise<void>;
  createTask: (input: TaskCreateInput) => Promise<TaskRecord>;
  updateTask: (id: string, input: TaskUpdateInput) => Promise<TaskRecord>;
  completeTask: (id: string) => Promise<void>;
  reopenTask: (id: string) => Promise<void>;
  setTaskStatus: (
    id: string,
    status: import('@chopchop/shared').TaskStatus,
    scope?: import('@chopchop/shared').TaskStatusScope
  ) => Promise<void>;
  deleteTask: (id: string, mode?: 'default' | 'single' | 'series') => Promise<void>;
  toggleChecklistItem: (taskId: string, itemId: string, done: boolean) => Promise<void>;
  completeOverdueSeries: (seriesId: string, ids: string[]) => Promise<void>;
  deleteOverdueSeries: (seriesId: string, ids: string[]) => Promise<void>;

  // Reminders
  actOnReminder: (id: string, input: PersistentReminderActionInput) => Promise<void>;
  ackAllReminders: () => Promise<void>;
  loadReminderHistory: (limit?: number) => Promise<PersistentReminder[]>;

  // Projects / Groups / Views / Fields / Settings
  createProject: (name: string, groupId?: string | null) => Promise<TaskProject>;
  updateProject: (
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
  ) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  applyProjectTaskKind: (id: string, kind: import('@chopchop/shared').TaskKind) => Promise<{ updated: number }>;
  createGroup: (name: string) => Promise<TaskGroup>;
  updateGroup: (
    id: string,
    patch: {
      name?: string;
      icon?: string | null;
      color?: string | null;
      defaultTaskKind?: import('@chopchop/shared').TaskKind | null;
    }
  ) => Promise<void>;
  applyGroupTaskKind: (id: string, kind: import('@chopchop/shared').TaskKind) => Promise<{ updated: number }>;
  renameGroup: (id: string, name: string) => Promise<void>;
  deleteGroup: (id: string) => Promise<void>;
  createView: (input: TaskViewInput) => Promise<TaskView>;
  updateView: (id: string, input: Partial<TaskViewInput>) => Promise<void>;
  deleteView: (id: string) => Promise<void>;
  createField: (input: TaskSelectFieldInput) => Promise<TaskSelectField>;
  updateField: (id: string, input: TaskSelectFieldUpdateInput) => Promise<void>;
  deleteField: (id: string) => Promise<void>;
  updateCloudSettings: (patch: Partial<UserCloudSettings>) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [serverUrl, setServerUrl] = useState('https://gochopchop.com');
  const [legalAgreed, setLegalAgreedState] = useState(false);
  const [rememberedEmail, setRememberedEmailState] = useState('');
  const [oidcConfigured, setOidcConfigured] = useState(true);
  const [devAuthBypass, setDevAuthBypass] = useState(false);
  const [aiConfigured, setAiConfigured] = useState(false);
  const [wsConnected, setWsConnected] = useState(() => apiClient.isWsConnected());
  const [isOffline, setIsOffline] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncIssues, setSyncIssues] = useState<SyncIssue[]>([]);
  const [syncIssuesOpen, setSyncIssuesOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [welcomeGuideOpen, setWelcomeGuideOpen] = useState(false);
  const [pushStatus, setPushStatus] = useState<PushRegistrationStatus | null>(null);

  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [doneTasks, setDoneTasks] = useState<TaskRecord[]>([]);
  const [totalDone, setTotalDone] = useState(0);
  const [doneLimit, setDoneLimit] = useState(50);
  const [projects, setProjects] = useState<TaskProject[]>([]);
  const [groups, setGroups] = useState<TaskGroup[]>([]);
  const [views, setViews] = useState<TaskView[]>([]);
  const [fields, setFields] = useState<TaskSelectField[]>([]);
  const [reminders, setReminders] = useState<PersistentReminder[]>([]);
  const [activeReminderCount, setActiveReminderCount] = useState(0);
  const [cloudSettings, setCloudSettings] = useState<UserCloudSettings>({
    defaultReminderIntervalMinutes: 5,
  });

  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selection, setSelection] = useState<TaskSelection>('today');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerDragRef = useRef<{
    updateOpenDrag: (dx: number) => void;
    finishOpenDrag: (dx: number, vx: number) => void;
    cancelOpenDrag: () => void;
    isDraggingOpen: () => boolean;
  } | null>(null);
  const lastBackgroundAtRef = useRef<number | null>(null);
  const [uiPrefs, setUiPrefs] = useState<MobileUIPreferences>(DEFAULT_UI_PREFS);
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null);

  const doneLimitRef = useRef(doneLimit);
  doneLimitRef.current = doneLimit;
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const doneTasksRef = useRef(doneTasks);
  doneTasksRef.current = doneTasks;
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const userRef = useRef(user);
  userRef.current = user;
  const serverUrlRef = useRef(serverUrl);
  serverUrlRef.current = serverUrl;
  const flushingRef = useRef(false);

  const applySnapshot = useCallback((snap: {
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
  }) => {
    setTasks(snap.tasks);
    setDoneTasks(snap.doneTasks);
    setTotalDone(snap.totalDone);
    setProjects(snap.projects);
    setGroups(snap.groups);
    setViews(snap.views);
    setFields(snap.fields);
    setReminders(snap.reminders);
    setActiveReminderCount(snap.activeReminderCount);
    setCloudSettings(snap.cloudSettings);
    void updateAppBadgeCount(snap.activeReminderCount);
  }, []);

  const executeMutation = useCallback(async (mutation: OfflineMutation): Promise<{ createdId?: string }> => {
    switch (mutation.type) {
      case 'createTask': {
        const created = await apiClient.createTask(mutation.input);
        return { createdId: created.id };
      }
      case 'updateTask':
        await apiClient.updateTask(mutation.taskId, mutation.input);
        return {};
      case 'completeTask':
        await apiClient.completeTask(mutation.taskId);
        return {};
      case 'reopenTask':
        await apiClient.reopenTask(mutation.taskId);
        return {};
      case 'setTaskStatus':
        await apiClient.setTaskStatus(mutation.taskId, mutation.status, mutation.scope ?? 'single');
        return {};
      case 'deleteTask':
        await apiClient.deleteTask(mutation.taskId);
        return {};
      case 'toggleChecklist':
        await apiClient.setChecklistItemDone(mutation.taskId, mutation.itemId, mutation.done);
        return {};
      case 'actOnReminder':
        await apiClient.actOnReminder(mutation.reminderId, mutation.input);
        return {};
      case 'ackAllReminders':
        await apiClient.ackAllReminders();
        return {};
    }
  }, []);

  const flushOfflineQueue = useCallback(async () => {
    if (flushingRef.current) return;
    flushingRef.current = true;
    try {
      let queue = await loadMutationQueue();
      if (queue.length === 0) {
        setPendingSyncCount(0);
        return;
      }
      let idx = 0;
      while (idx < queue.length) {
        const current = queue[idx];
        try {
          const result = await executeMutation(current);
          queue.splice(idx, 1);
          if (current.type === 'createTask' && result.createdId) {
            queue = remapTempTaskId(queue, current.tempId, result.createdId);
          }
          await saveMutationQueue(queue);
          setPendingSyncCount(queue.length);
          setIsOffline(false);
        } catch (err) {
          const apiErr = err as ApiError;
          if (apiErr.status === 401) {
            setAuthenticated(false);
            setUser(null);
            apiClient.disconnectWs();
            return;
          }
          if (isNetworkError(err)) {
            setIsOffline(true);
            return;
          }
          // Non-network 4xx/5xx error: move to SyncIssues so it doesn't block subsequent mutations
          queue.splice(idx, 1);
          await saveMutationQueue(queue);
          setPendingSyncCount(queue.length);
          const issues = await recordSyncIssue(
            current,
            apiErr.message || '服务器拒绝该更改',
            apiErr.status
          );
          setSyncIssues(issues);
        }
      }
    } finally {
      flushingRef.current = false;
    }
  }, [executeMutation]);

  const refreshAll = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      await flushOfflineQueue();
      const [taskRes, projectList, groupList, viewList, fieldList, reminderRes, settingsRes] =
        await Promise.all([
          apiClient.listTasks({ includeDone: true, doneLimit: doneLimitRef.current }),
          apiClient.listProjects(),
          apiClient.listGroups(),
          apiClient.listViews(),
          apiClient.listFields(),
          apiClient.listReminders(),
          apiClient.getCloudSettings(),
        ]);
      const snap = {
        tasks: taskRes.open,
        doneTasks: taskRes.done,
        totalDone: taskRes.totalDone,
        projects: projectList,
        groups: groupList,
        views: viewList,
        fields: fieldList,
        reminders: reminderRes.reminders,
        activeReminderCount: reminderRes.activeCount,
        cloudSettings: settingsRes,
      };
      applySnapshot(snap);
      setIsOffline(false);
      if (!apiClient.isWsConnected() && apiClient.getToken()) {
        apiClient.connectWs({ force: !silent, resetBackoff: true });
      }
      if (userRef.current) {
        void saveOfflineSnapshot({
          serverUrl: serverUrlRef.current,
          userId: userRef.current.id,
          cachedAt: Date.now(),
          ...snap,
        });
      }
    } catch (err) {
      const e = err as ApiError;
      if (e.status === 401) {
        setAuthenticated(false);
        setUser(null);
        apiClient.disconnectWs();
      } else if (isNetworkError(err)) {
        setIsOffline(true);
      } else {
        setError(e.message || '同步数据失败');
      }
    } finally {
      if (!silent) setRefreshing(false);
    }
  }, [applySnapshot, flushOfflineQueue]);

  const queueOfflineMutation = useCallback(async (mutation: OfflineMutation) => {
    const nextQueue = await enqueueMutation(mutation);
    setPendingSyncCount(nextQueue.length);
    setIsOffline(true);
  }, []);

  const retrySyncIssue = useCallback(async (issueId: string) => {
    const target = syncIssues.find(i => i.id === issueId);
    if (!target) return;
    const remaining = syncIssues.filter(i => i.id !== issueId);
    await saveSyncIssues(remaining);
    setSyncIssues(remaining);
    await queueOfflineMutation(target.mutation);
    await refreshAll(true);
  }, [syncIssues, queueOfflineMutation, refreshAll]);

  const dismissSyncIssue = useCallback(async (issueId: string) => {
    const remaining = syncIssues.filter(i => i.id !== issueId);
    await saveSyncIssues(remaining);
    setSyncIssues(remaining);
  }, [syncIssues]);

  const clearAllSyncIssues = useCallback(async () => {
    await saveSyncIssues([]);
    setSyncIssues([]);
  }, []);

  const dismissWelcomeGuide = useCallback(() => {
    setWelcomeGuideOpen(false);
    void setWelcomeGuideSeen(true);
  }, []);

  const parseTaskText = useCallback(
    async (text: string, defaultProjectId?: string | null): Promise<TaskParseResult> => {
      const trimmed = text.trim();
      const activeProjectHints = projectsRef.current
        .filter(p => !p.archivedAt)
        .map(p => ({ id: p.id, name: p.name }));
      const req: TaskParseRequest = {
        text: trimmed,
        now: Date.now(),
        timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
        defaultProjectId,
        projects: activeProjectHints,
      };
      if (!trimmed) return { title: '', source: 'local' };
      if (!isOffline) {
        try {
          return await apiClient.parseTask(req);
        } catch {
          // Fall back cleanly to local parser
        }
      }
      return parseTaskLocally(req);
    },
    [isOffline]
  );

  const refreshPushRegistration = useCallback(async () => {
    const status = await registerForPushNotificationsAsync();
    setPushStatus(status);
    return status;
  }, []);

  const setLegalAgreed = useCallback((agreed: boolean) => {
    setLegalAgreedState(agreed);
    void setLegalConsentAgreed(agreed);
  }, []);

  const saveRememberedEmail = useCallback((email: string) => {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return;
    setRememberedEmailState(normalized);
    void setRememberedEmail(normalized);
  }, []);

  const bootstrapSession = useCallback(
    async (url: string, token: string | null) => {
      serverUrlRef.current = url;
      apiClient.configure(url, token);
      const [cachedUser, queue, issues, guideSeen] = await Promise.all([
        getCachedUser(),
        loadMutationQueue(),
        loadSyncIssues(),
        getWelcomeGuideSeen(),
      ]);
      setPendingSyncCount(queue.length);
      setSyncIssues(issues);

      // Avoid blocking cold launch on a network call (or showing a startup timeout error) when not signed in.
      const isLocalServer = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url);
      if (!token && !isLocalServer) {
        setAuthenticated(false);
        setUser(null);
        setIsOffline(false);
        apiClient.disconnectWs();
        return;
      }

      // Hydrate cached data immediately if we have a stored token & user
      let hydratedFromCache = false;
      if (token && cachedUser) {
        const snap = await loadOfflineSnapshot(url, cachedUser.id);
        if (snap) {
          applySnapshot(snap);
          setUser(cachedUser);
          setAuthenticated(true);
          hydratedFromCache = true;
        }
      }

      try {
        const me = await apiClient.getMe();
        setOidcConfigured(me.oidcConfigured);
        setDevAuthBypass(me.devAuthBypass);
        setAiConfigured(Boolean(me.aiConfigured));
        setIsOffline(false);
        if (me.authenticated && me.user) {
          setAuthenticated(true);
          setUser(me.user);
          void setCachedUser(me.user);
          if (me.user.email) {
            saveRememberedEmail(me.user.email);
          }
          if (!guideSeen) setWelcomeGuideOpen(true);
          apiClient.connectWs({ resetBackoff: true });
          await refreshAll(true);
          void refreshPushRegistration();
        } else {
          setAuthenticated(false);
          setUser(null);
          void setCachedUser(null);
          apiClient.disconnectWs();
        }
      } catch (err) {
        if (hydratedFromCache && isNetworkError(err)) {
          setIsOffline(true);
          apiClient.connectWs({ resetBackoff: true });
        } else {
          setAuthenticated(false);
          setUser(null);
          setError(err instanceof Error ? err.message : '无法连接到 ChopChop 服务器');
        }
      }
    },
    [applySnapshot, refreshAll, refreshPushRegistration, saveRememberedEmail]
  );

  // Initial bootstrap
  useEffect(() => {
    let active = true;
    (async () => {
      const [url, token, prefs, savedLegalAgreed, savedEmail] = await Promise.all([
        getStoredServerUrl(),
        getStoredToken(),
        getMobileUIPrefs(),
        getLegalConsentAgreed(),
        getRememberedEmail(),
      ]);
      if (!active) return;
      setServerUrl(url);
      setUiPrefs(prefs);
      setLegalAgreedState(savedLegalAgreed);
      setRememberedEmailState(savedEmail);
      await bootstrapSession(url, token);
      if (active) setReady(true);
    })();
    return () => {
      active = false;
    };
  }, [bootstrapSession]);

  // WebSocket listeners
  useEffect(() => {
    setWsConnected(apiClient.isWsConnected());
    const offStatus = apiClient.onWsStatus(connected => {
      setWsConnected(connected);
      if (connected) {
        setIsOffline(false);
        void refreshAll(true);
      }
    });
    const offEvent = apiClient.onWsEvent(event => {
      if (event.type === 'tasks:changed') {
        void refreshAll(true);
      } else if (event.type === 'reminders:changed') {
        setReminders(event.reminders);
        setActiveReminderCount(event.activeCount);
        void updateAppBadgeCount(event.activeCount);
      } else if (event.type === 'reminders:alert') {
        setActiveReminderCount(event.activeCount);
        void updateAppBadgeCount(event.activeCount);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        void apiClient.listReminders().then(res => {
          setReminders(res.reminders);
          setActiveReminderCount(res.activeCount);
        });
      } else if (event.type === 'connected') {
        setActiveReminderCount(event.activeReminderCount);
        void updateAppBadgeCount(event.activeReminderCount);
      }
    });
    return () => {
      offStatus();
      offEvent();
    };
  }, [refreshAll]);

  // Reconnect & refresh when returning to foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'background' || state === 'inactive') {
        if (lastBackgroundAtRef.current === null) {
          lastBackgroundAtRef.current = Date.now();
        }
        return;
      }
      if (state === 'active' && authenticated) {
        const bgDuration =
          lastBackgroundAtRef.current !== null ? Date.now() - lastBackgroundAtRef.current : 0;
        lastBackgroundAtRef.current = null;
        // iOS often leaves TCP sockets half-open after background suspension; force a clean reconnect after >15s
        const shouldForce = !apiClient.isWsConnected() || bgDuration >= 15_000;
        apiClient.connectWs({ force: shouldForce, resetBackoff: true });
        void refreshAll(true);
      }
    });
    return () => sub.remove();
  }, [authenticated, refreshAll]);

  // Notification tap & quick action listener
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener(async response => {
      const data = response.notification.request.content.data as {
        reminderId?: string;
        taskId?: string;
        revision?: number;
      };
      const actionId = response.actionIdentifier;
      if (data?.reminderId && typeof data.revision === 'number') {
        try {
          if (actionId === NOTIFICATION_ACTION_ACK) {
            await apiClient.actOnReminder(data.reminderId, { action: 'ack', revision: data.revision });
            void refreshAll(true);
            return;
          }
          if (actionId === NOTIFICATION_ACTION_SNOOZE_10) {
            await apiClient.actOnReminder(data.reminderId, {
              action: 'snooze',
              revision: data.revision,
              minutes: 10,
            });
            void refreshAll(true);
            return;
          }
          if (actionId === NOTIFICATION_ACTION_DONE) {
            await apiClient.actOnReminder(data.reminderId, { action: 'done', revision: data.revision });
            void refreshAll(true);
            return;
          }
        } catch {
          // fallback to opening reminder modal
        }
      }
      if (data?.taskId) {
        const found = tasksRef.current.find(t => t.id === data.taskId);
        if (found) {
          setEditingTask(found);
          return;
        }
      }
      setReminderModalOpen(true);
    });
    return () => sub.remove();
  }, [refreshAll]);

  const completeMobileAuth = useCallback(
    async (res: { token: string; user: AuthUser }) => {
      const activeServerUrl = serverUrlRef.current || apiClient.getServerUrl();
      await setStoredToken(res.token);
      await setCachedUser(res.user);
      if (res.user.email) {
        saveRememberedEmail(res.user.email);
      }
      apiClient.configure(activeServerUrl, res.token);
      setUser(res.user);
      setAuthenticated(true);
      const guideSeen = await getWelcomeGuideSeen();
      if (!guideSeen) setWelcomeGuideOpen(true);
      apiClient.connectWs({ force: true, resetBackoff: true });
      await refreshAll(true);
      void refreshPushRegistration();
    },
    [refreshAll, refreshPushRegistration, saveRememberedEmail]
  );

  const exchangeAndLogin = useCallback(
    async (code: string) => {
      const trimmed = code.trim();
      if (!trimmed) throw new Error('请输入登录码');
      const deviceName = `ChopChop ${Platform.OS === 'ios' ? 'iOS' : 'Android'}`;
      const res = await apiClient.exchangeCode(trimmed, deviceName);
      await completeMobileAuth(res);
    },
    [completeMobileAuth]
  );

  const loginWithPassword = useCallback(
    async (email: string, password: string) => {
      setError(null);
      const deviceName = `ChopChop ${Platform.OS === 'ios' ? 'iOS' : 'Android'}`;
      const res = await apiClient.loginWithPassword(email, password, deviceName);
      saveRememberedEmail(email);
      if ('mfaRequired' in res && res.mfaRequired) {
        return { mfaRequired: true, mfaToken: res.mfaToken };
      }
      await completeMobileAuth(res as { token: string; user: AuthUser });
      return { mfaRequired: false };
    },
    [completeMobileAuth, saveRememberedEmail]
  );

  const sendLoginOtp = useCallback(
    async (email: string) => {
      setError(null);
      const res = await apiClient.sendLoginOtp(email);
      saveRememberedEmail(email);
      return res;
    },
    [saveRememberedEmail]
  );

  const verifyLoginOtp = useCallback(
    async (otpToken: string, code: string) => {
      setError(null);
      const deviceName = `ChopChop ${Platform.OS === 'ios' ? 'iOS' : 'Android'}`;
      const res = await apiClient.verifyLoginOtp(otpToken, code, deviceName);
      await completeMobileAuth(res);
    },
    [completeMobileAuth]
  );

  const verifyMfa = useCallback(
    async (mfaToken: string, code: string) => {
      setError(null);
      const deviceName = `ChopChop ${Platform.OS === 'ios' ? 'iOS' : 'Android'}`;
      const res = await apiClient.verifyMfa(mfaToken, code, deviceName);
      await completeMobileAuth(res);
    },
    [completeMobileAuth]
  );

  const registerWithEmail = useCallback(
    async (input: { email: string; name?: string; password: string }) => {
      setError(null);
      const res = await apiClient.registerWithEmail(input);
      saveRememberedEmail(input.email);
      return res;
    },
    [saveRememberedEmail]
  );

  const verifyRegisterOtp = useCallback(
    async (registerToken: string, code: string) => {
      setError(null);
      const deviceName = `ChopChop ${Platform.OS === 'ios' ? 'iOS' : 'Android'}`;
      const res = await apiClient.verifyRegisterOtp(registerToken, code, deviceName);
      await completeMobileAuth(res);
    },
    [completeMobileAuth]
  );

  const forgotPassword = useCallback(async (email: string) => {
    setError(null);
    return apiClient.forgotPassword(email);
  }, []);

  // Handle incoming deep link chopchop://auth/callback?code=...
  useEffect(() => {
    const handleUrl = (url: string) => {
      const parsed = Linking.parse(url);
      const code = parsed.queryParams?.code;
      if (typeof code === 'string' && code.trim()) {
        void exchangeAndLogin(code).catch(err => {
          setError(err instanceof Error ? err.message : '登录码验证失败');
        });
      }
    };
    const sub = Linking.addEventListener('url', event => handleUrl(event.url));
    void Linking.getInitialURL().then(initial => {
      if (initial) handleUrl(initial);
    });
    return () => sub.remove();
  }, [exchangeAndLogin]);

  const updateServerUrl = useCallback(
    async (url: string) => {
      const normalized = await setStoredServerUrl(url);
      serverUrlRef.current = normalized;
      setServerUrl(normalized);
      const token = await getStoredToken();
      await bootstrapSession(normalized, token);
    },
    [bootstrapSession]
  );

  const loginWithOidc = useCallback(async () => {
    setError(null);
    const loginUrl = apiClient.getMobileLoginUrl();
    const redirectUri = 'chopchop://auth/callback';
    const result = await WebBrowser.openAuthSessionAsync(loginUrl, redirectUri);
    if (result.type === 'success' && result.url) {
      const parsed = Linking.parse(result.url);
      const code = parsed.queryParams?.code;
      if (typeof code === 'string' && code.trim()) {
        await exchangeAndLogin(code);
      } else {
        throw new Error('回调地址中未包含登录码，请尝试复制一次性登录码登录。');
      }
    }
  }, [exchangeAndLogin]);

  const logout = useCallback(async () => {
    if (userRef.current?.email) {
      saveRememberedEmail(userRef.current.email);
    }
    await unregisterPushDeviceAsync();
    await apiClient.logout();
    await Promise.all([setStoredToken(null), setCachedUser(null), clearOfflineCache()]);
    setDrawerOpen(false);
    setAuthenticated(false);
    setUser(null);
    setTasks([]);
    setDoneTasks([]);
    setReminders([]);
    setActiveReminderCount(0);
    setPendingSyncCount(0);
    setSyncIssues([]);
    setIsOffline(false);
    setPushStatus(null);
    void updateAppBadgeCount(0);
  }, [saveRememberedEmail]);

  const deleteAccount = useCallback(async () => {
    await unregisterPushDeviceAsync();
    await apiClient.deleteAccount();
    apiClient.disconnectWs();
    apiClient.configure(serverUrlRef.current || apiClient.getServerUrl(), null);
    await Promise.all([setStoredToken(null), setCachedUser(null), setRememberedEmail(null), clearOfflineCache()]);
    setRememberedEmailState('');
    setDrawerOpen(false);
    setAuthenticated(false);
    setUser(null);
    setTasks([]);
    setDoneTasks([]);
    setProjects([]);
    setGroups([]);
    setViews([]);
    setFields([]);
    setReminders([]);
    setActiveReminderCount(0);
    setPendingSyncCount(0);
    setSyncIssues([]);
    setIsOffline(false);
    setPushStatus(null);
    void updateAppBadgeCount(0);
  }, [serverUrl]);

  const updateUiPrefs = useCallback((patch: Partial<MobileUIPreferences>) => {
    setUiPrefs(prev => {
      const next = { ...prev, ...patch };
      void setMobileUIPrefs(next);
      return next;
    });
  }, []);

  const loadMoreDone = useCallback(async () => {
    const nextLimit = doneLimitRef.current + 50;
    setDoneLimit(nextLimit);
    doneLimitRef.current = nextLimit;
    const res = await apiClient.listTasks({ includeDone: true, doneLimit: nextLimit });
    setDoneTasks(res.done);
    setTotalDone(res.totalDone);
  }, []);

  // ---- Task CRUD with optimistic updates & offline write queue ----

  const createTask = useCallback(async (input: TaskCreateInput) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      const created = await apiClient.createTask(input);
      setTasks(prev => [created, ...prev]);
      return created;
    } catch (err) {
      if (isNetworkError(err)) {
        const now = Date.now();
        const tempId = `local_${now}_${Math.random().toString(36).slice(2, 7)}`;
        const optimistic: TaskRecord = {
          id: tempId,
          title: input.title,
          note: input.note ?? '',
          status: 'open',
          priority: input.priority ?? 'medium',
          projectId: input.projectId ?? null,
          startAt: input.startAt ?? null,
          dueAt: input.dueAt ?? null,
          remindAt: input.remindAt ?? null,
          remindFiredAt: null,
          reminders: (input.reminderTimes ?? []).map(at => ({ at, firedAt: null })),
          recurrence: input.recurrence ?? 'none',
          recurrenceAnchorAt: input.dueAt ?? null,
          repeatRule: input.repeatRule ?? null,
          checklist: (input.checklist ?? []).map((item, idx) => ({
            id: item.id ?? `${tempId}_item_${idx}`,
            title: item.title,
            done: Boolean(item.done),
          })),
          customFields: Object.fromEntries(
            Object.entries(input.customFields ?? {}).filter(
              (entry): entry is [string, string] => typeof entry[1] === 'string'
            )
          ),
          createdAt: now,
          updatedAt: now,
          completedAt: null,
        };
        setTasks(prev => [optimistic, ...prev]);
        await queueOfflineMutation({
          id: createMutationId(),
          createdAt: now,
          type: 'createTask',
          tempId,
          input,
        });
        return optimistic;
      }
      throw err;
    }
  }, [queueOfflineMutation]);

  const updateTask = useCallback(async (id: string, input: TaskUpdateInput) => {
    try {
      const updated = await apiClient.updateTask(id, input);
      setTasks(prev => prev.map(t => (t.id === id ? updated : t)));
      setDoneTasks(prev => prev.map(t => (t.id === id ? updated : t)));
      return updated;
    } catch (err) {
      if (isNetworkError(err)) {
        const now = Date.now();
        const existing = tasksRef.current.find(t => t.id === id) ?? doneTasksRef.current.find(t => t.id === id);
        if (existing) {
          const nextCustomFields: Record<string, string> = { ...(existing.customFields ?? {}) };
          if (input.customFields) {
            for (const [k, v] of Object.entries(input.customFields)) {
              if (v === null) delete nextCustomFields[k];
              else nextCustomFields[k] = v;
            }
          }
          const optimistic: TaskRecord = {
            ...existing,
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.note !== undefined ? { note: input.note ?? '' } : {}),
            ...(input.priority !== undefined ? { priority: input.priority } : {}),
            ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
            ...(input.startAt !== undefined ? { startAt: input.startAt } : {}),
            ...(input.dueAt !== undefined ? { dueAt: input.dueAt } : {}),
            ...(input.remindAt !== undefined ? { remindAt: input.remindAt } : {}),
            ...(input.recurrence !== undefined ? { recurrence: input.recurrence } : {}),
            ...(input.repeatRule !== undefined ? { repeatRule: input.repeatRule } : {}),
            customFields: nextCustomFields,
            updatedAt: now,
          };
          setTasks(prev => prev.map(t => (t.id === id ? optimistic : t)));
          setDoneTasks(prev => prev.map(t => (t.id === id ? optimistic : t)));
          await queueOfflineMutation({
            id: createMutationId(),
            createdAt: now,
            type: 'updateTask',
            taskId: id,
            input,
          });
          return optimistic;
        }
      }
      throw err;
    }
  }, [queueOfflineMutation]);

  const completeTask = useCallback(async (id: string) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const prevOpen = tasksRef.current;
    const target = prevOpen.find(t => t.id === id);
    if (target) {
      setTasks(curr => curr.filter(t => t.id !== id));
      setDoneTasks(curr => [{ ...target, status: 'done', completedAt: Date.now() }, ...curr]);
      setTotalDone(c => c + 1);
    }
    try {
      const res = await apiClient.completeTask(id);
      setDoneTasks(curr => [res.completed, ...curr.filter(t => t.id !== id)]);
      if (res.next) {
        setTasks(curr => [res.next!, ...curr.filter(t => t.id !== res.next!.id)]);
      }
    } catch (err) {
      if (isNetworkError(err)) {
        await queueOfflineMutation({
          id: createMutationId(),
          createdAt: Date.now(),
          type: 'completeTask',
          taskId: id,
        });
        return;
      }
      setTasks(prevOpen);
      setError(err instanceof Error ? err.message : '完成任务失败');
      void refreshAll(true);
    }
  }, [queueOfflineMutation, refreshAll]);

  const reopenTask = useCallback(async (id: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const prevDone = doneTasksRef.current;
    const target = prevDone.find(t => t.id === id);
    if (target) {
      setDoneTasks(curr => curr.filter(t => t.id !== id));
      setTasks(curr => [{ ...target, status: 'open', completedAt: null }, ...curr]);
      setTotalDone(c => Math.max(0, c - 1));
    }
    try {
      const reopened = await apiClient.reopenTask(id);
      setDoneTasks(curr => curr.filter(t => t.id !== id));
      setTasks(curr => [reopened, ...curr.filter(t => t.id !== id)]);
    } catch (err) {
      if (isNetworkError(err)) {
        await queueOfflineMutation({
          id: createMutationId(),
          createdAt: Date.now(),
          type: 'reopenTask',
          taskId: id,
        });
        return;
      }
      setDoneTasks(prevDone);
      setError(err instanceof Error ? err.message : '重开任务失败');
      void refreshAll(true);
    }
  }, [queueOfflineMutation, refreshAll]);

  const setTaskStatus = useCallback(
    async (
      id: string,
      status: import('@chopchop/shared').TaskStatus,
      scope: import('@chopchop/shared').TaskStatusScope = 'single'
    ) => {
      const isClosed = status === 'done' || status === 'abandoned' || status === 'cancelled';
      if (status === 'done') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } else {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }

      const prevOpen = tasksRef.current;
      const prevDone = doneTasksRef.current;
      const openTarget = prevOpen.find(t => t.id === id);
      const doneTarget = prevDone.find(t => t.id === id);
      const target = openTarget ?? doneTarget;
      const now = Date.now();

      if (target) {
        if (isClosed) {
          if (scope === 'series' && target.recurrenceSeriesId) {
            const sid = target.recurrenceSeriesId;
            const affected = prevOpen.filter(t => t.recurrenceSeriesId === sid || t.id === id);
            const affectedIds = new Set(affected.map(t => t.id));
            setTasks(curr => curr.filter(t => !affectedIds.has(t.id)));
            setDoneTasks(curr => [
              ...affected.map(t => ({ ...t, status, completedAt: t.completedAt ?? now, updatedAt: now })),
              ...curr.filter(t => !affectedIds.has(t.id)),
            ]);
            setTotalDone(c => c + affected.filter(t => t.id !== doneTarget?.id).length);
          } else {
            const closedTask: TaskRecord = {
              ...target,
              status,
              completedAt: openTarget ? now : (target.completedAt ?? now),
              updatedAt: now,
            };
            setTasks(curr => curr.filter(t => t.id !== id));
            setDoneTasks(curr => [closedTask, ...curr.filter(t => t.id !== id)]);
            if (openTarget) setTotalDone(c => c + 1);
          }
        } else {
          const activeTask: TaskRecord = { ...target, status, completedAt: null, updatedAt: now };
          if (doneTarget) {
            setDoneTasks(curr => curr.filter(t => t.id !== id));
            setTasks(curr => [activeTask, ...curr.filter(t => t.id !== id)]);
            setTotalDone(c => Math.max(0, c - 1));
          } else {
            setTasks(curr => curr.map(t => (t.id === id ? activeTask : t)));
          }
        }
      }

      try {
        const res = await apiClient.setTaskStatus(id, status, scope);
        if (isClosed) {
          setTasks(curr => curr.filter(t => t.id !== id));
          setDoneTasks(curr => [res.task, ...curr.filter(t => t.id !== id)]);
          if (res.next) {
            setTasks(curr => [res.next!, ...curr.filter(t => t.id !== res.next!.id)]);
          }
          if (scope === 'series') {
            void refreshAll(true);
          }
        } else {
          setDoneTasks(curr => curr.filter(t => t.id !== id));
          setTasks(curr =>
            curr.some(t => t.id === id)
              ? curr.map(t => (t.id === id ? res.task : t))
              : [res.task, ...curr]
          );
        }
      } catch (err) {
        if (isNetworkError(err)) {
          await queueOfflineMutation({
            id: createMutationId(),
            createdAt: Date.now(),
            type: 'setTaskStatus',
            taskId: id,
            status,
            scope,
          });
          return;
        }
        setTasks(prevOpen);
        setDoneTasks(prevDone);
        setError(err instanceof Error ? err.message : '更新任务状态失败');
        void refreshAll(true);
      }
    },
    [queueOfflineMutation, refreshAll]
  );

  const deleteTask = useCallback(async (id: string, mode?: 'default' | 'single' | 'series') => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setTasks(curr => curr.filter(t => t.id !== id));
    setDoneTasks(curr => curr.filter(t => t.id !== id));
    try {
      await apiClient.deleteTask(id, mode);
      if (mode === 'single' || mode === 'series') {
        void refreshAll(true);
      }
    } catch (err) {
      if (isNetworkError(err)) {
        await queueOfflineMutation({
          id: createMutationId(),
          createdAt: Date.now(),
          type: 'deleteTask',
          taskId: id,
        });
        return;
      }
      setError(err instanceof Error ? err.message : '删除任务失败');
      void refreshAll(true);
    }
  }, [queueOfflineMutation, refreshAll]);

  const toggleChecklistItem = useCallback(async (taskId: string, itemId: string, done: boolean) => {
    void Haptics.selectionAsync();
    setTasks(curr =>
      curr.map(t =>
        t.id === taskId
          ? {
              ...t,
              checklist: t.checklist?.map(item => (item.id === itemId ? { ...item, done } : item)),
            }
          : t
      )
    );
    try {
      const updated = await apiClient.setChecklistItemDone(taskId, itemId, done);
      setTasks(curr => curr.map(t => (t.id === taskId ? updated : t)));
    } catch (err) {
      if (isNetworkError(err)) {
        await queueOfflineMutation({
          id: createMutationId(),
          createdAt: Date.now(),
          type: 'toggleChecklist',
          taskId,
          itemId,
          done,
        });
        return;
      }
      setError(err instanceof Error ? err.message : '更新子项失败');
      void refreshAll(true);
    }
  }, [queueOfflineMutation, refreshAll]);

  const completeOverdueSeries = useCallback(
    async (seriesId: string, ids: string[]) => {
      await apiClient.completeOverdue(seriesId, ids);
      await refreshAll(true);
    },
    [refreshAll]
  );

  const deleteOverdueSeries = useCallback(
    async (seriesId: string, ids: string[]) => {
      await apiClient.deleteOverdue(seriesId, ids);
      await refreshAll(true);
    },
    [refreshAll]
  );

  // ---- Reminders ----

  const actOnReminder = useCallback(
    async (id: string, input: PersistentReminderActionInput) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      try {
        await apiClient.actOnReminder(id, input);
        await refreshAll(true);
      } catch (err) {
        if (isNetworkError(err)) {
          if (input.action === 'ack' || input.action === 'done') {
            setReminders(curr => curr.filter(r => r.id !== id));
            setActiveReminderCount(c => Math.max(0, c - 1));
          }
          await queueOfflineMutation({
            id: createMutationId(),
            createdAt: Date.now(),
            type: 'actOnReminder',
            reminderId: id,
            input,
          });
          return;
        }
        throw err;
      }
    },
    [queueOfflineMutation, refreshAll]
  );

  const ackAllReminders = useCallback(async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      await apiClient.ackAllReminders();
      await refreshAll(true);
    } catch (err) {
      if (isNetworkError(err)) {
        setReminders([]);
        setActiveReminderCount(0);
        await queueOfflineMutation({
          id: createMutationId(),
          createdAt: Date.now(),
          type: 'ackAllReminders',
        });
        return;
      }
      throw err;
    }
  }, [queueOfflineMutation, refreshAll]);

  const loadReminderHistory = useCallback(async (limit = 60) => {
    const res = await apiClient.listReminderHistory(limit);
    return res.reminders;
  }, []);

  // ---- Projects / Groups / Views / Fields / Settings ----

  const createProject = useCallback(async (name: string, groupId?: string | null) => {
    const p = await apiClient.createProject(name, groupId);
    setProjects(curr => [...curr, p]);
    return p;
  }, []);

  const updateProject = useCallback(
    async (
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
    ) => {
      const updated = await apiClient.updateProject(id, patch);
      setProjects(curr => curr.map(p => (p.id === id ? updated : p)));
    },
    []
  );

  const deleteProject = useCallback(async (id: string) => {
    await apiClient.deleteProject(id);
    setProjects(curr => curr.filter(p => p.id !== id));
    void refreshAll(true);
  }, [refreshAll]);

  const applyProjectTaskKind = useCallback(
    async (id: string, kind: import('@chopchop/shared').TaskKind) => {
      const res = await apiClient.applyProjectTaskKind(id, kind);
      await refreshAll(true);
      return res;
    },
    [refreshAll]
  );

  const createGroup = useCallback(async (name: string) => {
    const g = await apiClient.createGroup(name);
    setGroups(curr => [...curr, g]);
    return g;
  }, []);

  const updateGroup = useCallback(
    async (
      id: string,
      patch: {
        name?: string;
        icon?: string | null;
        color?: string | null;
        defaultTaskKind?: import('@chopchop/shared').TaskKind | null;
      }
    ) => {
      const g = await apiClient.updateGroup(id, patch);
      setGroups(curr => curr.map(item => (item.id === id ? g : item)));
    },
    []
  );

  const applyGroupTaskKind = useCallback(
    async (id: string, kind: import('@chopchop/shared').TaskKind) => {
      const res = await apiClient.applyGroupTaskKind(id, kind);
      await refreshAll(true);
      return res;
    },
    [refreshAll]
  );

  const renameGroup = useCallback(
    async (id: string, name: string) => {
      await updateGroup(id, { name });
    },
    [updateGroup]
  );

  const deleteGroup = useCallback(async (id: string) => {
    await apiClient.deleteGroup(id);
    setGroups(curr => curr.filter(item => item.id !== id));
    void refreshAll(true);
  }, [refreshAll]);

  const createView = useCallback(async (input: TaskViewInput) => {
    const v = await apiClient.createView(input);
    setViews(curr => [...curr, v]);
    return v;
  }, []);

  const updateView = useCallback(async (id: string, input: Partial<TaskViewInput>) => {
    const v = await apiClient.updateView(id, input);
    setViews(curr => curr.map(item => (item.id === id ? v : item)));
  }, []);

  const deleteView = useCallback(async (id: string) => {
    await apiClient.deleteView(id);
    setViews(curr => curr.filter(item => item.id !== id));
  }, []);

  const createField = useCallback(async (input: TaskSelectFieldInput) => {
    const f = await apiClient.createField(input);
    setFields(curr => [...curr, f]);
    return f;
  }, []);

  const updateField = useCallback(async (id: string, input: TaskSelectFieldUpdateInput) => {
    const f = await apiClient.updateField(id, input);
    setFields(curr => curr.map(item => (item.id === id ? f : item)));
  }, []);

  const deleteField = useCallback(async (id: string) => {
    await apiClient.deleteField(id);
    setFields(curr => curr.filter(item => item.id !== id));
    void refreshAll(true);
  }, [refreshAll]);

  const updateCloudSettings = useCallback(async (patch: Partial<UserCloudSettings>) => {
    const updated = await apiClient.updateCloudSettings(patch);
    setCloudSettings(updated);
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      authenticated,
      user,
      serverUrl,
      legalAgreed,
      rememberedEmail,
      oidcConfigured,
      devAuthBypass,
      aiConfigured,
      wsConnected,
      isOffline,
      pendingSyncCount,
      syncIssues,
      syncIssuesOpen,
      setSyncIssuesOpen,
      trashOpen,
      setTrashOpen,
      welcomeGuideOpen,
      setWelcomeGuideOpen,
      dismissWelcomeGuide,
      pushStatus,
      tasks,
      doneTasks,
      totalDone,
      projects,
      groups,
      views,
      fields,
      reminders,
      activeReminderCount,
      cloudSettings,
      refreshing,
      error,
      selection,
      setSelection,
      drawerOpen,
      setDrawerOpen,
      drawerDragRef,
      uiPrefs,
      updateUiPrefs,
      reminderModalOpen,
      setReminderModalOpen,
      editingTask,
      setEditingTask,
      clearError: () => setError(null),
      updateServerUrl,
      setLegalAgreed,
      saveRememberedEmail,
      loginWithPassword,
      sendLoginOtp,
      verifyLoginOtp,
      verifyMfa,
      registerWithEmail,
      verifyRegisterOtp,
      forgotPassword,
      loginWithOidc,
      loginWithCode: exchangeAndLogin,
      logout,
      deleteAccount,
      refreshPushRegistration,
      refreshAll,
      flushOfflineQueue,
      retrySyncIssue,
      dismissSyncIssue,
      clearAllSyncIssues,
      parseTaskText,
      loadMoreDone,
      createTask,
      updateTask,
      completeTask,
      reopenTask,
      setTaskStatus,
      deleteTask,
      toggleChecklistItem,
      completeOverdueSeries,
      deleteOverdueSeries,
      actOnReminder,
      ackAllReminders,
      loadReminderHistory,
      createProject,
      updateProject,
      deleteProject,
      applyProjectTaskKind,
      createGroup,
      updateGroup,
      applyGroupTaskKind,
      renameGroup,
      deleteGroup,
      createView,
      updateView,
      deleteView,
      createField,
      updateField,
      deleteField,
      updateCloudSettings,
    }),
    [
      ready,
      authenticated,
      user,
      serverUrl,
      legalAgreed,
      rememberedEmail,
      oidcConfigured,
      devAuthBypass,
      aiConfigured,
      wsConnected,
      isOffline,
      pendingSyncCount,
      syncIssues,
      syncIssuesOpen,
      trashOpen,
      welcomeGuideOpen,
      dismissWelcomeGuide,
      pushStatus,
      tasks,
      doneTasks,
      totalDone,
      projects,
      groups,
      views,
      fields,
      reminders,
      activeReminderCount,
      cloudSettings,
      refreshing,
      error,
      selection,
      drawerOpen,
      uiPrefs,
      updateUiPrefs,
      reminderModalOpen,
      editingTask,
      updateServerUrl,
      setLegalAgreed,
      saveRememberedEmail,
      loginWithPassword,
      sendLoginOtp,
      verifyLoginOtp,
      verifyMfa,
      registerWithEmail,
      verifyRegisterOtp,
      forgotPassword,
      loginWithOidc,
      exchangeAndLogin,
      logout,
      deleteAccount,
      refreshPushRegistration,
      refreshAll,
      flushOfflineQueue,
      retrySyncIssue,
      dismissSyncIssue,
      clearAllSyncIssues,
      parseTaskText,
      loadMoreDone,
      createTask,
      updateTask,
      completeTask,
      reopenTask,
      setTaskStatus,
      deleteTask,
      toggleChecklistItem,
      completeOverdueSeries,
      deleteOverdueSeries,
      actOnReminder,
      ackAllReminders,
      loadReminderHistory,
      createProject,
      updateProject,
      deleteProject,
      applyProjectTaskKind,
      createGroup,
      updateGroup,
      applyGroupTaskKind,
      renameGroup,
      deleteGroup,
      createView,
      updateView,
      deleteView,
      createField,
      updateField,
      deleteField,
      updateCloudSettings,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
