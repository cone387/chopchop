import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, Notification, powerMonitor, safeStorage, screen, session, shell, Tray } from 'electron'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { TrayFlasher } from './tray-flasher'
import { DesktopUpdater } from './updater'
import { DiagnosticsLog } from './diagnostics'
import { NotificationBatcher, type ReminderNotificationPayload } from './notification-batcher'
import {
  parseStoredConfig,
  sanitizeConfigPatch,
  type DesktopConfig,
  type DesktopShortcuts,
  type WindowBounds
} from './config'

export type { DesktopConfig, DesktopShortcuts, PaletteMode, WindowBounds } from './config'

export interface DesktopShortcutStatus {
  toggleWindow: boolean
  newTask: boolean
}

const APP_USER_MODEL_ID = 'top.cone387.chopchop'
const LOGIN_TIMEOUT_MS = 10 * 60 * 1000
const SAFETY_BACKUPS_TO_KEEP = 10

if (process.platform === 'win32') {
  app.setAppUserModelId(APP_USER_MODEL_ID)
}

const diagnostics = new DiagnosticsLog()
diagnostics.info(`Starting ChopChop desktop v${app.getVersion()} (${process.platform}/${process.arch})`)

process.on('uncaughtException', err => {
  diagnostics.error(`Uncaught exception: ${err.stack || err.message}`)
})
process.on('unhandledRejection', reason => {
  diagnostics.error(`Unhandled rejection: ${reason instanceof Error ? reason.stack || reason.message : String(reason)}`)
})

let lastShortcutStatus: DesktopShortcutStatus = {
  toggleWindow: true,
  newTask: true
}

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let flasher: TrayFlasher | null = null
const updater = new DesktopUpdater(
  () => mainWindow,
  (level, msg) => diagnostics.record(level, msg),
  () => {
    rebuildTrayMenu()
    syncTrayState()
  }
)
let isQuitting = false
let pendingAuthCode: string | null = null
let loopbackAuthServer: Server | null = null
let loopbackTimeout: ReturnType<typeof setTimeout> | null = null
/** Login started from this app is in progress until this timestamp; auth codes arriving outside it are ignored. */
let loginPendingUntil = 0
let activeReminderCount = 0
let overdueTaskCount = 0
let unplannedTaskCount = 0
let trayFlashMode: 'none' | 'urgent' | 'unplanned' = 'none'
let trayMutedUntil = 0
let trayMuteTimer: ReturnType<typeof setTimeout> | null = null
let cachedConfig: DesktopConfig | null = null

// ---------------------------------------------------------------------------
// Config persistence (device token encrypted with the OS keychain via safeStorage)
// ---------------------------------------------------------------------------

const configPath = () => join(app.getPath('userData'), 'chopchop-config.json')

function canEncrypt(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

function decryptToken(enc: unknown): string | null {
  if (typeof enc !== 'string' || !enc) return null
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'))
  } catch {
    return null
  }
}

function loadDesktopConfig(): DesktopConfig {
  if (cachedConfig) return cachedConfig
  let parsed: Record<string, unknown> = {}
  let needsMigration = false
  try {
    const file = configPath()
    if (existsSync(file)) parsed = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  } catch {
    parsed = {}
  }
  const encToken = decryptToken(parsed.deviceTokenEnc)
  if (encToken) {
    parsed.deviceToken = encToken
  } else if (typeof parsed.deviceToken === 'string' && parsed.deviceToken && canEncrypt()) {
    // Legacy plaintext token on disk: re-save encrypted.
    needsMigration = true
  }
  cachedConfig = parseStoredConfig(parsed, process.platform)
  if (needsMigration) persistConfig(cachedConfig)
  return cachedConfig
}

