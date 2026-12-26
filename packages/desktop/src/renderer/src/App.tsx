import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AuthUser, PersistentReminder, PersistentReminderAction, UserCloudSettings } from '@chopchop/shared'
import type { DesktopConfig, PaletteMode, UpdaterState } from '../../preload/index.d'
import { useConfirm } from './components/common/ConfirmProvider'
import TasksView from './components/Tasks/TasksView'
import ReminderDrawer from './components/ReminderDrawer'
import SearchModal, { type CommandPaletteAction } from './components/SearchModal'
import LoginScreen from './components/LoginScreen'
import ChopChopLogo, { ChopChopIconSvg } from './components/ChopChopLogo'
import SettingsPage, { type SettingsTab } from './components/SettingsPage'
import SyncIssuesDialog from './components/SyncIssuesDialog'
import WelcomeGuide, { hasSeenWelcome } from './components/WelcomeGuide'
import { TASK_UI_STORAGE_KEYS } from './components/Tasks/taskUiStorage'
import { chopchopClient, installElectronTasksShim, isOfflineError, type NetworkState } from './api/client'
import { isCompletionSoundEnabled, playGentleReminderChime, playTaskCompleteSound, setCompletionSoundEnabled } from './utils/sound'
import { runThemeViewTransition, type TransitionOrigin } from './utils/themeTransition'
import { IS_MAC, MOD_KEY_LABEL } from './utils/platform'
import './App.css'

installElectronTasksShim()

const FALLBACK_CONFIG: DesktopConfig = {
  serverUrl: 'https://gochopchop.com',
  deviceToken: null,
  theme: 'system',
  palette: 'red',
  notificationsEnabled: true,
  trayFlashEnabled: true,
  soundEnabled: false,
  closeToTray: true,
  launchAtLogin: false,
  quickAddEnabled: true,
  flattenDefaultGroup: true,
  defaultSnoozeMinutes: 15,
  shortcuts: { toggleWindow: 'Alt+C', newTask: 'Alt+N' }
}

function applyAppearance(theme: DesktopConfig['theme'], palette: PaletteMode) {
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches
  const resolved = theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme
  document.documentElement.setAttribute('data-theme', resolved)
  if (palette === 'default') {
    document.documentElement.removeAttribute('data-palette')
  } else {
    document.documentElement.setAttribute('data-palette', palette)
  }
}

