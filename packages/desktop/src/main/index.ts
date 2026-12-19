import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, Notification, screen, shell, Tray } from 'electron'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { TrayFlasher } from './tray-flasher'
import { DesktopUpdater } from './updater'

export type PaletteMode = 'default' | 'red' | 'blue' | 'green' | 'orange' | 'pink'

export interface WindowBounds {
  width: number
  height: number
  x?: number
  y?: number
  maximized?: boolean
}

export interface DesktopShortcuts {
  toggleWindow: string
  newTask: string
}

export interface DesktopConfig {
  serverUrl: string
  deviceToken: string | null
  theme: 'light' | 'dark' | 'system'
  palette: PaletteMode
  notificationsEnabled: boolean
  trayFlashEnabled: boolean
  soundEnabled: boolean
  closeToTray: boolean
  launchAtLogin: boolean
  defaultSnoozeMinutes: number
  shortcuts: DesktopShortcuts
  windowBounds?: WindowBounds
}

const DEFAULT_SHORTCUTS: DesktopShortcuts = {
  toggleWindow: process.platform === 'win32' ? 'Alt+C' : 'CommandOrControl+Shift+T',
  newTask: process.platform === 'win32' ? 'Alt+N' : 'CommandOrControl+Shift+N'
}

const DEFAULT_CONFIG: DesktopConfig = {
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
  shortcuts: DEFAULT_SHORTCUTS
}

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let flasher: TrayFlasher | null = null
const updater = new DesktopUpdater(() => mainWindow)
let isQuitting = false
let pendingAuthCode: string | null = null
let loopbackAuthServer: Server | null = null
let activeReminderCount = 0

function startLoopbackAuthServer(): Promise<number> {
  if (loopbackAuthServer) {
    try { loopbackAuthServer.close() } catch { /* ignore */ }
    loopbackAuthServer = null
  }
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const code = url.searchParams.get('code')
      if (url.pathname === '/callback' && code) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>ChopChop 登录成功</title><style>body{font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#111318;color:#f3f4f6}.card{background:#1b1f27;padding:32px;border-radius:16px;text-align:center;max-width:380px}h2{margin:0 0 8px}p{margin:0;color:#9ca3af;font-size:14px}</style></head><body><div class="card"><h2>登录成功</h2><p>已自动登录 ChopChop 桌面端，可以关闭此标签页。</p></div><script>setTimeout(()=>window.close(),1200)</script></body></html>`)
        server.close()
        loopbackAuthServer = null
        showMainWindow()
        mainWindow?.webContents.send('auth:code', code)
      } else {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Missing auth code')
      }
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind loopback auth server'))
        return
      }
      loopbackAuthServer = server
      resolve(addr.port)
    })
  })
}

const configPath = () => join(app.getPath('userData'), 'chopchop-config.json')

function loadDesktopConfig(): DesktopConfig {
  try {
    const file = configPath()
    if (!existsSync(file)) return { ...DEFAULT_CONFIG }
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<DesktopConfig>
    return {
      serverUrl: typeof parsed.serverUrl === 'string' && parsed.serverUrl.trim()
        ? parsed.serverUrl.trim().replace(/\/+$/, '')
        : DEFAULT_CONFIG.serverUrl,
      deviceToken: typeof parsed.deviceToken === 'string' && parsed.deviceToken.trim() ? parsed.deviceToken : null,
      theme: parsed.theme === 'light' || parsed.theme === 'dark' ? parsed.theme : 'system',
      palette: parsed.palette === 'red' || parsed.palette === 'blue' || parsed.palette === 'green' || parsed.palette === 'orange' || parsed.palette === 'pink' ? parsed.palette : 'default',
      notificationsEnabled: typeof parsed.notificationsEnabled === 'boolean' ? parsed.notificationsEnabled : false,
      trayFlashEnabled: typeof parsed.trayFlashEnabled === 'boolean' ? parsed.trayFlashEnabled : true,
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : false,
      closeToTray: typeof parsed.closeToTray === 'boolean' ? parsed.closeToTray : true,
      launchAtLogin: typeof parsed.launchAtLogin === 'boolean' ? parsed.launchAtLogin : false,
      defaultSnoozeMinutes: typeof parsed.defaultSnoozeMinutes === 'number' && parsed.defaultSnoozeMinutes >= 1 ? parsed.defaultSnoozeMinutes : 15,
      shortcuts: {
        toggleWindow: typeof parsed.shortcuts?.toggleWindow === 'string' && parsed.shortcuts.toggleWindow.trim()
          ? parsed.shortcuts.toggleWindow.trim()
          : DEFAULT_SHORTCUTS.toggleWindow,
        newTask: typeof parsed.shortcuts?.newTask === 'string' && parsed.shortcuts.newTask.trim()
          ? parsed.shortcuts.newTask.trim()
          : DEFAULT_SHORTCUTS.newTask
      },
      ...(parsed.windowBounds && typeof parsed.windowBounds.width === 'number' && typeof parsed.windowBounds.height === 'number'
        ? { windowBounds: parsed.windowBounds }
        : {})
    }
  } catch {
    return { ...DEFAULT_CONFIG }
  }
}

