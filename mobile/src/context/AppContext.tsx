import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import * as Notifications from 'expo-notifications';
import * as Haptics from 'expo-haptics';
import type {
  AuthUser,
  PersistentReminder,
  PersistentReminderActionInput,
  TaskCreateInput,
  TaskGroup,
  TaskProject,
  TaskRecord,
  TaskSelectField,
  TaskSelectFieldInput,
  TaskSelectFieldUpdateInput,
  TaskUpdateInput,
  TaskView,
  TaskViewInput,
  UserCloudSettings,
} from '@chopchop/shared';
import { apiClient } from '../services/api';
import {
  DEFAULT_UI_PREFS,
  getMobileUIPrefs,
  getStoredServerUrl,
  getStoredToken,
  setMobileUIPrefs,
  setStoredServerUrl,
  setStoredToken,
  type MobileUIPreferences,
} from '../services/storage';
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
  oidcConfigured: boolean;
  devAuthBypass: boolean;
  wsConnected: boolean;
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
  uiPrefs: MobileUIPreferences;
  updateUiPrefs: (patch: Partial<MobileUIPreferences>) => void;
  reminderModalOpen: boolean;
  setReminderModalOpen: (open: boolean) => void;
  editingTask: TaskRecord | null;
  setEditingTask: (task: TaskRecord | null) => void;
  clearError: () => void;

  // Auth actions
  updateServerUrl: (url: string) => Promise<void>;
  loginWithOidc: () => Promise<void>;
  loginWithCode: (code: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshPushRegistration: () => Promise<PushRegistrationStatus>;

  // Data actions
  refreshAll: (silent?: boolean) => Promise<void>;
  loadMoreDone: () => Promise<void>;
  createTask: (input: TaskCreateInput) => Promise<TaskRecord>;
  updateTask: (id: string, input: TaskUpdateInput) => Promise<TaskRecord>;
  completeTask: (id: string) => Promise<void>;
  reopenTask: (id: string) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  toggleChecklistItem: (taskId: string, itemId: string, done: boolean) => Promise<void>;
  completeOverdueSeries: (seriesId: string, ids: string[]) => Promise<void>;
  deleteOverdueSeries: (seriesId: string, ids: string[]) => Promise<void>;

  // Reminders
  actOnReminder: (id: string, input: PersistentReminderActionInput) => Promise<void>;
  ackAllReminders: () => Promise<void>;

  // Projects / Groups / Views / Fields / Settings
  createProject: (name: string, groupId?: string | null) => Promise<TaskProject>;
  updateProject: (
    id: string,
    patch: {
      name?: string;
      groupId?: string | null;
      isFavorite?: boolean;
      excludeFromUnplanned?: boolean;
      archived?: boolean;
    }
  ) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  createGroup: (name: string) => Promise<TaskGroup>;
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
  const [serverUrl, setServerUrl] = useState('https://chop.cone387.top');
  const [oidcConfigured, setOidcConfigured] = useState(true);
  const [devAuthBypass, setDevAuthBypass] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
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
  const [uiPrefs, setUiPrefs] = useState<MobileUIPreferences>(DEFAULT_UI_PREFS);
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null);

  const doneLimitRef = useRef(doneLimit);
  doneLimitRef.current = doneLimit;
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;

  const refreshAll = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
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
      setTasks(taskRes.open);
      setDoneTasks(taskRes.done);
      setTotalDone(taskRes.totalDone);
      setProjects(projectList);
      setGroups(groupList);
      setViews(viewList);
      setFields(fieldList);
      setReminders(reminderRes.reminders);
      setActiveReminderCount(reminderRes.activeCount);
      setCloudSettings(settingsRes);
      void updateAppBadgeCount(reminderRes.activeCount);
    } catch (err) {
      const e = err as Error & { status?: number };
      if (e.status === 401) {
        setAuthenticated(false);
        setUser(null);
        apiClient.disconnectWs();
      } else {
        setError(e.message || '同步数据失败');
      }
    } finally {
      if (!silent) setRefreshing(false);
    }
  }, []);

  const refreshPushRegistration = useCallback(async () => {
    const status = await registerForPushNotificationsAsync();
    setPushStatus(status);
    return status;
  }, []);

  const bootstrapSession = useCallback(
    async (url: string, token: string | null) => {
      apiClient.configure(url, token);
      try {
        const me = await apiClient.getMe();
        setOidcConfigured(me.oidcConfigured);
        setDevAuthBypass(me.devAuthBypass);
        if (me.authenticated && me.user) {
          setAuthenticated(true);
          setUser(me.user);
          apiClient.connectWs();
          await refreshAll(true);
          void refreshPushRegistration();
        } else {
          setAuthenticated(false);
          setUser(null);
          apiClient.disconnectWs();
        }
      } catch (err) {
        setAuthenticated(false);
        setUser(null);
        setError(err instanceof Error ? err.message : '无法连接到 ChopChop 服务器');
      }
    },
    [refreshAll, refreshPushRegistration]
  );

  // Initial bootstrap
  useEffect(() => {
    let active = true;
    (async () => {
      const [url, token, prefs] = await Promise.all([
        getStoredServerUrl(),
        getStoredToken(),
        getMobileUIPrefs(),
      ]);
      if (!active) return;
      setServerUrl(url);
      setUiPrefs(prefs);
      await bootstrapSession(url, token);
      if (active) setReady(true);
    })();
    return () => {
      active = false;
    };
  }, [bootstrapSession]);

  // WebSocket listeners
  useEffect(() => {
    const offStatus = apiClient.onWsStatus(setWsConnected);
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
      if (state === 'active' && authenticated) {
        apiClient.connectWs();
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

  const exchangeAndLogin = useCallback(
    async (code: string) => {
      const trimmed = code.trim();
      if (!trimmed) throw new Error('请输入登录码');
      const deviceName = `ChopChop ${Platform.OS === 'ios' ? 'iOS' : 'Android'}`;
      const res = await apiClient.exchangeCode(trimmed, deviceName);
      await setStoredToken(res.token);
      apiClient.configure(serverUrl, res.token);
      setUser(res.user);
      setAuthenticated(true);
      apiClient.connectWs();
      await refreshAll(true);
      void refreshPushRegistration();
    },
    [serverUrl, refreshAll, refreshPushRegistration]
  );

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
    await unregisterPushDeviceAsync();
    await apiClient.logout();
    await setStoredToken(null);
    setAuthenticated(false);
    setUser(null);
    setTasks([]);
    setDoneTasks([]);
    setReminders([]);
    setActiveReminderCount(0);
    setPushStatus(null);
    void updateAppBadgeCount(0);
  }, []);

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

  // ---- Task CRUD with optimistic updates ----

  const createTask = useCallback(async (input: TaskCreateInput) => {
    const created = await apiClient.createTask(input);
    setTasks(prev => [created, ...prev]);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    return created;
  }, []);

  const updateTask = useCallback(async (id: string, input: TaskUpdateInput) => {
    const updated = await apiClient.updateTask(id, input);
    setTasks(prev => prev.map(t => (t.id === id ? updated : t)));
    setDoneTasks(prev => prev.map(t => (t.id === id ? updated : t)));
    return updated;
  }, []);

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
      setTasks(prevOpen);
      setError(err instanceof Error ? err.message : '完成任务失败');
      void refreshAll(true);
    }
  }, [refreshAll]);

  const reopenTask = useCallback(async (id: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      const reopened = await apiClient.reopenTask(id);
      setDoneTasks(curr => curr.filter(t => t.id !== id));
      setTasks(curr => [reopened, ...curr.filter(t => t.id !== id)]);
      setTotalDone(c => Math.max(0, c - 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : '重开任务失败');
    }
  }, []);

  const deleteTask = useCallback(async (id: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setTasks(curr => curr.filter(t => t.id !== id));
    setDoneTasks(curr => curr.filter(t => t.id !== id));
    try {
      await apiClient.deleteTask(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除任务失败');
      void refreshAll(true);
    }
  }, [refreshAll]);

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
      setError(err instanceof Error ? err.message : '更新子项失败');
      void refreshAll(true);
    }
  }, [refreshAll]);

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
      await apiClient.actOnReminder(id, input);
      await refreshAll(true);
    },
    [refreshAll]
  );

  const ackAllReminders = useCallback(async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await apiClient.ackAllReminders();
    await refreshAll(true);
  }, [refreshAll]);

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
        archived?: boolean;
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

  const createGroup = useCallback(async (name: string) => {
    const g = await apiClient.createGroup(name);
    setGroups(curr => [...curr, g]);
    return g;
  }, []);

  const renameGroup = useCallback(async (id: string, name: string) => {
    const g = await apiClient.renameGroup(id, name);
    setGroups(curr => curr.map(item => (item.id === id ? g : item)));
  }, []);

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
      oidcConfigured,
      devAuthBypass,
      wsConnected,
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
      uiPrefs,
      updateUiPrefs,
      reminderModalOpen,
      setReminderModalOpen,
      editingTask,
      setEditingTask,
      clearError: () => setError(null),
      updateServerUrl,
      loginWithOidc,
      loginWithCode: exchangeAndLogin,
      logout,
      refreshPushRegistration,
      refreshAll,
      loadMoreDone,
      createTask,
      updateTask,
      completeTask,
      reopenTask,
      deleteTask,
      toggleChecklistItem,
      completeOverdueSeries,
      deleteOverdueSeries,
      actOnReminder,
      ackAllReminders,
      createProject,
      updateProject,
      deleteProject,
      createGroup,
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
      oidcConfigured,
      devAuthBypass,
      wsConnected,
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
      uiPrefs,
      updateUiPrefs,
      reminderModalOpen,
      editingTask,
      updateServerUrl,
      loginWithOidc,
      exchangeAndLogin,
      logout,
      refreshPushRegistration,
      refreshAll,
      loadMoreDone,
      createTask,
      updateTask,
      completeTask,
      reopenTask,
      deleteTask,
      toggleChecklistItem,
      completeOverdueSeries,
      deleteOverdueSeries,
      actOnReminder,
      ackAllReminders,
      createProject,
      updateProject,
      deleteProject,
      createGroup,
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