export default function App() {
  const confirm = useConfirm()
  const [booting, setBooting] = useState(true)
  /** Couldn't reach the server while signed in and nothing is cached yet: offer a retry instead of a login screen. */
  const [bootError, setBootError] = useState<string | null>(null)
  const [config, setConfig] = useState<DesktopConfig>(FALLBACK_CONFIG)
  const configRef = useRef(config)
  configRef.current = config
  const [cloudSettings, setCloudSettings] = useState<UserCloudSettings>({ defaultReminderIntervalMinutes: 5 })
  const soundEnabledRef = useRef(false)
  soundEnabledRef.current = config.soundEnabled
  const [user, setUser] = useState<AuthUser | null>(null)
  const userRef = useRef<AuthUser | null>(null)
  userRef.current = user
  const [isGuestMode, setIsGuestMode] = useState(false)
  const [authError, setAuthError] = useState('')
  const [authLoading, setAuthLoading] = useState(false)
  const [appNotice, setAppNotice] = useState<{ text: string; action?: 'sync-issues' } | null>(null)
  const [syncIssuesOpen, setSyncIssuesOpen] = useState(false)
  const [welcomeOpen, setWelcomeOpen] = useState(false)
  const [wsConnected, setWsConnected] = useState(false)
  const [networkState, setNetworkState] = useState<NetworkState>(() => chopchopClient.getNetworkState())
  const [updaterState, setUpdaterState] = useState<UpdaterState | null>(null)
  const [isMaximized, setIsMaximized] = useState(false)
  const [reminders, setReminders] = useState<PersistentReminder[]>([])
  const [reminderDrawerOpen, setReminderDrawerOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [activePage, setActivePage] = useState<'tasks' | 'settings'>('tasks')
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('appearance')
  const [searchOpen, setSearchOpen] = useState(false)
  const [taskOpenRequest, setTaskOpenRequest] = useState<{ id: number; taskId: string } | undefined>()
  const [projectSelectRequest, setProjectSelectRequest] = useState<{ id: number; projectId: string } | undefined>()
  const [viewCommand, setViewCommand] = useState<{ id: number; type: 'select-view' | 'toggle-mode' | 'open-shortcuts'; view?: 'today' | 'unplanned' | 'overdue' | 'stats' | 'all' } | undefined>()
  const [createTaskNonce, setCreateTaskNonce] = useState(0)
  const [completionSoundOn, setCompletionSoundOn] = useState(() => isCompletionSoundEnabled())

  const loadReminders = useCallback(async () => {
    try {
      const res = await chopchopClient.listPersistentReminders()
      setReminders(res.reminders)
      window.chopchopDesktop?.setActiveReminderCount(res.activeCount)
      return true
    } catch {
      // ignore transient errors
      return false
    }
  }, [])

  const loadCloudSettings = useCallback(async () => {
    try {
      const s = await chopchopClient.getCloudSettings()
      setCloudSettings(s)
      if (s.uiPreferences && !localStorage.getItem(TASK_UI_STORAGE_KEYS.preferences)) {
        localStorage.setItem(TASK_UI_STORAGE_KEYS.preferences, s.uiPreferences)
      }
      if (s.uiLayoutOrder && !localStorage.getItem(TASK_UI_STORAGE_KEYS.layoutOrder)) {
        localStorage.setItem(TASK_UI_STORAGE_KEYS.layoutOrder, s.uiLayoutOrder)
      }
      if (s.uiViewConfig && !localStorage.getItem(TASK_UI_STORAGE_KEYS.viewConfig)) {
        localStorage.setItem(TASK_UI_STORAGE_KEYS.viewConfig, s.uiViewConfig)
      }
    } catch {
      // ignore transient errors
    }
  }, [])

  const offerGuestMigration = useCallback(async () => {
    if (!chopchopClient.hasGuestDataToMigrate()) return
    const ok = await confirm({
      title: '导入本地试用数据？',
      message: '检测到你在本地试用期间创建了任务或清单，是否将它们合并导入到当前云端账号？（不会覆盖你云端已有的数据）',
      confirmLabel: '导入到云端',
      tone: 'primary'
    })
    if (!ok) return
    try {
      const { importedTasks, importedProjects } = await chopchopClient.migrateGuestDataToCloud()
      setAppNotice({ text: `已将本地试用的 ${importedTasks} 条任务、${importedProjects} 个清单导入云端。` })
    } catch (err) {
      setAppNotice({ text: `导入本地数据失败：${err instanceof Error ? err.message : String(err)}` })
    }
  }, [confirm])

  const bootstrapSession = useCallback(async (url: string, token: string | null) => {
    chopchopClient.configure({ serverUrl: url, token })
    setBootError(null)
    if (!token && chopchopClient.hasPersistedGuestMode()) {
      const guestUser = chopchopClient.enterGuestMode()
      setIsGuestMode(true)
      setUser(guestUser)
      setAuthError('')
      if (!hasSeenWelcome()) setWelcomeOpen(true)
      await loadReminders()
      setBooting(false)
      return
    }
    const isLocalServer = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url)
    if (window.chopchopDesktop && !token && !isLocalServer) {
      setUser(null)
      setIsGuestMode(false)
      setAuthError('')
      chopchopClient.disconnectWs()
      setBooting(false)
      return
    }
    try {
      const me = await chopchopClient.getMe()
      if (me.authenticated && me.user) {
        chopchopClient.exitGuestMode(false)
        setIsGuestMode(false)
        setUser(me.user)
        setAuthError('')
        chopchopClient.connectWs()
        if (!hasSeenWelcome()) setWelcomeOpen(true)
        await Promise.all([loadReminders(), loadCloudSettings()])
        void offerGuestMigration()
      } else {
        setUser(null)
        setIsGuestMode(false)
        chopchopClient.disconnectWs()
        if (token) setAuthError('登录已过期，请重新登录。')
      }
    } catch (err) {
      setUser(null)
      setIsGuestMode(false)
      const message = err instanceof Error ? err.message : '无法连接 ChopChop 服务端。'
      if (token && (isOfflineError(err) || (err instanceof Error && /\(5\d\d\)/.test(err.message)))) {
        // Signed in, but the server is unreachable and nothing is cached yet: don't pretend the user is logged out.
        setBootError(message)
      } else {
        setAuthError(message)
      }
    } finally {
      setBooting(false)
    }
  }, [loadReminders, loadCloudSettings, offerGuestMigration])

  const retryBoot = useCallback(() => {
    setBooting(true)
    void bootstrapSession(configRef.current.serverUrl, configRef.current.deviceToken)
  }, [bootstrapSession])

  useEffect(() => {
    let active = true
    ;(async () => {
      let cfg: DesktopConfig
      if (window.chopchopDesktop) {
        cfg = await window.chopchopDesktop.getConfig()
      } else {
        let savedWeb: Partial<DesktopConfig> = {}
        try { savedWeb = JSON.parse(localStorage.getItem('chopchop:web-config:v1') || '{}') as Partial<DesktopConfig> } catch { /* ignore */ }
        cfg = { ...FALLBACK_CONFIG, ...savedWeb, serverUrl: window.location.origin, deviceToken: null }
      }
      if (!active) return
      setConfig(cfg)
      applyAppearance(cfg.theme, cfg.palette)
      if (window.chopchopDesktop) {
        setIsMaximized(await window.chopchopDesktop.isWindowMaximized())
      }
      await bootstrapSession(cfg.serverUrl, cfg.deviceToken)
    })()
    return () => { active = false }
  }, [bootstrapSession])

  useEffect(() => {
    if (config.theme !== 'system' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyAppearance('system', config.palette)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [config.theme, config.palette])

  useEffect(() => {
    const unsubWs = chopchopClient.onWsStatus(setWsConnected)
    const unsubNet = chopchopClient.onNetworkState(setNetworkState)
    const unsubUpdater = window.chopchopDesktop?.updater?.onState(setUpdaterState)
    void window.chopchopDesktop?.updater?.getState().then(setUpdaterState).catch(() => {})
    const unsubRem = chopchopClient.onPersistentReminders(list => setReminders(list))
    const unsubAlert = chopchopClient.onReminderAlert(() => {
      if (soundEnabledRef.current) playGentleReminderChime()
    })
    const unsubReconnect = chopchopClient.onReconnected(() => {
      void loadReminders()
    })
    const unsubFocus = window.chopchopDesktop?.onFocusTask(taskId => {
      setActivePage('tasks')
      setTaskOpenRequest({ id: Date.now(), taskId })
    })
    const unsubOpenReminders = window.chopchopDesktop?.onOpenReminders(() => {
      setReminderDrawerOpen(true)
    })
    const unsubOpenView = window.chopchopDesktop?.onOpenView?.(view => {
      setActivePage('tasks')
      setReminderDrawerOpen(false)
      setViewCommand({ id: Date.now(), type: 'select-view', view })
    })
    const unsubNewTask = window.chopchopDesktop?.onNewTask(() => {
      setActivePage('tasks')
      setReminderDrawerOpen(false)
      setCreateTaskNonce(n => n + 1)
    })
    const unsubMax = window.chopchopDesktop?.onWindowMaximizedChanged(setIsMaximized)
    const unsubResume = window.chopchopDesktop?.onResume?.(() => {
      if (!userRef.current) return
      chopchopClient.reconnectNow()
      void loadReminders()
    })
    const unsubSyncFailed = chopchopClient.onSyncFailed(failed => {
      setAppNotice({ text: `${failed.length} 项离线修改未能同步到服务器。`, action: 'sync-issues' })
    })
    return () => {
      unsubWs()
      unsubNet()
      unsubUpdater?.()
      unsubRem()
      unsubAlert()
      unsubReconnect()
      unsubFocus?.()
      unsubOpenReminders?.()
      unsubOpenView?.()
      unsubNewTask?.()
      unsubMax?.()
      unsubResume?.()
      unsubSyncFailed()
    }
  }, [loadReminders])

  useEffect(() => {
    if (!appNotice || appNotice.action) return
    const timer = window.setTimeout(() => setAppNotice(null), 4000)
    return () => window.clearTimeout(timer)
  }, [appNotice])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && !e.altKey && key === 'k') {
        e.preventDefault()
        setSearchOpen(v => !v)
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && key === 'w') {
        e.preventDefault()
        void window.chopchopDesktop?.closeWindow()
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && key === 'n') {
        e.preventDefault()
        setActivePage('tasks')
        setReminderDrawerOpen(false)
        setCreateTaskNonce(n => n + 1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activePage])

  const handleUpdateConfig = useCallback(async (patch: Partial<DesktopConfig>, origin?: TransitionOrigin): Promise<DesktopConfig | null> => {
    const appearanceChanged =
      (patch.theme !== undefined && patch.theme !== configRef.current.theme) ||
      (patch.palette !== undefined && patch.palette !== configRef.current.palette)
    let next: DesktopConfig
    try {
      if (window.chopchopDesktop) {
        next = await window.chopchopDesktop.setConfig(patch)
      } else {
        next = { ...configRef.current, ...patch }
        try { localStorage.setItem('chopchop:web-config:v1', JSON.stringify({ theme: next.theme, palette: next.palette, soundEnabled: next.soundEnabled, quickAddEnabled: next.quickAddEnabled, flattenDefaultGroup: next.flattenDefaultGroup, defaultSnoozeMinutes: next.defaultSnoozeMinutes })) } catch { /* ignore */ }
      }
    } catch (err) {
      setAppNotice({ text: `设置保存失败：${err instanceof Error ? err.message : String(err)}` })
      // The main process may still have applied the change in memory: resync so UI and behaviour agree.
      const current = await window.chopchopDesktop?.getConfig().catch(() => null)
      if (!current) return null
      setConfig(current)
      applyAppearance(current.theme, current.palette)
      return current
    }
    setConfig(next)
    if (appearanceChanged) {
      runThemeViewTransition(() => applyAppearance(next.theme, next.palette), origin)
    } else {
      applyAppearance(next.theme, next.palette)
    }
    return next
  }, [])

  const completeAuthSession = useCallback(async (res: { token?: string; user: AuthUser }) => {
    if (res.token) {
      await handleUpdateConfig({ deviceToken: res.token })
    }
    setBootError(null)
    setIsGuestMode(false)
    setUser(res.user)
    chopchopClient.connectWs()
    if (!hasSeenWelcome()) setWelcomeOpen(true)
    await Promise.all([loadReminders(), loadCloudSettings()])
    void offerGuestMigration()
  }, [handleUpdateConfig, loadReminders, loadCloudSettings, offerGuestMigration])

  const handleExchangeCode = useCallback(async (code: string) => {
    setAuthLoading(true)
    setAuthError('')
    try {
      // exchangeCode stores the token on the client for the server it's currently configured for.
      chopchopClient.exitGuestMode(false)
      const res = await chopchopClient.exchangeCode(code, 'ChopChop Desktop')
      await completeAuthSession(res)
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : '登录交换失败，请重试。')
    } finally {
      setAuthLoading(false)
    }
  }, [completeAuthSession])

  const handlePasswordLogin = useCallback(async (email: string, password: string) => {
    setAuthLoading(true)
    setAuthError('')
    try {
      chopchopClient.exitGuestMode(false)
      const res = await chopchopClient.loginWithPassword(email, password)
      if ('mfaRequired' in res && res.mfaRequired) {
        return { mfaRequired: true as const, mfaToken: res.mfaToken }
      }
      await completeAuthSession(res as { token?: string; user: AuthUser })
      return { mfaRequired: false as const }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '登录失败，请重试。'
      setAuthError(msg)
      throw err
    } finally {
      setAuthLoading(false)
    }
  }, [completeAuthSession])

  const handleSendLoginOtp = useCallback(async (email: string) => {
    setAuthError('')
    return chopchopClient.sendLoginOtp(email)
  }, [])

  const handleVerifyLoginOtp = useCallback(async (otpToken: string, code: string) => {
    setAuthLoading(true)
    setAuthError('')
    try {
      chopchopClient.exitGuestMode(false)
      const res = await chopchopClient.verifyLoginOtp(otpToken, code)
      await completeAuthSession(res)
    } catch (err) {
      const msg = err instanceof Error ? err.message : '验证码登录失败，请重试。'
      setAuthError(msg)
      throw err
    } finally {
      setAuthLoading(false)
    }
  }, [completeAuthSession])

  const handleVerifyMfa = useCallback(async (mfaToken: string, code: string) => {
    setAuthLoading(true)
    setAuthError('')
    try {
      const res = await chopchopClient.verifyMfa(mfaToken, code)
      await completeAuthSession(res)
    } catch (err) {
      const msg = err instanceof Error ? err.message : '二次验证失败，请重试。'
      setAuthError(msg)
      throw err
    } finally {
      setAuthLoading(false)
    }
  }, [completeAuthSession])

  const handleRegisterWithEmail = useCallback(async (input: { email: string; name?: string; password: string }) => {
    setAuthError('')
    try {
      return await chopchopClient.registerWithEmail(input)
    } catch (err) {
      const msg = err instanceof Error ? err.message : '注册失败，请重试。'
      setAuthError(msg)
      throw err
    }
  }, [])

  const handleVerifyRegisterOtp = useCallback(async (registerToken: string, code: string) => {
    setAuthLoading(true)
    setAuthError('')
    try {
      chopchopClient.exitGuestMode(false)
      const res = await chopchopClient.verifyRegisterOtp(registerToken, code)
      await completeAuthSession(res)
    } catch (err) {
      const msg = err instanceof Error ? err.message : '注册验证失败，请重试。'
      setAuthError(msg)
      throw err
    } finally {
      setAuthLoading(false)
    }
  }, [completeAuthSession])

  const handleForgotPassword = useCallback(async (email: string) => {
    setAuthLoading(true)
    setAuthError('')
    try {
      return await chopchopClient.forgotPassword(email)
    } catch (err) {
      const msg = err instanceof Error ? err.message : '提交失败，请重试。'
      setAuthError(msg)
      throw err
    } finally {
      setAuthLoading(false)
    }
  }, [])

  const handleStartGuestMode = useCallback(() => {
    setAuthError('')
    setBootError(null)
    const guestUser = chopchopClient.enterGuestMode()
    setIsGuestMode(true)
    setUser(guestUser)
    setActivePage('tasks')
    if (!hasSeenWelcome()) setWelcomeOpen(true)
    void loadReminders()
  }, [loadReminders])

  const clearDesktopTrayIndicators = useCallback(() => {
    window.chopchopDesktop?.setActiveReminderCount(0)
    window.chopchopDesktop?.setTrayTaskCounts?.({ overdueCount: 0, unplannedCount: 0 })
  }, [])

  useEffect(() => {
    if (!user) clearDesktopTrayIndicators()
  }, [user, clearDesktopTrayIndicators])

  const handleSwitchToCloudLogin = useCallback(() => {
    chopchopClient.exitGuestMode(false)
    clearDesktopTrayIndicators()
    setIsGuestMode(false)
    setActivePage('tasks')
    setSearchOpen(false)
    setReminderDrawerOpen(false)
    setReminders([])
    setUser(null)
  }, [clearDesktopTrayIndicators])

  const handleDeleteAccount = useCallback(async () => {
    await chopchopClient.deleteAccount()
    await handleUpdateConfig({ deviceToken: null })
    try { localStorage.removeItem('chopchop:remembered-email:v1') } catch { /* ignore */ }
    clearDesktopTrayIndicators()
    setActivePage('tasks')
    setSearchOpen(false)
    setReminderDrawerOpen(false)
    setReminders([])
    setIsGuestMode(false)
    setUser(null)
    setAppNotice({ text: '账号及云端全部数据已永久删除。' })
  }, [handleUpdateConfig, clearDesktopTrayIndicators])

  useEffect(() => {
    const unsubCode = window.chopchopDesktop?.onAuthCode(code => {
      // Already signed in: ignore stray codes instead of silently switching accounts.
      if (userRef.current) return
      void handleExchangeCode(code)
    })
    return () => { unsubCode?.() }
  }, [handleExchangeCode])

  // Token expired / revoked mid-session: go back to the login screen but keep unsynced offline edits.
  useEffect(() => {
    return chopchopClient.onUnauthorized(() => {
      if (!userRef.current) return
      chopchopClient.expireSession()
      void handleUpdateConfig({ deviceToken: null })
      clearDesktopTrayIndicators()
      setReminders([])
      setReminderDrawerOpen(false)
      setSearchOpen(false)
      setActivePage('tasks')
      setUser(null)
      const pending = chopchopClient.getNetworkState().pendingCount
      setAuthError(pending > 0
        ? `登录已过期，请重新登录。你的 ${pending} 项离线修改已保留，登录同一账号后会自动同步。`
        : '登录已过期，请重新登录。')
    })
  }, [handleUpdateConfig])

  const handleSaveServerUrl = async (url: string) => {
    const wanted = url.trim().replace(/\/+$/, '')
    const next = await handleUpdateConfig({ serverUrl: wanted, deviceToken: null })
    if (!next || next.serverUrl !== wanted) {
      throw new Error('服务器地址无效，请输入以 https:// 开头的完整地址。')
    }
    setAuthError('')
    chopchopClient.configure({ serverUrl: next.serverUrl, token: null })
  }

  const handleOpenOidcLogin = async () => {
    setAuthError('')
    try {
      if (window.chopchopDesktop) {
        await window.chopchopDesktop.openLogin()
      } else {
        window.location.href = `${chopchopClient.getServerUrl()}/auth/login?client=web&redirect=${encodeURIComponent('/app')}`
      }
    } catch (err) {
      setAuthError(`无法打开登录页面：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const handleLogout = async () => {
    let pending = chopchopClient.getNetworkState().pendingCount
    if (pending > 0) {
      await chopchopClient.flushOfflineQueue().catch(() => false)
      pending = chopchopClient.getNetworkState().pendingCount
    }
    if (pending > 0 && !await confirm({
      title: '还有修改未同步',
      message: `有 ${pending} 项离线修改还没有同步到服务器，退出登录后这些修改会丢失。建议联网同步完成后再退出。`,
      confirmLabel: '仍然退出'
    })) return
    setActivePage('tasks')
    setSearchOpen(false)
    if (userRef.current?.email) {
      try { localStorage.setItem('chopchop:remembered-email:v1', userRef.current.email.trim().toLowerCase()) } catch { /* ignore */ }
    }
    await chopchopClient.logout()
    await handleUpdateConfig({ deviceToken: null })
    clearDesktopTrayIndicators()
    setReminders([])
    setUser(null)
  }

  const handleUpdateCloudSettings = useCallback(async (patch: Partial<UserCloudSettings>) => {
    const updated = await chopchopClient.updateCloudSettings(patch)
    setCloudSettings(updated)
  }, [])

  const handleSyncUiPrefsToCloud = useCallback(async () => {
    await handleUpdateCloudSettings({
      uiPreferences: localStorage.getItem(TASK_UI_STORAGE_KEYS.preferences) || '{}',
      uiLayoutOrder: localStorage.getItem(TASK_UI_STORAGE_KEYS.layoutOrder) || '{}',
      uiViewConfig: localStorage.getItem(TASK_UI_STORAGE_KEYS.viewConfig) || '{}'
    })
  }, [handleUpdateCloudSettings])

  useEffect(() => {
    if (!reminderDrawerOpen || !user) return
    void loadReminders()
  }, [reminderDrawerOpen, user, loadReminders])

  const handleActReminder = async (id: string, revision: number, action: PersistentReminderAction, minutes?: number) => {
    const prev = reminders
    const now = Date.now()
    const nextList = prev.flatMap(r => {
      if (r.id !== id) return [r]
      if (action === 'ack' || action === 'done') return []
      if (action === 'snooze') return [{ ...r, status: 'snoozed' as const, nextNotifyAt: now + (minutes ?? config.defaultSnoozeMinutes) * 60_000, revision: r.revision + 1 }]
      if (action === 'interval' && minutes) return [{ ...r, intervalMinutes: minutes, nextNotifyAt: now + minutes * 60_000, revision: r.revision + 1 }]
      return [r]
    })
    setReminders(nextList)
    window.chopchopDesktop?.setActiveReminderCount(nextList.filter(r => r.status === 'pending').length)
    try {
      await chopchopClient.actOnReminder(id, { action, revision, minutes })
    } catch (err) {
      // Resync with server first so already-resolved reminders (revision mismatch) disappear cleanly instead of resurrecting.
      const refreshed = await loadReminders()
      if (!refreshed) {
        setReminders(prev)
        window.chopchopDesktop?.setActiveReminderCount(prev.filter(r => r.status === 'pending').length)
      }
      setAppNotice({ text: err instanceof Error ? err.message : '操作提醒失败，已尝试刷新最新状态。' })
      throw err
    }
  }

  const handleAckAllReminders = async () => {
    const prev = reminders
    setReminders([])
    window.chopchopDesktop?.setActiveReminderCount(0)
    try {
      await chopchopClient.ackAllReminders()
    } catch (err) {
      setReminders(prev)
      window.chopchopDesktop?.setActiveReminderCount(prev.filter(r => r.status === 'pending').length)
      throw err
    }
  }

  const pendingReminderCount = reminders.filter(r => r.status === 'pending').length

  const paletteCommands = useMemo<CommandPaletteAction[]>(() => {
    const resolvedDark =
      config.theme === 'dark' ||
      (config.theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches)
    return [
      {
        id: 'new-task',
        label: '新建任务',
        description: '快速打开新建任务表单',
        keywords: 'create add new xinjian',
        shortcut: 'N',
        icon: 'plus',
        run: () => {
          setActivePage('tasks')
          setReminderDrawerOpen(false)
          setCreateTaskNonce(n => n + 1)
        }
      },
      {
        id: 'toggle-theme',
        label: resolvedDark ? '切换到浅色模式' : '切换到深色模式',
        description: '圆形扩散切换界面深浅主题',
        keywords: 'theme dark light 主题 深色 浅色 夜间 白天',
        icon: 'theme',
        run: () => {
          void handleUpdateConfig({ theme: resolvedDark ? 'light' : 'dark' })
        }
      },
      {
        id: 'view-today',
        label: '跳转到「今天」',
        description: '查看今日待办与进度',
        keywords: 'today jintian 今日',
        icon: 'view',
        run: () => {
          setActivePage('tasks')
          setViewCommand({ id: Date.now(), type: 'select-view', view: 'today' })
        }
      },
      {
        id: 'view-stats',
        label: '打开「数据统计」',
        description: '查看近 7/30 天完成趋势与优先级结构',
        keywords: 'stats chart dashboard tongji 图表',
        icon: 'stats',
        run: () => {
          setActivePage('tasks')
          setViewCommand({ id: Date.now(), type: 'select-view', view: 'stats' })
        }
      },
      {
        id: 'toggle-mode',
        label: '切换列表 / 看板视图',
        description: '在列表视图与看板视图之间快速切换',
        keywords: 'board list kanban 看板 列表',
        shortcut: 'V',
        icon: 'view',
        run: () => {
          setActivePage('tasks')
          setViewCommand({ id: Date.now(), type: 'toggle-mode' })
        }
      },
      {
        id: 'toggle-sound',
        label: completionSoundOn ? '关闭任务完成音效' : '开启任务完成音效',
        description: '控制勾选完成与清零时的轻脆提示音',
        keywords: 'sound audio mute 静音 音效 声音',
        icon: 'sound',
        run: () => {
          const next = !isCompletionSoundEnabled()
          setCompletionSoundEnabled(next)
          setCompletionSoundOn(next)
          if (next) playTaskCompleteSound(true)
          setAppNotice({ text: next ? '已开启任务完成音效。' : '已关闭任务完成音效。' })
        }
      },
      {
        id: 'toggle-sidebar',
        label: sidebarCollapsed ? '展开左侧边栏' : '收起左侧边栏',
        description: '切换任务侧边栏专注模式',
        keywords: 'sidebar focus 侧栏 专注',
        icon: 'sidebar',
        run: () => {
          setActivePage('tasks')
          setSidebarCollapsed(v => !v)
        }
      },
      {
        id: 'open-reminders',
        label: '打开持续提醒中心',
        description: pendingReminderCount > 0 ? `当前有 ${pendingReminderCount} 条待处理提醒` : '查看当前所有持续提醒',
        keywords: 'reminder bell alarm 提醒 闹钟',
        icon: 'bell',
        run: () => setReminderDrawerOpen(true)
      },
      {
        id: 'open-settings',
        label: activePage === 'settings' ? '返回任务界面' : '打开系统设置',
        description: '主题配色、快捷键、云端同步与数据备份',
        keywords: 'settings config preferences 设置 配置',
        icon: 'settings',
        run: () => setActivePage(p => (p === 'settings' ? 'tasks' : 'settings'))
      },
      {
        id: 'shortcuts-help',
        label: '查看键盘快捷键速查',
        description: '浏览列表单键效率流与多选组合键',
        keywords: 'keyboard shortcuts help 快捷键 帮助',
        shortcut: '?',
        icon: 'keyboard',
        run: () => {
          setActivePage('tasks')
          setViewCommand({ id: Date.now(), type: 'open-shortcuts' })
        }
      }
    ]
  }, [config.theme, completionSoundOn, sidebarCollapsed, pendingReminderCount, activePage, handleUpdateConfig])

  const openSettings = useCallback((tab: SettingsTab = 'appearance') => {
    setSettingsTab(tab)
    setActivePage('settings')
  }, [])

  const showCustomWinControls = Boolean(window.chopchopDesktop) && !IS_MAC

  const titlebar = (
    <header
      className={`cc-titlebar${Boolean(window.chopchopDesktop) && IS_MAC ? ' is-mac' : ''}`}
      onDoubleClick={() => void window.chopchopDesktop?.toggleMaximizeWindow()}
    >
      <div className="cc-titlebar-left">
        <ChopChopLogo
          size={20}
          onClick={user ? () => {
            setActivePage('tasks')
            setViewCommand({ id: Date.now(), type: 'select-view', view: 'today' })
          } : undefined}
        />
        <span className="cc-titlebar-name">ChopChop</span>
        {user && activePage === 'tasks' && (
          <button
            type="button"
            className="cc-bell-btn cc-titlebar-sidebar-btn"
            aria-label={sidebarCollapsed ? '展开左侧栏' : '收起左侧栏'}
            title={sidebarCollapsed ? '展开左侧栏' : '收起左侧栏'}
            aria-expanded={!sidebarCollapsed}
            onClick={e => {
              e.currentTarget.blur()
              setSidebarCollapsed(v => !v)
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M9 4v16" />
            </svg>
          </button>
        )}
      </div>

      {user ? (
        <div className="cc-titlebar-center">
          <button
            type="button"
            className="cc-titlebar-search-trigger"
            aria-label={`搜索任务或清单 (${IS_MAC ? '⌘K' : 'Ctrl+K'})`}
            onClick={e => {
              e.currentTarget.blur()
              setSearchOpen(true)
            }}
          >
            <svg className="cc-search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <span className="cc-search-trigger-placeholder">搜索任务、清单或 &gt; 指令…</span>
            <kbd className="cc-search-trigger-kbd">{IS_MAC ? '⌘K' : `${MOD_KEY_LABEL} K`}</kbd>
          </button>
        </div>
      ) : (
        <div className="cc-titlebar-center" />
      )}

      <div className="cc-titlebar-right">
        {user && !updaterState?.storeManaged && (updaterState?.status === 'available' || updaterState?.status === 'downloaded') && (
          <button
            type="button"
            className="cc-update-pill"
            title={updaterState.status === 'downloaded' ? `重启安装 v${updaterState.availableVersion}` : `发现新版本 v${updaterState.availableVersion}`}
            onClick={() => {
              if (updaterState.status === 'downloaded') {
                void window.chopchopDesktop?.updater?.install()
              } else {
                openSettings('about')
              }
            }}
          >
            {updaterState.status === 'downloaded' ? `重启更新 v${updaterState.availableVersion}` : `新版本 v${updaterState.availableVersion}`}
          </button>
        )}
        {user && (
          <button
            type="button"
            className={`cc-bell-btn ${pendingReminderCount > 0 ? 'has-pending' : ''}`}
            aria-label={pendingReminderCount > 0 ? `提醒中心（${pendingReminderCount} 条待处理）` : '提醒中心'}
            title={pendingReminderCount > 0 ? `${pendingReminderCount} 条持续提醒待处理` : '提醒中心'}
            onClick={e => {
              e.currentTarget.blur()
              setReminderDrawerOpen(v => !v)
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
              <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </svg>
            {pendingReminderCount > 0 && (
              <span className="cc-bell-badge">{pendingReminderCount > 99 ? '99+' : pendingReminderCount}</span>
            )}
          </button>
        )}

        {showCustomWinControls && (
          <div className="cc-win-controls">
          <button
            type="button"
            className="cc-win-btn"
            aria-label="最小化"
            title="最小化"
            onClick={() => void window.chopchopDesktop?.minimizeWindow()}
          >
            <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M2 6h8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            </svg>
          </button>
          <button
            type="button"
            className="cc-win-btn"
            aria-label={isMaximized ? '还原窗口' : '最大化'}
            title={isMaximized ? '还原窗口' : '最大化'}
            onClick={() => void window.chopchopDesktop?.toggleMaximizeWindow()}
          >
            {isMaximized ? (
              <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <rect x="2" y="3.5" width="6.5" height="6.5" rx="1" stroke="currentColor" strokeWidth="1.2" />
                <path d="M4 3.5V2.5a1 1 0 0 1 1-1h4.5a1 1 0 0 1 1 1V7a1 1 0 0 1-1 1H8.5" stroke="currentColor" strokeWidth="1.2" />
              </svg>
            ) : (
              <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <rect x="2" y="2" width="8" height="8" rx="1" stroke="currentColor" strokeWidth="1.2" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className="cc-win-btn close"
            aria-label="关闭"
            title="关闭"
            onClick={() => void window.chopchopDesktop?.closeWindow()}
          >
            <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      )}
      </div>
    </header>
  )

  if (booting) {
    return (
      <div className="cc-app-shell">
        {titlebar}
        <div className="cc-boot-screen" role="status" aria-live="polite">
          <div className="cc-boot-glow" aria-hidden="true" />
          <div className="cc-boot-lockup">
            <div className="cc-boot-mark">
              <ChopChopIconSvg size={56} />
            </div>
            <div className="cc-boot-wordmark">
              <span className="cc-boot-title">ChopChop</span>
              <span className="cc-boot-tagline">一个接一个，麻溜搞定</span>
            </div>
          </div>
          <div className="cc-boot-progress" aria-hidden="true">
            <span className="cc-boot-progress-bar" />
          </div>
          <p className="cc-boot-status">正在连接 ChopChop…</p>
        </div>
      </div>
    )
  }

  if (bootError) {
    return (
      <div className="cc-app-shell">
        {titlebar}
        <div className="cc-login-wrap">
          <div className="cc-login-card">
            <div className="cc-login-logo-wrap"><ChopChopLogo size={52} /></div>
            <h1 className="cc-login-title">暂时连不上服务器</h1>
            <p className="cc-login-sub">你仍处于登录状态。请检查网络后重试，数据不会丢失。</p>
            <button type="button" className="cc-login-btn primary" onClick={retryBoot}>
              重新连接
            </button>
            <div className="cc-login-secondary-links">
              <button
                type="button"
                className="cc-login-link"
                onClick={() => {
                  setBootError(null)
                  setAuthError('')
                }}
              >
                使用其他账号或服务器登录
              </button>
            </div>
            <div className="cc-login-error" role="alert">{bootError}</div>
          </div>
        </div>
      </div>
    )
  }

  if (!user) {
    return (
      <div className="cc-app-shell">
        {titlebar}
        <LoginScreen
          serverUrl={config.serverUrl}
          error={authError}
          loading={authLoading}
          onClearError={() => setAuthError('')}
          onSaveServerUrl={handleSaveServerUrl}
          onPasswordLogin={handlePasswordLogin}
          onSendLoginOtp={handleSendLoginOtp}
          onVerifyLoginOtp={handleVerifyLoginOtp}
          onVerifyMfa={handleVerifyMfa}
          onRegister={handleRegisterWithEmail}
          onVerifyRegisterOtp={handleVerifyRegisterOtp}
          onForgotPassword={handleForgotPassword}
          onOpenOidcLogin={handleOpenOidcLogin}
          onExchangeCode={handleExchangeCode}
          onStartGuestMode={handleStartGuestMode}
        />
      </div>
    )
  }

  const displayName = user.name || user.preferredUsername || user.email || user.id
  const avatarLetter = displayName.trim().charAt(0).toUpperCase() || 'U'

  const sidebarFooter = (
    <div className="cc-sidebar-footer">
      <button
        type="button"
        className="cc-sidebar-user"
        title={`${displayName} · ${networkState.offline ? '当前离线，浏览本地缓存' : wsConnected ? '云端实时同步已连接' : '正在重连云端同步…'}（点击查看账号与同步）`}
        aria-label={`账号 ${displayName}，打开账号与同步设置`}
        onClick={() => openSettings('account')}
      >
        <span className="cc-user-avatar">{avatarLetter}</span>
        <div className="cc-sidebar-user-meta">
          <span className="cc-sidebar-username">{displayName}</span>
          <span className={`cc-sidebar-sync-text ${isGuestMode ? 'offline' : networkState.offline ? 'offline' : wsConnected ? 'online' : 'offline'}`}>
            {isGuestMode
              ? '本地试用 · 登录同步'
              : networkState.offline
              ? networkState.pendingCount > 0 ? `离线 · ${networkState.pendingCount} 项待同步` : '离线模式'
              : networkState.syncing
              ? '同步中…'
              : wsConnected
              ? '已同步'
              : '重连中…'}
          </span>
        </div>
      </button>
      <button
        type="button"
        className="cc-sidebar-settings-btn"
        aria-label="设置"
        title="设置"
        onClick={() => openSettings('appearance')}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      </button>
    </div>
  )

  const showBanner = networkState.offline || networkState.pendingCount > 0 || networkState.failedCount > 0
  const bannerText = networkState.offline
    ? networkState.pendingCount > 0
      ? `当前处于离线模式，已暂存 ${networkState.pendingCount} 项修改，联网后自动同步。`
      : '当前处于离线模式，正在浏览本地缓存；新建、编辑、勾选和删除任务会在联网后自动同步。'
    : networkState.pendingCount > 0
    ? networkState.syncing
      ? `正在同步 ${networkState.pendingCount} 项离线修改…`
      : `有 ${networkState.pendingCount} 项离线修改待同步，稍后会自动重试。`
    : `${networkState.failedCount} 项离线修改未能同步。`

  return (
    <>
      <div className="cc-app-shell">
        {titlebar}

        <main className="cc-main">
          {isGuestMode && activePage === 'tasks' && (
            <div className="cc-offline-banner cc-guest-banner" role="status">
              <span className="cc-offline-text">当前处于本地试用模式，任务与提醒仅保存在本机。</span>
              <button type="button" className="cc-offline-retry" onClick={handleSwitchToCloudLogin}>
                登录开启多端云同步
              </button>
            </div>
          )}
          {!isGuestMode && showBanner && (
            <div className={`cc-offline-banner${networkState.offline ? ' is-offline' : ''}`} role="status">
              <span className="cc-offline-dot" aria-hidden="true" />
              <span className="cc-offline-text">{bannerText}</span>
              {networkState.failedCount > 0 && (
                <button type="button" className="cc-offline-retry" onClick={() => setSyncIssuesOpen(true)}>
                  查看未同步项 ({networkState.failedCount})
                </button>
              )}
              {(networkState.offline || networkState.pendingCount > 0) && (
                <button
                  type="button"
                  className="cc-offline-retry"
                  disabled={networkState.syncing}
                  onClick={() => {
                    chopchopClient.reconnectNow()
                    void chopchopClient.flushOfflineQueue()
                  }}
                >
                  {networkState.syncing ? '同步中…' : '立即重试'}
                </button>
              )}
            </div>
          )}
          <div className="cc-page-host" hidden={activePage !== 'tasks'}>
            <TasksView
              active={activePage === 'tasks'}
              sidebarFooter={sidebarFooter}
              externalSidebarCollapsed={sidebarCollapsed}
              hideSidebarHeader={true}
              quickAddEnabled={config.quickAddEnabled}
              onToggleQuickAdd={enabled => void handleUpdateConfig({ quickAddEnabled: enabled })}
              flattenDefaultGroup={config.flattenDefaultGroup}
              createRequest={createTaskNonce}
              taskOpenRequest={taskOpenRequest}
              projectSelectRequest={projectSelectRequest}
              viewCommand={viewCommand}
              onOpenSearch={() => setSearchOpen(true)}
              onRequestConsumed={() => { setTaskOpenRequest(undefined); setProjectSelectRequest(undefined); setViewCommand(undefined) }}
            />
          </div>

          {activePage === 'settings' && (
            <SettingsPage
              initialTab={settingsTab}
              config={config}
              cloudSettings={cloudSettings}
              user={user}
              isGuestMode={isGuestMode}
              wsConnected={wsConnected}
              networkState={networkState}
              updaterState={updaterState}
              onUpdateConfig={async (patch, origin) => { await handleUpdateConfig(patch, origin) }}
              onUpdateCloudSettings={handleUpdateCloudSettings}
              onSyncUiPrefsToCloud={handleSyncUiPrefsToCloud}
              onReconnectWs={() => {
                chopchopClient.reconnectNow()
                void chopchopClient.flushOfflineQueue()
              }}
              onLogout={handleLogout}
              onDeleteAccount={isGuestMode ? undefined : handleDeleteAccount}
              onSwitchToCloudLogin={handleSwitchToCloudLogin}
              onBack={() => setActivePage('tasks')}
            />
          )}
        </main>

        <SearchModal
          open={searchOpen}
          commands={paletteCommands}
          onClose={() => setSearchOpen(false)}
          onSelectTask={taskId => {
            setActivePage('tasks')
            setTaskOpenRequest({ id: Date.now(), taskId })
          }}
          onSelectProject={projectId => {
            setActivePage('tasks')
            setProjectSelectRequest({ id: Date.now(), projectId })
          }}
        />

        <ReminderDrawer
          open={reminderDrawerOpen}
          reminders={reminders}
          defaultSnoozeMinutes={config.defaultSnoozeMinutes}
          onClose={() => setReminderDrawerOpen(false)}
          onAct={handleActReminder}
          onAckAll={handleAckAllReminders}
          onOpenTask={taskId => {
            setActivePage('tasks')
            setTaskOpenRequest({ id: Date.now(), taskId })
          }}
        />

        {appNotice && (
          <div className="cc-app-notice" role="status">
            <span>{appNotice.text}</span>
            {appNotice.action === 'sync-issues' && (
              <button
                type="button"
                className="cc-app-notice-action"
                onClick={() => {
                  setAppNotice(null)
                  setSyncIssuesOpen(true)
                }}
              >
                查看
              </button>
            )}
            <button type="button" className="cc-app-notice-close" aria-label="关闭提示" onClick={() => setAppNotice(null)}>
              ×
            </button>
          </div>
        )}
      </div>

      <SyncIssuesDialog open={syncIssuesOpen} onClose={() => setSyncIssuesOpen(false)} />
      <WelcomeGuide
        open={welcomeOpen && !syncIssuesOpen}
        isDesktop={Boolean(window.chopchopDesktop)}
        newTaskShortcut={config.shortcuts.newTask}
        onClose={() => setWelcomeOpen(false)}
      />
    </>
  )
}