function registerGlobalShortcuts(shortcuts: DesktopShortcuts) {
  globalShortcut.unregisterAll()
  if (shortcuts.toggleWindow) {
    try {
      globalShortcut.register(shortcuts.toggleWindow, () => {
        if (mainWindow?.isVisible() && mainWindow.isFocused()) {
          mainWindow.hide()
        } else {
          showMainWindow()
        }
      })
    } catch { /* ignore invalid accelerator */ }
  }
  if (shortcuts.newTask && shortcuts.newTask !== shortcuts.toggleWindow) {
    try {
      globalShortcut.register(shortcuts.newTask, () => {
        showMainWindow()
        mainWindow?.webContents.send('desktop:new-task')
      })
    } catch { /* ignore invalid accelerator */ }
  }
}

function saveDesktopConfig(patch: Partial<DesktopConfig>): DesktopConfig {
  const prev = loadDesktopConfig()
  const next: DesktopConfig = {
    ...prev,
    ...patch,
    shortcuts: patch.shortcuts ? { ...prev.shortcuts, ...patch.shortcuts } : prev.shortcuts
  }
  if (next.serverUrl) next.serverUrl = next.serverUrl.trim().replace(/\/+$/, '')
  mkdirSync(app.getPath('userData'), { recursive: true })
  writeFileSync(configPath(), JSON.stringify(next, null, 2), 'utf8')
  if (typeof patch.launchAtLogin === 'boolean' && app.isPackaged) {
    try { app.setLoginItemSettings({ openAtLogin: patch.launchAtLogin }) } catch { /* ignore */ }
  }
  if (patch.trayFlashEnabled === false) {
    flasher?.stop()
  }
  if (patch.shortcuts) {
    registerGlobalShortcuts(next.shortcuts)
  }
  return next
}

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
  const blank = nativeImage.createFromPath(resolveResource('tray-alert.png')).resize({ width: 16, height: 16 })
  return { normal, blank }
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