function persistConfig(config: DesktopConfig) {
  const { deviceToken, ...rest } = config
  const onDisk: Record<string, unknown> = { ...rest }
  if (deviceToken) {
    if (canEncrypt()) onDisk.deviceTokenEnc = safeStorage.encryptString(deviceToken).toString('base64')
    else onDisk.deviceToken = deviceToken // No keychain available (e.g. some Linux setups): best effort.
  }
  const dir = app.getPath('userData')
  mkdirSync(dir, { recursive: true })
  const file = configPath()
  const tmp = `${file}.tmp`
  // Write-then-rename so a crash mid-write never corrupts the config (and silently logs the user out).
  writeFileSync(tmp, JSON.stringify(onDisk, null, 2), { encoding: 'utf8', mode: 0o600 })
  renameSync(tmp, file)
}

function registerGlobalShortcuts(shortcuts: DesktopShortcuts): DesktopShortcutStatus {
  globalShortcut.unregisterAll()
  const status: DesktopShortcutStatus = {
    toggleWindow: false,
    newTask: false
  }
  if (shortcuts.toggleWindow) {
    try {
      status.toggleWindow = globalShortcut.register(shortcuts.toggleWindow, () => {
        if (mainWindow?.isVisible() && mainWindow.isFocused()) {
          mainWindow.hide()
        } else {
          showMainWindow()
        }
      })
    } catch {
      status.toggleWindow = false
    }
  }
  if (shortcuts.newTask && shortcuts.newTask !== shortcuts.toggleWindow) {
    try {
      status.newTask = globalShortcut.register(shortcuts.newTask, () => {
        showMainWindow()
        mainWindow?.webContents.send('desktop:new-task')
      })
    } catch {
      status.newTask = false
    }
  }
  lastShortcutStatus = status
  return status
}

/** Applies an already-validated patch. With `strict`, a failed disk write is reported to the caller. */
function applyConfigPatch(patch: Partial<DesktopConfig>, strict = false): DesktopConfig {
  const prev = loadDesktopConfig()
  const next: DesktopConfig = {
    ...prev,
    ...patch,
    shortcuts: patch.shortcuts ? { ...prev.shortcuts, ...patch.shortcuts } : prev.shortcuts
  }
  cachedConfig = next
  let persistError: unknown = null
  try {
    persistConfig(next)
  } catch (err) {
    // Disk full / permission problem: keep the in-memory config so the session continues working.
    persistError = err
    diagnostics.error(`Failed to persist desktop config: ${err instanceof Error ? err.message : String(err)}`)
  }
  if (typeof patch.launchAtLogin === 'boolean' && app.isPackaged) {
    try {
      app.setLoginItemSettings({ openAtLogin: patch.launchAtLogin })
    } catch (err) {
      diagnostics.warn(`setLoginItemSettings failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  if (patch.deviceToken === null && prev.deviceToken !== null) {
    activeReminderCount = 0
    overdueTaskCount = 0
    unplannedTaskCount = 0
    syncTrayState()
  } else if (patch.trayFlashEnabled !== undefined) {
    syncTrayState()
  }
  if (patch.shortcuts) {
    registerGlobalShortcuts(next.shortcuts)
  }
  if (strict && persistError) {
    throw new Error(`设置已生效，但无法写入磁盘，重启后可能丢失：${persistError instanceof Error ? persistError.message : String(persistError)}`)
  }
  return next
}

// ---------------------------------------------------------------------------
// Login (system browser + loopback redirect, protected by a one-time state value)
// ---------------------------------------------------------------------------

function stopLoopbackAuthServer() {
  if (loopbackTimeout) {
    clearTimeout(loopbackTimeout)
    loopbackTimeout = null
  }
  if (loopbackAuthServer) {
    try { loopbackAuthServer.close() } catch { /* ignore */ }
    loopbackAuthServer = null
  }
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && timingSafeEqual(ab, bb)
}

/**
 * Stores the code and pings the renderer, which pulls it via `auth:takePendingCode`. Pull-based delivery means a code
 * is never lost if it arrives while the renderer is still loading/reloading.
 */
function deliverAuthCode(code: string) {
  loginPendingUntil = 0
  pendingAuthCode = code
  showMainWindow()
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('auth:code-available')
  }
}

const LOGIN_PAGE_STYLE = 'body{font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#111318;color:#f3f4f6}.card{background:#1b1f27;padding:32px;border-radius:16px;text-align:center;max-width:380px}h2{margin:0 0 8px}p{margin:0;color:#9ca3af;font-size:14px}'

function loginPage(title: string, message: string, autoClose: boolean): string {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>ChopChop ${title}</title><style>${LOGIN_PAGE_STYLE}</style></head><body><div class="card"><h2>${title}</h2><p>${message}</p></div>${autoClose ? '<script>setTimeout(()=>window.close(),1200)</script>' : ''}</body></html>`
}

function startLoopbackAuthServer(expectedState: string): Promise<number> {
  stopLoopbackAuthServer()
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      if (url.pathname !== '/callback') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Not found')
        return
      }
      const code = url.searchParams.get('code')
      const state = url.searchParams.get('state') ?? ''
      if (!code || !safeEqual(state, expectedState)) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(loginPage('登录校验失败', '登录请求无效或已过期，请回到 ChopChop 重新点击登录。', false))
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(loginPage('登录成功', '已自动登录 ChopChop 桌面端，可以关闭此标签页。', true))
      stopLoopbackAuthServer()
      deliverAuthCode(code)
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind loopback auth server'))
        return
      }
      loopbackAuthServer = server
      // Don't leave a listener around forever if the user abandons the browser login.
      loopbackTimeout = setTimeout(stopLoopbackAuthServer, LOGIN_TIMEOUT_MS)
      resolve(addr.port)
    })
  })
}

