import { app, type BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'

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
}

export class DesktopUpdater {
  private state: UpdaterState
  private initialized = false

  constructor(private readonly getWindow: () => BrowserWindow | null) {
    this.state = {
      status: 'idle',
      currentVersion: app.getVersion()
    }
  }

  getState(): UpdaterState {
    return this.state
  }

  private setState(patch: Partial<UpdaterState>) {
    this.state = { ...this.state, ...patch }
    const win = this.getWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send('updater:state', this.state)
    }
  }

  init() {
    if (this.initialized) return
    this.initialized = true

    if (!app.isPackaged) return

    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = true

    autoUpdater.on('checking-for-update', () => {
      this.setState({ status: 'checking', error: undefined })
    })
    autoUpdater.on('update-available', info => {
      this.setState({ status: 'available', availableVersion: info.version, error: undefined })
    })
    autoUpdater.on('update-not-available', () => {
      this.setState({ status: 'not-available', availableVersion: undefined, percent: undefined, error: undefined })
    })
    autoUpdater.on('download-progress', progress => {
      this.setState({ status: 'downloading', percent: Math.round(progress.percent) })
    })
    autoUpdater.on('update-downloaded', info => {
      this.setState({ status: 'downloaded', availableVersion: info.version, percent: 100, error: undefined })
    })
    autoUpdater.on('error', err => {
      this.setState({
        status: 'error',
        error: err instanceof Error ? err.message : String(err)
      })
    })

    // Silent background check shortly after launch
    setTimeout(() => {
      void this.checkForUpdates(true)
    }, 6000)
  }

  async checkForUpdates(silent = false): Promise<UpdaterState> {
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
      if (!silent) {
        this.setState({
          status: 'error',
          error: err instanceof Error ? err.message : '检查更新失败，请稍后重试。'
        })
      } else {
        this.setState({ status: 'idle', error: undefined })
      }
    }
    return this.state
  }

  async downloadUpdate(): Promise<UpdaterState> {
    if (!app.isPackaged) return this.state
    try {
      this.setState({ status: 'downloading', percent: 0, error: undefined })
      await autoUpdater.downloadUpdate()
    } catch (err) {
      this.setState({
        status: 'error',
        error: err instanceof Error ? err.message : '下载更新失败。'
      })
    }
    return this.state
  }

  quitAndInstall() {
    if (!app.isPackaged) return
    autoUpdater.quitAndInstall(false, true)
  }
}