function handleDeepLink(urlStr: string) {
  try {
    const parsed = new URL(urlStr)
    if (parsed.protocol !== 'chopchop:') return
    const code = parsed.searchParams.get('code')
    if (code) {
      pendingAuthCode = code
      if (mainWindow && !mainWindow.isDestroyed()) {
        showMainWindow()
        mainWindow.webContents.send('auth:code', code)
        pendingAuthCode = null
      }
    }
  } catch {
    // Ignore malformed URLs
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

function createWindow() {
  Menu.setApplicationMenu(null)
  const initial = resolveInitialBounds(loadDesktopConfig().windowBounds)
  mainWindow = new BrowserWindow({
    width: initial.width,
    height: initial.height,
    ...(initial.x !== undefined && initial.y !== undefined ? { x: initial.x, y: initial.y } : {}),
    minWidth: 375,
    minHeight: 560,
    title: 'ChopChop',
    icon: resolveResource(process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    frame: false,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  if (initial.maximized) {
    mainWindow.maximize()
  }

  let saveBoundsTimer: ReturnType<typeof setTimeout> | null = null
  const persistBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    const maximized = mainWindow.isMaximized()
    const bounds = maximized ? mainWindow.getNormalBounds() : mainWindow.getBounds()
    saveDesktopConfig({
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
    saveBoundsTimer = setTimeout(persistBounds, 300)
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
    if (pendingAuthCode) {
      mainWindow?.webContents.send('auth:code', pendingAuthCode)
      pendingAuthCode = null
    }
  })

  mainWindow.on('close', event => {
    const cfg = loadDesktopConfig()
    if (!isQuitting && cfg.closeToTray) {
      event.preventDefault()
      mainWindow?.hide()
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function setupTray() {
  const icons = createTrayIcons()
  tray = new Tray(icons.normal)
  tray.setToolTip('ChopChop')
  flasher = new TrayFlasher({
    showNormal: () => tray?.setImage(icons.normal),
    showBlank: () => tray?.setImage(icons.blank),
    intervalMs: 550
  })

  const menu = Menu.buildFromTemplate([
    { label: '打开 ChopChop', click: () => showMainWindow() },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        isQuitting = true
        flasher?.dispose()
        app.quit()
      }
    }
  ])
  tray.setContextMenu(menu)
  tray.on('click', () => {
    showMainWindow()
    if (activeReminderCount > 0) {
      mainWindow?.webContents.send('desktop:open-reminders')
    }
  })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.setAsDefaultProtocolClient('chopchop')

  app.on('second-instance', (_event, argv) => {
    const deepLink = argv.find(arg => arg.startsWith('chopchop://'))
    if (deepLink) handleDeepLink(deepLink)
    showMainWindow()
  })

  app.on('open-url', (event, url) => {
    event.preventDefault()
    handleDeepLink(url)
  })

  app.whenReady().then(() => {
    const bootLink = process.argv.find(arg => arg.startsWith('chopchop://'))
    if (bootLink) handleDeepLink(bootLink)

    ipcMain.handle('config:get', () => loadDesktopConfig())
    ipcMain.handle('config:set', (_event, patch: Partial<DesktopConfig>) => saveDesktopConfig(patch))
    ipcMain.handle('window:minimize', () => { mainWindow?.minimize() })
    ipcMain.handle('window:toggleMaximize', () => {
      if (!mainWindow) return false
      if (mainWindow.isMaximized()) mainWindow.unmaximize()
      else mainWindow.maximize()
      return mainWindow.isMaximized()
    })
    ipcMain.handle('window:close', () => { mainWindow?.close() })
    ipcMain.handle('window:isMaximized', () => mainWindow?.isMaximized() ?? false)

    ipcMain.handle('auth:openLogin', async () => {
      const cfg = loadDesktopConfig()
      const port = await startLoopbackAuthServer()
      await shell.openExternal(`${cfg.serverUrl}/auth/login?client=desktop&desktop_port=${port}`)
      return { ok: true }
    })

    ipcMain.on('reminders:setActiveCount', (_event, count: number) => {
      const cfg = loadDesktopConfig()
      const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0
      activeReminderCount = n
      if (n > 0) {
        if (cfg.trayFlashEnabled) flasher?.start()
        else flasher?.stop()
        tray?.setToolTip(`ChopChop · ${n} 条待处理持续提醒`)
      } else {
        flasher?.stop()
        tray?.setToolTip('ChopChop')
      }
    })

    let lastOsNotifyAt = 0
    ipcMain.on('reminders:notify', (_event, payload: { title: string; body: string; taskId?: string }) => {
      const cfg = loadDesktopConfig()
      if (!cfg.notificationsEnabled || !Notification.isSupported()) return
      const now = Date.now()
      if (now - lastOsNotifyAt < 3000) return
      lastOsNotifyAt = now
      try {
        const notification = new Notification({
          title: payload.title || 'ChopChop 任务提醒',
          body: payload.body
        })
        notification.on('click', () => showMainWindow(payload.taskId))
        notification.show()
      } catch {
        // Ignore OS notification errors
      }
    })

    ipcMain.handle('backup:saveFile', async (_event, content: string) => {
      const result = await dialog.showSaveDialog({
        title: '导出 ChopChop 任务备份',
        defaultPath: `chopchop-backup-${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: 'JSON 备份文件', extensions: ['json'] }]
      })
      if (result.canceled || !result.filePath) return null
      writeFileSync(result.filePath, content, 'utf8')
      return result.filePath
    })

    ipcMain.handle('backup:openFile', async () => {
      const result = await dialog.showOpenDialog({
        title: '选择 ChouYu / ChopChop 任务备份',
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
      isQuitting = true
      updater.quitAndInstall()
    })

    setupTray()
    createWindow()
    registerGlobalShortcuts(loadDesktopConfig().shortcuts)
    updater.init()
  })

  app.on('will-quit', () => {
    globalShortcut.unregisterAll()
    flasher?.dispose()
  })

  app.on('before-quit', () => {
    isQuitting = true
  })
}