function handleDeepLink(urlStr: string) {
  try {
    const parsed = new URL(urlStr)
    if (parsed.protocol !== 'chopchop:') return
    const code = parsed.searchParams.get('code')
    if (!code) return
    // Only accept auth codes while a login we started is pending, so a random web page can't
    // silently sign the user into someone else's account via a crafted chopchop:// link.
    if (Date.now() > loginPendingUntil) return
    stopLoopbackAuthServer()
    deliverAuthCode(code)
  } catch {
    // Ignore malformed URLs
  }
}

// ---------------------------------------------------------------------------
// Windows, tray, notifications
// ---------------------------------------------------------------------------

function resolveResource(filename: string): string {
  const candidates = [
    join(__dirname, '../../resources', filename),
    join(process.resourcesPath || '', filename),
    join(app.getAppPath(), 'resources', filename)
  ]
  for (const p of candidates) {
    if (existsSync(p)) return p
  }
  return candidates[0]
}

function createTrayIcons() {
  const normal = nativeImage.createFromPath(resolveResource('tray-normal.png')).resize({ width: 16, height: 16 })
  const alert = nativeImage.createFromPath(resolveResource('tray-alert.png')).resize({ width: 16, height: 16 })
  const blank = nativeImage.createFromBitmap(Buffer.alloc(16 * 16 * 4, 0), { width: 16, height: 16 })
  return { normal, alert, blank }
}

function showMainWindow(focusTaskId?: string) {
  if (!mainWindow) {
    createWindow()
  }
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
  if (focusTaskId) {
    mainWindow.webContents.send('desktop:focus-task', focusTaskId)
  }
}

