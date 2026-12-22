import { app, type BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'

declare const __CHOPCHOP_STORE_BUILD__: string | undefined

export type UpdaterStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'

export interface UpdaterState {
  status: UpdaterStatus
  currentVersion: string
  availableVersion?: string
  percent?: number
  error?: string
  /** True for Microsoft Store / Mac App Store builds where updates are handled exclusively by the OS store. */
  storeManaged?: boolean
}

export function isStoreDistribution(): boolean {
  const buildFlag = typeof __CHOPCHOP_STORE_BUILD__ !== 'undefined' && __CHOPCHOP_STORE_BUILD__ === '1'
  return Boolean(
    process.windowsStore ||
    process.mas ||
    process.env.CHOPCHOP_DISTRIBUTION === 'store' ||
    buildFlag
  )
}

export class DesktopUpdater {
  private state: UpdaterState
  private initialized = false
  private readonly storeManaged: boolean

  constructor(
    private readonly getWindow: () => BrowserWindow | null,
    private readonly onLog?: (level: 'INFO' | 'WARN' | 'ERROR', message: string) => void
  ) {
    this.storeManaged = isStoreDistribution()
    this.state = {
      status: 'idle',
      currentVersion: app.getVersion(),
      storeManaged: this.storeManaged
    }
  }

  getState(): UpdaterState {
    return this.state
  }

  isStoreManaged(): boolean {
    return this.storeManaged
  }

  private setState(patch: Partial<UpdaterState>) {
    this.state = { ...this.state, ...patch, storeManaged: this.storeManaged }
    const win = this.getWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send('updater:state', this.state)
    }
  }

  init() {
    if (this.initialized) return
    this.initialized = true

    if (this.storeManaged) {
      this.onLog?.('INFO', 'Auto-updater disabled: store-managed distribution')
      return
    }
    if (!app.isPackaged) return

    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = true

    autoUpdater.on('checking-for-update', () => {
      this.setState({ status: 'checking', error: undefined })
    })
    autoUpdater.on('update-available', info => {
      this.onLog?.('INFO', `Update available: v${info.version}`)
      this.setState({ status: 'available', availableVersion: info.version, error: undefined })
    })
    autoUpdater.on('update-not-available', () => {
      this.setState({ status: 'not-available', availableVersion: undefined, percent: undefined, error: undefined })
    })
    autoUpdater.on('download-progress', progress => {
      this.setState({ status: 'downloading', percent: Math.round(progress.percent) })
    })
    autoUpdater.on('update-downloaded', info => {
      this.onLog?.('INFO', `Update downloaded: v${info.version}`)
      this.setState({ status: 'downloaded', availableVersion: info.version, percent: 100, error: undefined })
    })
    autoUpdater.on('error', err => {
      const message = err instanceof Error ? err.message : String(err)
      this.onLog?.('ERROR', `Auto-updater error: ${message}`)
      this.setState({
        status: 'error',
        error: message
      })
    })

    // Silent background check shortly after launch
    setTimeout(() => {
      void this.checkForUpdates(true)
    }, 6000)
  }

  async checkForUpdates(silent = false): Promise<UpdaterState> {
    if (this.storeManaged) return this.state
    if (!app.isPackaged) {
      if (!silent) {
        this.setState({
          status: 'not-available',
          error: undefined
        })
      }
      return this.state
    }
    try {
      this.setState({ status: 'checking', error: undefined })
      await autoUpdater.checkForUpdates()
    } catch (err) {
      const message = err instanceof Error ? err.message : '检查更新失败，请稍后重试。'
      this.onLog?.('WARN', `Check for updates failed: ${message}`)
      if (!silent) {
        this.setState({
          status: 'error',
          error: message
        })
      } else {
        this.setState({ status: 'idle', error: undefined })
      }
    }
    return this.state
  }

  async downloadUpdate(): Promise<UpdaterState> {
    if (this.storeManaged || !app.isPackaged) return this.state
    try {
      this.setState({ status: 'downloading', percent: 0, error: undefined })
      await autoUpdater.downloadUpdate()
    } catch (err) {
      const message = err instanceof Error ? err.message : '下载更新失败。'
      this.onLog?.('ERROR', `Download update failed: ${message}`)
      this.setState({
        status: 'error',
        error: message
      })
    }
    return this.state
  }

  quitAndInstall() {
    if (this.storeManaged || !app.isPackaged) return
    autoUpdater.quitAndInstall(false, true)
  }
}
