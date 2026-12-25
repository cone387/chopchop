import { app, type BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'

declare const __CHOPCHOP_STORE_BUILD__: string | undefined

const INITIAL_CHECK_DELAY_MS = 15_000
const PERIODIC_CHECK_INTERVAL_MS = 30 * 60_000

export type UpdaterStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'unpublished'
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

/** Strips HTTP headers, cookies, tokens, and multiline dumps before writing diagnostics logs. */
export function sanitizeUpdaterLog(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '')
  const withoutHeaders = raw.replace(/\s*Headers:\s*\{[\s\S]*$/i, '')
  const withoutCookies = withoutHeaders
    .replace(/set-cookie["']?\s*[:=]\s*[^\n}]+/gi, 'set-cookie=[REDACTED]')
    .replace(/(authorization|token)["']?\s*[:=]\s*[^\s,}"']+/gi, '$1=[REDACTED]')
  return withoutCookies.replace(/\s+/g, ' ').trim().slice(0, 300) || 'Unknown updater error'
}

/** Maps raw electron-updater / HttpError exceptions into safe, user-facing status & copy. */
export function classifyUpdaterError(
  err: unknown,
  phase: 'check' | 'download'
): { status: 'unpublished' | 'error'; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? '')
  const lower = raw.toLowerCase()

  const isNotFound =
    /\b404\b/.test(raw) ||
    lower.includes('err_updater_latest_version_not_found') ||
    lower.includes('nosuchkey') ||
    lower.includes('cannot find latest')

  if (phase === 'check' && isNotFound) {
    return {
      status: 'unpublished',
      message: '更新通道暂未发布对应版本，请稍后再试或前往官网下载最新版。'
    }
  }

  if (
    lower.includes('sha512') ||
    lower.includes('checksum') ||
    lower.includes('integrity') ||
    lower.includes('code signature') ||
    lower.includes('signature')
  ) {
    return {
      status: 'error',
      message: '更新包完整性校验失败，已中止安装，请稍后重试。'
    }
  }

  if (
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('eai_again') ||
    lower.includes('err_internet_disconnected') ||
    lower.includes('err_network') ||
    lower.includes('err_connection') ||
    lower.includes('err_timed_out') ||
    lower.includes('socket hang up') ||
    /\b50[0234]\b/.test(raw)
  ) {
    return {
      status: 'error',
      message: '无法连接更新服务器，请检查网络后重试。'
    }
  }

  return {
    status: 'error',
    message: phase === 'download' ? '下载更新失败，请稍后重试。' : '检查更新失败，请稍后重试。'
  }
}

export class DesktopUpdater {
  private state: UpdaterState
  private initialized = false
  private readonly storeManaged: boolean
  private initialTimer: ReturnType<typeof setTimeout> | null = null
  private periodicTimer: ReturnType<typeof setInterval> | null = null
  private checkPromise: Promise<UpdaterState> | null = null
  private downloadPromise: Promise<UpdaterState> | null = null
  private activePhase: 'check' | 'download' = 'check'
  private activeCheckSilent = false

  constructor(
    private readonly getWindow: () => BrowserWindow | null,
    private readonly onLog?: (level: 'INFO' | 'WARN' | 'ERROR', message: string) => void,
    private readonly onStateChange?: (state: UpdaterState) => void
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
    this.onStateChange?.(this.state)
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
    autoUpdater.autoInstallOnAppQuit = false
    autoUpdater.allowPrerelease = false
    autoUpdater.allowDowngrade = false

    autoUpdater.on('checking-for-update', () => {
      if (!this.activeCheckSilent) {
        this.setState({ status: 'checking', error: undefined })
      }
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
      const safeLog = sanitizeUpdaterLog(err)
      if (this.activePhase === 'check' && this.activeCheckSilent) {
        this.onLog?.('WARN', `Silent update check failed: ${safeLog}`)
        return
      }
      const classified = classifyUpdaterError(err, this.activePhase)
      this.onLog?.('ERROR', `Auto-updater error (${this.activePhase}): ${safeLog}`)
      this.setState({
        status: classified.status,
        error: classified.message
      })
    })

    // Silent background check shortly after launch, then every 30 minutes
    this.initialTimer = setTimeout(() => {
      this.initialTimer = null
      void this.checkForUpdates(true)
    }, INITIAL_CHECK_DELAY_MS)
    this.initialTimer.unref()

    this.periodicTimer = setInterval(() => {
      void this.checkForUpdates(true)
    }, PERIODIC_CHECK_INTERVAL_MS)
    this.periodicTimer.unref()
  }

  onResume() {
    if (!this.initialized || this.storeManaged || !app.isPackaged) return
    void this.checkForUpdates(true)
  }

  dispose() {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer)
      this.initialTimer = null
    }
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer)
      this.periodicTimer = null
    }
  }

  async checkForUpdates(silent = false): Promise<UpdaterState> {
    if (this.storeManaged) return this.state
    if (this.state.status === 'downloaded' || this.state.status === 'downloading') {
      return this.state
    }
    if (!app.isPackaged) {
      if (!silent) {
        this.setState({
          status: 'not-available',
          error: undefined
        })
      }
      return this.state
    }
    if (this.checkPromise) {
      if (!silent && this.activeCheckSilent) {
        this.activeCheckSilent = false
        this.setState({ status: 'checking', error: undefined })
      }
      return this.checkPromise
    }

    this.activePhase = 'check'
    this.activeCheckSilent = silent
    if (!silent) {
      this.setState({ status: 'checking', error: undefined })
    }

    this.checkPromise = (async () => {
      try {
        await autoUpdater.checkForUpdates()
      } catch (err) {
        const safeLog = sanitizeUpdaterLog(err)
        const classified = classifyUpdaterError(err, 'check')
        this.onLog?.('WARN', `Check for updates failed: ${safeLog}`)
        if (!this.activeCheckSilent) {
          this.setState({
            status: classified.status,
            error: classified.message
          })
        } else if (this.state.status === 'checking') {
          this.setState({ status: 'idle', error: undefined })
        }
      } finally {
        this.checkPromise = null
        this.activeCheckSilent = false
      }
      return this.state
    })()

    return this.checkPromise
  }

  async downloadUpdate(): Promise<UpdaterState> {
    if (this.storeManaged || !app.isPackaged) return this.state
    if (this.state.status === 'downloaded') return this.state
    if (this.downloadPromise) return this.downloadPromise

    this.activePhase = 'download'
    this.activeCheckSilent = false
    this.setState({ status: 'downloading', percent: 0, error: undefined })

    this.downloadPromise = (async () => {
      try {
        await autoUpdater.downloadUpdate()
      } catch (err) {
        const safeLog = sanitizeUpdaterLog(err)
        const classified = classifyUpdaterError(err, 'download')
        this.onLog?.('ERROR', `Download update failed: ${safeLog}`)
        this.setState({
          status: classified.status,
          error: classified.message
        })
      } finally {
        this.downloadPromise = null
      }
      return this.state
    })()

    return this.downloadPromise
  }

  quitAndInstall() {
    if (this.storeManaged || !app.isPackaged) return
    autoUpdater.quitAndInstall(true, true)
  }
}