function resolveInitialBounds(saved?: WindowBounds): { width: number; height: number; x?: number; y?: number; maximized: boolean } {
  const width = saved && Number.isFinite(saved.width) && saved.width >= 375 ? Math.round(saved.width) : 1180
  const height = saved && Number.isFinite(saved.height) && saved.height >= 560 ? Math.round(saved.height) : 780
  let x: number | undefined
  let y: number | undefined
  if (saved && typeof saved.x === 'number' && Number.isFinite(saved.x) && typeof saved.y === 'number' && Number.isFinite(saved.y)) {
    const visible = screen.getAllDisplays().some(d => {
      const b = d.workArea
      return saved.x! + width > b.x + 60 && saved.x! < b.x + b.width - 60 && saved.y! + 60 > b.y && saved.y! < b.y + b.height - 60
    })
    if (visible) {
      x = Math.round(saved.x)
      y = Math.round(saved.y)
    }
  }
  return { width, height, x, y, maximized: Boolean(saved?.maximized) }
}

function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

/** True if `target` is the app's own renderer page (dev server or packaged file). */
function isAppUrl(target: string): boolean {
  try {
    const t = new URL(target)
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl) return t.origin === new URL(devUrl).origin
    return t.protocol === 'file:'
  } catch {
    return false
  }
}

function hardenWebContents(win: BrowserWindow) {
  const contents = win.webContents
  // Links with target=_blank / window.open: open http(s) in the system browser, never inside the app.
  contents.setWindowOpenHandler(({ url }) => {
    if (isHttpUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  // Never let the app window itself navigate away to a remote page.
  contents.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) return
    event.preventDefault()
    if (isHttpUrl(url)) void shell.openExternal(url)
  })
  contents.on('will-attach-webview', event => event.preventDefault())
}

function isSafeExternalUrl(value: string): boolean {
  try {
    const u = new URL(value)
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:'
  } catch {
    return false
  }
}

