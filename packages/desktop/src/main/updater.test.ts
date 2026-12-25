import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockState = await vi.hoisted(async () => {
  const { EventEmitter } = await import('node:events')
  return {
    isPackaged: true,
    version: '1.0.0',
    autoUpdater: Object.assign(new EventEmitter(), {
      autoDownload: true,
      autoInstallOnAppQuit: true,
      allowPrerelease: true,
      allowDowngrade: true,
      checkForUpdates: vi.fn<() => Promise<unknown>>(),
      downloadUpdate: vi.fn<() => Promise<unknown>>(),
      quitAndInstall: vi.fn()
    })
  }
})

vi.mock('electron', () => ({
  app: {
    get isPackaged() {
      return mockState.isPackaged
    },
    getVersion: () => mockState.version
  }
}))

vi.mock('electron-updater', () => ({
  autoUpdater: mockState.autoUpdater
}))

import { DesktopUpdater, classifyUpdaterError, sanitizeUpdaterLog } from './updater'

describe('updater error sanitization & classification', () => {
  it('strips HTTP headers and set-cookie values from diagnostics logs', () => {
    const raw =
      '404 "method: GET url: https://github.com/cone387/chopchop/releases.atom\\n\\nPlease double check..." Headers: { "cache-control": "no-cache", "set-cookie": [ "_gh_sess=SECRET_COOKIE_VALUE" ] }'
    const sanitized = sanitizeUpdaterLog(new Error(raw))
    expect(sanitized).not.toContain('Headers:')
    expect(sanitized).not.toContain('SECRET_COOKIE_VALUE')
    expect(sanitized).not.toContain('set-cookie')
  })

  it('classifies 404 during check as unpublished with clean user-facing message', () => {
    const err = new Error('HttpError: 404 Not Found\nHeaders: { "set-cookie": ["_gh_sess=abc"] }')
    const result = classifyUpdaterError(err, 'check')
    expect(result.status).toBe('unpublished')
    expect(result.message).toContain('更新通道')
    expect(result.message).not.toContain('Headers')
    expect(result.message).not.toContain('_gh_sess')
  })

  it('classifies 404 during download as error instead of unpublished', () => {
    const result = classifyUpdaterError(new Error('HttpError: 404 Not Found'), 'download')
    expect(result.status).toBe('error')
    expect(result.message).toContain('下载更新失败')
  })

  it('classifies sha512/checksum failures and network errors cleanly', () => {
    expect(classifyUpdaterError(new Error('sha512 checksum mismatch'), 'download')).toEqual({
      status: 'error',
      message: '更新包完整性校验失败，已中止安装，请稍后重试。'
    })
    expect(classifyUpdaterError(new Error('net::ERR_INTERNET_DISCONNECTED'), 'check')).toEqual({
      status: 'error',
      message: '无法连接更新服务器，请检查网络后重试。'
    })
  })
})

describe('DesktopUpdater lifecycle & deduplication', () => {
  beforeEach(() => {
    mockState.isPackaged = true
    mockState.autoUpdater.removeAllListeners()
    mockState.autoUpdater.checkForUpdates.mockReset()
    mockState.autoUpdater.downloadUpdate.mockReset()
    mockState.autoUpdater.quitAndInstall.mockReset()
  })

  it('configures safe defaults, suppresses error UI during silent checks, and deduplicates concurrent checks', async () => {
    const logs: Array<{ level: string; msg: string }> = []
    const states: string[] = []
    const updater = new DesktopUpdater(
      () => null,
      (level, msg) => logs.push({ level, msg }),
      state => states.push(state.status)
    )
    updater.init()
    expect(mockState.autoUpdater.autoDownload).toBe(false)
    expect(mockState.autoUpdater.autoInstallOnAppQuit).toBe(false)
    expect(mockState.autoUpdater.allowPrerelease).toBe(false)
    expect(mockState.autoUpdater.allowDowngrade).toBe(false)

    // Silent check error should not leave updater in 'error' state
    mockState.autoUpdater.checkForUpdates.mockImplementationOnce(async () => {
      const err = new Error('HttpError: 404\nHeaders: { "set-cookie": ["secret=1"] }')
      mockState.autoUpdater.emit('error', err)
      throw err
    })
    const silentRes = await updater.checkForUpdates(true)
    expect(silentRes.status).toBe('idle')
    expect(logs.some(l => l.msg.includes('secret=1'))).toBe(false)

    // Manual check 404 surfaces clean 'unpublished' state without raw headers
    let resolveCheck!: () => void
    mockState.autoUpdater.checkForUpdates.mockImplementationOnce(
      () => new Promise<void>((resolve, reject) => {
        resolveCheck = () => {
          const err = new Error('HttpError: 404\nHeaders: { "set-cookie": ["secret=2"] }')
          mockState.autoUpdater.emit('error', err)
          reject(err)
        }
      })
    )
    const p1 = updater.checkForUpdates(false)
    const p2 = updater.checkForUpdates(false)
    expect(mockState.autoUpdater.checkForUpdates).toHaveBeenCalledTimes(2)
    resolveCheck()
    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1.status).toBe('unpublished')
    expect(r2.status).toBe('unpublished')
    expect(r1.error).not.toContain('secret=2')

    updater.dispose()
  })
})
