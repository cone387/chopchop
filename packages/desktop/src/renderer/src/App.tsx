import { useCallback, useEffect, useRef, useState } from 'react'
import type { AuthUser, PersistentReminder, PersistentReminderAction, UserCloudSettings } from '@chopchop/shared'
import type { DesktopConfig, PaletteMode } from '../../preload/index.d'
import ConfirmProvider from './components/common/ConfirmProvider'
import TasksView from './components/Tasks/TasksView'
import ReminderDrawer from './components/ReminderDrawer'
import LoginScreen from './components/LoginScreen'
import ChopChopLogo from './components/ChopChopLogo'
import SettingsPage from './components/SettingsPage'
import { chopchopClient, installElectronTasksShim } from './api/client'
import { playGentleReminderChime } from './utils/sound'
import './App.css'

installElectronTasksShim()

const FALLBACK_CONFIG: DesktopConfig = {
  serverUrl: 'https://chop.cone387.top',
  deviceToken: null,
  theme: 'system',
  palette: 'default',
  notificationsEnabled: false,
  trayFlashEnabled: true,
  soundEnabled: false,
  closeToTray: true,
  launchAtLogin: false,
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
  const [booting, setBooting] = useState(true)
  const [config, setConfig] = useState<DesktopConfig>(FALLBACK_CONFIG)
  const [cloudSettings, setCloudSettings] = useState<UserCloudSettings>({ defaultReminderIntervalMinutes: 5 })
  const soundEnabledRef = useRef(false)
  soundEnabledRef.current = config.soundEnabled
  const [user, setUser] = useState<AuthUser | null>(null)
  const [authError, setAuthError] = useState('')
  const [authLoading, setAuthLoading] = useState(false)
  const [wsConnected, setWsConnected] = useState(false)
  const [isMaximized, setIsMaximized] = useState(false)
  const [reminders, setReminders] = useState<PersistentReminder[]>([])
  const [reminderDrawerOpen, setReminderDrawerOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [activePage, setActivePage] = useState<'tasks' | 'settings'>('tasks')
  const [searchQuery, setSearchQuery] = useState('')
  const [taskOpenRequest, setTaskOpenRequest] = useState<{ id: number; taskId: string } | undefined>()
  const [createTaskNonce, setCreateTaskNonce] = useState(0)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const loadReminders = useCallback(async () => {
    try {
      const res = await chopchopClient.listPersistentReminders()
      setReminders(res.reminders)
      window.chopchopDesktop?.setActiveReminderCount(res.activeCount)
    } catch {
      // ignore transient errors
    }
  }, [])

  const loadCloudSettings = useCallback(async () => {
    try {
      const s = await chopchopClient.getCloudSettings()
      setCloudSettings(s)
      if (s.uiPreferences && !localStorage.getItem('chopchop:task-view-preferences:v1')) {
        localStorage.setItem('chopchop:task-view-preferences:v1', s.uiPreferences)
      }
      if (s.uiLayoutOrder && !localStorage.getItem('chopchop:task-layout-order:v1')) {
        localStorage.setItem('chopchop:task-layout-order:v1', s.uiLayoutOrder)
      }
      if (s.uiViewConfig && !localStorage.getItem('chopchop:task-view-config:v1')) {
        localStorage.setItem('chopchop:task-view-config:v1', s.uiViewConfig)
      }
    } catch {
      // ignore transient errors
    }
  }, [])

  const bootstrapSession = useCallback(async (url: string, token: string | null) => {
    chopchopClient.configure({ serverUrl: url, token })
    try {
      const me = await chopchopClient.getMe()
      if (me.authenticated && me.user) {
        setUser(me.user)
        setAuthError('')
        chopchopClient.connectWs()
        await Promise.all([loadReminders(), loadCloudSettings()])
      } else {
        setUser(null)
        chopchopClient.disconnectWs()
      }
    } catch (err) {
      setUser(null)
      setAuthError(err instanceof Error ? err.message : '无法连接 ChopChop 服务端。')
    } finally {
      setBooting(false)
    }
  }, [loadReminders, loadCloudSettings])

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
    const unsubWs = chopchopClient.onWsStatus(setWsConnected)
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
    const unsubNewTask = window.chopchopDesktop?.onNewTask(() => {
      setActivePage('tasks')
      setReminderDrawerOpen(false)
      setCreateTaskNonce(n => n + 1)
    })
    const unsubMax = window.chopchopDesktop?.onWindowMaximizedChanged(setIsMaximized)
    return () => {
      unsubWs()
      unsubRem()
      unsubAlert()
      unsubReconnect()
      unsubFocus?.()
      unsubOpenReminders?.()
      unsubNewTask?.()
      unsubMax?.()
    }
  }, [loadReminders])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && !e.altKey && key === 'k') {
        e.preventDefault()
        if (activePage !== 'tasks') setActivePage('tasks')
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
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

  const handleUpdateConfig = useCallback(async (patch: Partial<DesktopConfig>) => {
    let next: DesktopConfig
    if (window.chopchopDesktop) {
      next = await window.chopchopDesktop.setConfig(patch)
    } else {
      next = { ...config, ...patch }
      try { localStorage.setItem('chopchop:web-config:v1', JSON.stringify({ theme: next.theme, palette: next.palette, soundEnabled: next.soundEnabled, defaultSnoozeMinutes: next.defaultSnoozeMinutes })) } catch { /* ignore */ }
    }
    setConfig(next)
    applyAppearance(next.theme, next.palette)
  }, [config])

  const handleExchangeCode = useCallback(async (code: string) => {
    setAuthLoading(true)
    setAuthError('')
    try {
      const res = await chopchopClient.exchangeCode(code, 'ChopChop Desktop')
      await handleUpdateConfig({ deviceToken: res.token })
      chopchopClient.configure({ serverUrl: config.serverUrl, token: res.token })
      setUser(res.user)
      chopchopClient.connectWs()
      await loadReminders()
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : '登录交换失败，请重试。')
    } finally {
      setAuthLoading(false)
    }
  }, [config.serverUrl, handleUpdateConfig, loadReminders])

  useEffect(() => {
    const unsubCode = window.chopchopDesktop?.onAuthCode(code => {
      void handleExchangeCode(code)
    })
    return () => { unsubCode?.() }
  }, [handleExchangeCode])

  const handleSaveServerUrl = async (url: string) => {
    await handleUpdateConfig({ serverUrl: url, deviceToken: null })
    chopchopClient.configure({ serverUrl: url, token: null })
  }

  const handleOpenOidcLogin = async () => {
    setAuthError('')
    if (window.chopchopDesktop) {
      await window.chopchopDesktop.openLogin()
    } else {
      window.location.href = `${config.serverUrl}/auth/login?client=web`
    }
  }

  const handleLogout = async () => {
    setActivePage('tasks')
    setSearchQuery('')
    await chopchopClient.logout()
    await handleUpdateConfig({ deviceToken: null })
    window.chopchopDesktop?.setActiveReminderCount(0)
    setReminders([])
    setUser(null)
  }

  const handleUpdateCloudSettings = useCallback(async (patch: Partial<UserCloudSettings>) => {
    const updated = await chopchopClient.updateCloudSettings(patch)
    setCloudSettings(updated)
  }, [])

  const handleSyncUiPrefsToCloud = useCallback(async () => {
    await handleUpdateCloudSettings({
      uiPreferences: localStorage.getItem('chopchop:task-view-preferences:v1') || '{}',
      uiLayoutOrder: localStorage.getItem('chopchop:task-layout-order:v1') || '{}',
      uiViewConfig: localStorage.getItem('chopchop:task-view-config:v1') || '{}'
    })
  }, [handleUpdateCloudSettings])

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
      setReminders(prev)
      window.chopchopDesktop?.setActiveReminderCount(prev.filter(r => r.status === 'pending').length)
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

  const titlebar = (
    <header className="cc-titlebar" onDoubleClick={() => void window.chopchopDesktop?.toggleMaximizeWindow()}>
      <div className="cc-titlebar-left">
        <ChopChopLogo size={20} />
        <span className="cc-titlebar-name">ChopChop</span>
      </div>

      {user ? (
        <div className="cc-titlebar-center">
          <div className="cc-titlebar-search">
            <svg className="cc-search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              placeholder="搜索任务… (Ctrl+K)"
              aria-label="搜索任务"
              onChange={e => {
                setSearchQuery(e.target.value)
                if (activePage !== 'tasks') setActivePage('tasks')
              }}
              onKeyDown={e => {
                if (e.key === 'Escape' && searchQuery) {
                  e.stopPropagation()
                  setSearchQuery('')
                }
              }}
            />
            {searchQuery && (
              <button
                type="button"
                className="cc-search-clear"
                aria-label="清空搜索"
                onClick={() => setSearchQuery('')}
              >
                ✕
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="cc-titlebar-center" />
      )}

      <div className="cc-titlebar-right">
        {user && (
          <>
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
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              </svg>
              {pendingReminderCount > 0 && (
                <span className="cc-bell-badge">{pendingReminderCount > 99 ? '99+' : pendingReminderCount}</span>
              )}
            </button>
            {activePage === 'tasks' && (
              <button
                type="button"
                className="cc-bell-btn"
                aria-label={sidebarCollapsed ? '展开左侧栏' : '收起左侧栏'}
                title={sidebarCollapsed ? '展开左侧栏' : '收起左侧栏'}
                aria-expanded={!sidebarCollapsed}
                onClick={e => {
                  e.currentTarget.blur()
                  setSidebarCollapsed(v => !v)
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M9 4v16" />
                </svg>
              </button>
            )}
          </>
        )}

        {window.chopchopDesktop && (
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
        <div className="cc-login-wrap">
          <div className="cc-login-card">
            <div className="cc-login-logo-wrap"><ChopChopLogo size={52} /></div>
            <p className="cc-login-sub">正在连接 ChopChop…</p>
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
          onSaveServerUrl={handleSaveServerUrl}
          onOpenOidcLogin={handleOpenOidcLogin}
          onExchangeCode={handleExchangeCode}
        />
      </div>
    )
  }

  const displayName = user.name || user.preferredUsername || user.email || user.id
  const avatarLetter = displayName.trim().charAt(0).toUpperCase() || 'U'

  const sidebarFooter = (
    <div className="cc-sidebar-footer">
      <div className="cc-sidebar-user" title={`${displayName} · ${wsConnected ? '云端实时同步已连接' : '正在重连云端同步…'}`}>
        <span className="cc-user-avatar">{avatarLetter}</span>
        <div className="cc-sidebar-user-meta">
          <span className="cc-sidebar-username">{displayName}</span>
          <span className={`cc-sidebar-sync-text ${wsConnected ? 'online' : 'offline'}`}>
            {wsConnected ? '已同步' : '重连中…'}
          </span>
        </div>
      </div>
      <button
        type="button"
        className="cc-sidebar-settings-btn"
        aria-label="设置"
        title="设置"
        onClick={() => setActivePage('settings')}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      </button>
    </div>
  )

  return (
    <ConfirmProvider>
      <div className="cc-app-shell">
        {titlebar}

        <main className="cc-main">
          <div className="cc-page-host" hidden={activePage !== 'tasks'}>
            <TasksView
              active={activePage === 'tasks'}
              sidebarFooter={sidebarFooter}
              externalQuery={searchQuery}
              onExternalQueryChange={setSearchQuery}
              externalSidebarCollapsed={sidebarCollapsed}
              hideSidebarHeader={true}
              createRequest={createTaskNonce}
              taskOpenRequest={taskOpenRequest}
              onRequestConsumed={() => setTaskOpenRequest(undefined)}
            />
          </div>

          {activePage === 'settings' && (
            <SettingsPage
              config={config}
              cloudSettings={cloudSettings}
              user={user}
              wsConnected={wsConnected}
              onUpdateConfig={handleUpdateConfig}
              onUpdateCloudSettings={handleUpdateCloudSettings}
              onSyncUiPrefsToCloud={handleSyncUiPrefsToCloud}
              onReconnectWs={() => chopchopClient.connectWs()}
              onLogout={handleLogout}
              onBack={() => setActivePage('tasks')}
            />
          )}
        </main>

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
      </div>
    </ConfirmProvider>
  )
}