function setupApplicationMenu() {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null)
    return
  }
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about', label: '关于 ChopChop' },
        { type: 'separator' },
        { role: 'services', label: '服务' },
        { type: 'separator' },
        { role: 'hide', label: '隐藏 ChopChop' },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '显示全部' },
        { type: 'separator' },
        {
          label: '退出 ChopChop',
          accelerator: 'Command+Q',
          click: () => {
            isQuitting = true
            flasher?.dispose()
            app.quit()
          }
        }
      ]
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '拷贝' },
        { role: 'paste', label: '粘贴' },
        { role: 'pasteAndMatchStyle', label: '粘贴并匹配样式' },
        { role: 'delete', label: '删除' },
        { role: 'selectAll', label: '全选' }
      ]
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        { role: 'close', label: '关闭窗口' },
        { type: 'separator' },
        { role: 'front', label: '前置全部窗口' }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function createWindow() {
  setupApplicationMenu()
  const initial = resolveInitialBounds(loadDesktopConfig().windowBounds)
  const isMac = process.platform === 'darwin'
  mainWindow = new BrowserWindow({
    width: initial.width,
    height: initial.height,
    ...(initial.x !== undefined && initial.y !== undefined ? { x: initial.x, y: initial.y } : {}),
    minWidth: 375,
    minHeight: 560,
    title: 'ChopChop',
    icon: resolveResource(process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    ...(isMac
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 14, y: 12 } }
      : { frame: false, autoHideMenuBar: true }),
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false
    }
  })
  hardenWebContents(mainWindow)

  if (initial.maximized) {
    mainWindow.maximize()
  }

  let saveBoundsTimer: ReturnType<typeof setTimeout> | null = null
  const persistBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    const maximized = mainWindow.isMaximized()
    const bounds = maximized ? mainWindow.getNormalBounds() : mainWindow.getBounds()
    applyConfigPatch({
      windowBounds: {
        width: bounds.width,
        height: bounds.height,
        x: bounds.x,
        y: bounds.y,
        maximized
      }
    })
  }
  const schedulePersistBounds = () => {
    if (saveBoundsTimer) clearTimeout(saveBoundsTimer)
    saveBoundsTimer = setTimeout(persistBounds, 500)
  }

  mainWindow.on('resize', schedulePersistBounds)
  mainWindow.on('move', schedulePersistBounds)
  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', true)
    schedulePersistBounds()
  })
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', false)
    schedulePersistBounds()
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return
    diagnostics.error(`Renderer process gone: reason=${details.reason} exitCode=${details.exitCode}`)
    // Renderer crashed: reload instead of leaving the user with a blank window.
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload()
    }, 500)
  })

  mainWindow.on('close', event => {
    if (!isQuitting && loadDesktopConfig().closeToTray) {
      event.preventDefault()
      mainWindow?.hide()
    }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function formatMuteClock(ts: number): string {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function isTrayMuted(now = Date.now()): boolean {
  return trayMutedUntil > now
}

function clearTrayMute() {
  trayMutedUntil = 0
  if (trayMuteTimer) {
    clearTimeout(trayMuteTimer)
    trayMuteTimer = null
  }
  rebuildTrayMenu()
  syncTrayState()
}

function muteTrayForMs(durationMs: number) {
  const until = Date.now() + durationMs
  trayMutedUntil = until
  if (trayMuteTimer) clearTimeout(trayMuteTimer)
  trayMuteTimer = setTimeout(() => {
    trayMutedUntil = 0
    trayMuteTimer = null
    rebuildTrayMenu()
    syncTrayState()
  }, Math.max(1000, until - Date.now()))
  rebuildTrayMenu()
  syncTrayState()
}

function muteTrayUntilTomorrow() {
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  tomorrow.setHours(0, 0, 0, 0)
  muteTrayForMs(Math.max(60_000, tomorrow.getTime() - Date.now()))
}

function syncTrayState() {
  const cfg = loadDesktopConfig()
  const now = Date.now()
  if (trayMutedUntil > 0 && trayMutedUntil <= now) {
    trayMutedUntil = 0
    rebuildTrayMenu()
  }

  const nextMode: 'none' | 'urgent' | 'unplanned' =
    activeReminderCount > 0 || overdueTaskCount > 0
      ? 'urgent'
      : unplannedTaskCount > 0
        ? 'unplanned'
        : 'none'
  trayFlashMode = nextMode

  const muted = isTrayMuted(now)
  if (!cfg.trayFlashEnabled || muted || nextMode === 'none') {
    flasher?.stop()
  } else {
    if (flasher?.running) flasher.refresh()
    else flasher?.start()
  }

  const parts: string[] = []
  const uState = updater.getState()
  if (uState.status === 'downloaded' && uState.availableVersion) {
    parts.push(`v${uState.availableVersion} 更新已就绪`)
  }
  if (activeReminderCount > 0) parts.push(`${activeReminderCount} 条持续提醒`)
  if (overdueTaskCount > 0) parts.push(`${overdueTaskCount} 项逾期`)
  if (unplannedTaskCount > 0) parts.push(`${unplannedTaskCount} 项待规划`)
  const muteSuffix = muted ? `（已静音至 ${formatMuteClock(trayMutedUntil)}）` : ''
  const tip = parts.length > 0 ? `ChopChop · ${parts.join(' · ')}${muteSuffix}` : `ChopChop${muteSuffix}`
  tray?.setToolTip(tip)
}

function rebuildTrayMenu() {
  if (!tray) return
  const muted = isTrayMuted()
  const uState = updater.getState()
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(!uState.storeManaged && uState.status === 'downloaded' && uState.availableVersion
      ? [
          {
            label: `重启以更新 (v${uState.availableVersion})`,
            click: () => {
              isQuitting = true
              updater.quitAndInstall()
            }
          },
          { type: 'separator' as const }
        ]
      : []),
    { label: '打开 ChopChop', click: () => showMainWindow() },
    {
      label: '新建任务',
      click: () => {
        showMainWindow()
        mainWindow?.webContents.send('desktop:new-task')
      }
    },
    { type: 'separator' },
    ...(muted
      ? [
          {
            label: `已静音至 ${formatMuteClock(trayMutedUntil)}（点击恢复闪烁）`,
            click: () => clearTrayMute()
          }
        ]
      : []),
    {
      label: '静音托盘闪烁',
      submenu: [
        { label: '暂停 15 分钟', click: () => muteTrayForMs(15 * 60_000) },
        { label: '暂停 30 分钟', click: () => muteTrayForMs(30 * 60_000) },
        { label: '暂停 1 小时', click: () => muteTrayForMs(60 * 60_000) },
        { label: '暂停 2 小时', click: () => muteTrayForMs(2 * 60 * 60_000) },
        { type: 'separator' },
        { label: '今天不再闪烁', click: () => muteTrayUntilTomorrow() },
        ...(muted
          ? [{ type: 'separator' as const }, { label: '立即恢复闪烁', click: () => clearTrayMute() }]
          : [])
      ]
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        isQuitting = true
        if (trayMuteTimer) clearTimeout(trayMuteTimer)
        flasher?.dispose()
        app.quit()
      }
    }
  ]
  tray.setContextMenu(Menu.buildFromTemplate(template))
}

function setupTray() {
  const icons = createTrayIcons()
  tray = new Tray(icons.normal)
  tray.setToolTip('ChopChop')
  flasher = new TrayFlasher({
    showNormal: () => tray?.setImage(icons.normal),
    showActive: () => tray?.setImage(trayFlashMode === 'unplanned' ? icons.alert : icons.normal),
    showBlank: () => tray?.setImage(icons.blank),
    intervalMs: 550
  })

  rebuildTrayMenu()
  tray.on('click', () => {
    showMainWindow()
    if (activeReminderCount > 0) {
      mainWindow?.webContents.send('desktop:open-reminders')
    } else if (overdueTaskCount > 0) {
      mainWindow?.webContents.send('desktop:open-view', 'overdue')
    } else if (unplannedTaskCount > 0) {
      mainWindow?.webContents.send('desktop:open-view', 'unplanned')
    }
  })
}

const notificationBatcher = new NotificationBatcher({
  windowMs: 3000,
  show: item => {
    if (!Notification.isSupported()) return
    try {
      const notification = new Notification({ title: item.title, body: item.body })
      notification.on('click', () => {
        if (item.summary || !item.taskId) {
          showMainWindow()
          mainWindow?.webContents.send('desktop:open-reminders')
        } else {
          showMainWindow(item.taskId)
        }
      })
      notification.show()
    } catch {
      // Ignore OS notification errors (e.g. notifications disabled at OS level)
    }
  }
})

function sanitizeNotificationPayload(payload: unknown): ReminderNotificationPayload | null {
  if (!payload || typeof payload !== 'object') return null
  const p = payload as Record<string, unknown>
  const body = typeof p.body === 'string' ? p.body.slice(0, 500) : ''
  if (!body) return null
  return {
    title: typeof p.title === 'string' && p.title ? p.title.slice(0, 120) : 'ChopChop 任务提醒',
    body,
    ...(typeof p.taskId === 'string' && p.taskId.length <= 200 ? { taskId: p.taskId } : {})
  }
}

function saveSafetyBackup(content: string): string {
  const dir = join(app.getPath('userData'), 'backups')
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const file = join(dir, `chopchop-before-restore-${stamp}.json`)
  writeFileSync(file, content, 'utf8')
  // Keep only the newest few automatic backups.
  try {
    const old = readdirSync(dir)
      .filter(name => name.startsWith('chopchop-before-restore-') && name.endsWith('.json'))
      .sort()
      .reverse()
      .slice(SAFETY_BACKUPS_TO_KEEP)
    for (const name of old) unlinkSync(join(dir, name))
  } catch { /* ignore cleanup errors */ }
  return file
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------

const gotLock = process.mas ? true : app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  if (!process.mas) {
    app.setAsDefaultProtocolClient('chopchop')
  }

  app.on('second-instance', (_event, argv) => {
    const deepLink = argv.find(arg => arg.startsWith('chopchop://'))
    if (deepLink) handleDeepLink(deepLink)
    showMainWindow()
  })

  app.on('open-url', (event, url) => {
    event.preventDefault()
    handleDeepLink(url)
  })

  app.on('activate', () => {
    showMainWindow()
  })

  // Defense in depth for any webContents that might ever be created.
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', event => event.preventDefault())
  })

  app.whenReady().then(() => {
    // The renderer needs no browser permissions except notifications/clipboard writes.
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(permission === 'notifications' || permission === 'clipboard-sanitized-write')
    })

    const bootLink = process.argv.find(arg => arg.startsWith('chopchop://'))
    if (bootLink) handleDeepLink(bootLink)

    ipcMain.handle('config:get', () => loadDesktopConfig())
    ipcMain.handle('config:set', (_event, patch: unknown) => applyConfigPatch(sanitizeConfigPatch(patch, loadDesktopConfig()), true))
    ipcMain.handle('shortcuts:status', () => lastShortcutStatus)
    ipcMain.handle('window:minimize', () => { mainWindow?.minimize() })
    ipcMain.handle('window:toggleMaximize', () => {
      if (!mainWindow) return false
      if (mainWindow.isMaximized()) mainWindow.unmaximize()
      else mainWindow.maximize()
      return mainWindow.isMaximized()
    })
    ipcMain.handle('window:close', () => { mainWindow?.close() })
    ipcMain.handle('window:isMaximized', () => mainWindow?.isMaximized() ?? false)

    ipcMain.handle('auth:takePendingCode', () => {
      const code = pendingAuthCode
      pendingAuthCode = null
      return code
    })

    ipcMain.handle('auth:openLogin', async () => {
      const cfg = loadDesktopConfig()
      loginPendingUntil = Date.now() + LOGIN_TIMEOUT_MS
      const loginUrl = new URL(`${cfg.serverUrl}/auth/login`)
      loginUrl.searchParams.set('client', 'desktop')
      if (!process.mas) {
        const state = randomBytes(24).toString('base64url')
        const port = await startLoopbackAuthServer(state)
        loginUrl.searchParams.set('desktop_port', String(port))
        loginUrl.searchParams.set('desktop_state', state)
      }
      await shell.openExternal(loginUrl.toString())
      return { ok: true }
    })

    ipcMain.on('reminders:setActiveCount', (_event, count: unknown) => {
      const n = typeof count === 'number' && Number.isFinite(count) && count > 0 ? Math.floor(count) : 0
      activeReminderCount = n
      syncTrayState()
    })

    ipcMain.on('tray:setTaskCounts', (_event, payload: unknown) => {
      if (!payload || typeof payload !== 'object') return
      const obj = payload as { overdueCount?: unknown; unplannedCount?: unknown }
      overdueTaskCount =
        typeof obj.overdueCount === 'number' && Number.isFinite(obj.overdueCount) && obj.overdueCount > 0
          ? Math.floor(obj.overdueCount)
          : 0
      unplannedTaskCount =
        typeof obj.unplannedCount === 'number' && Number.isFinite(obj.unplannedCount) && obj.unplannedCount > 0
          ? Math.floor(obj.unplannedCount)
          : 0
      syncTrayState()
    })

    ipcMain.on('reminders:notify', (_event, payload: unknown) => {
      if (!loadDesktopConfig().notificationsEnabled) return
      const clean = sanitizeNotificationPayload(payload)
      if (clean) notificationBatcher.push(clean)
    })

    ipcMain.handle('backup:saveFile', async (_event, content: unknown) => {
      if (typeof content !== 'string') return null
      const result = await dialog.showSaveDialog({
        title: '导出 ChopChop 任务备份',
        defaultPath: `chopchop-backup-${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: 'JSON 备份文件', extensions: ['json'] }]
      })
      if (result.canceled || !result.filePath) return null
      writeFileSync(result.filePath, content, 'utf8')
      return result.filePath
    })

    ipcMain.handle('backup:saveSafety', (_event, content: unknown) => {
      if (typeof content !== 'string' || !content) throw new Error('备份内容为空。')
      return saveSafetyBackup(content)
    })

    ipcMain.handle('backup:showFolder', (_event, filePath: unknown) => {
      if (typeof filePath !== 'string') return
      const backupsDir = join(app.getPath('userData'), 'backups')
      if (filePath.startsWith(backupsDir)) shell.showItemInFolder(filePath)
    })

    ipcMain.handle('backup:openFile', async () => {
      const result = await dialog.showOpenDialog({
        title: '选择 ChopChop 任务备份',
        properties: ['openFile'],
        filters: [{ name: 'JSON 备份文件', extensions: ['json'] }]
      })
      if (result.canceled || !result.filePaths[0]) return null
      return readFileSync(result.filePaths[0], 'utf8')
    })

    ipcMain.handle('updater:getState', () => updater.getState())
    ipcMain.handle('updater:check', () => updater.checkForUpdates(false))
    ipcMain.handle('updater:download', () => updater.downloadUpdate())
    ipcMain.handle('updater:install', () => {
      if (updater.isStoreManaged()) return
      isQuitting = true
      updater.quitAndInstall()
    })

    ipcMain.handle('app:getInfo', () => ({
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      storeManaged: updater.isStoreManaged(),
      distribution: updater.isStoreManaged() ? 'store' : 'direct'
    }))

    ipcMain.handle('app:openExternal', async (_event, url: unknown) => {
      if (typeof url !== 'string' || !isSafeExternalUrl(url)) {
        throw new Error('不支持打开该链接地址。')
      }
      await shell.openExternal(url)
      return { ok: true }
    })

    ipcMain.handle('diagnostics:export', async (_event, extra: unknown) => {
      const cfg = loadDesktopConfig()
      const meta = {
        appVersion: app.getVersion(),
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node,
        platform: process.platform,
        arch: process.arch,
        packaged: app.isPackaged,
        distribution: updater.isStoreManaged() ? 'store' : 'direct',
        serverUrl: cfg.serverUrl,
        hasDeviceToken: Boolean(cfg.deviceToken),
        notificationsSupported: Notification.isSupported(),
        shortcutStatus: lastShortcutStatus,
        activeReminderCount
      }
      const extraRecord = extra && typeof extra === 'object' && !Array.isArray(extra)
        ? (extra as Record<string, unknown>)
        : undefined
      const content = diagnostics.formatReport(meta, extraRecord)
      const result = await dialog.showSaveDialog({
        title: '导出 ChopChop 诊断日志',
        defaultPath: `chopchop-diagnostics-${new Date().toISOString().slice(0, 10)}.log`,
        filters: [{ name: '诊断日志', extensions: ['log', 'txt'] }]
      })
      if (result.canceled || !result.filePath) return null
      writeFileSync(result.filePath, content, 'utf8')
      return result.filePath
    })

    // After sleep / screen unlock the WebSocket is usually dead: tell the renderer to reconnect immediately
    // so persistent reminders keep flowing, and check for desktop updates on system resume.
    const notifyResume = () => {
      mainWindow?.webContents.send('desktop:resume')
      updater.onResume()
    }
    powerMonitor.on('resume', notifyResume)
    powerMonitor.on('unlock-screen', notifyResume)

    setupTray()
    createWindow()
    registerGlobalShortcuts(loadDesktopConfig().shortcuts)
    updater.init()
  })

  app.on('will-quit', () => {
    globalShortcut.unregisterAll()
    updater.dispose()
    flasher?.dispose()
    notificationBatcher.flush()
    stopLoopbackAuthServer()
  })

  app.on('before-quit', () => {
    isQuitting = true
  })
}
