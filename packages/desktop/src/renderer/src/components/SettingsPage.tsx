import { useEffect, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { AuthUser, UserCloudSettings } from '@chopchop/shared'
import type { DesktopConfig, DesktopShortcutStatus, PaletteMode, UpdaterState } from '../../../preload/index.d'
import ChopChopLogo from './ChopChopLogo'
import { useConfirm } from './common/ConfirmProvider'
import ThemedSelect from './common/ThemedSelect'
import { applyTaskUiSettings, readTaskUiSettings } from './Tasks/taskUiStorage'
import { chopchopClient, type NetworkState } from '../api/client'
import {
  isCompletionSoundEnabled,
  playGentleReminderChime,
  playTaskCompleteSound,
  setCompletionSoundEnabled
} from '../utils/sound'
import { getEventTransitionOrigin, type TransitionOrigin } from '../utils/themeTransition'
import { IS_MAC } from '../utils/platform'

export type SettingsTab = 'appearance' | 'reminders' | 'desktop' | 'data' | 'account' | 'about'

interface Props {
  initialTab?: SettingsTab
  config: DesktopConfig
  cloudSettings: UserCloudSettings
  user: AuthUser
  isGuestMode?: boolean
  wsConnected: boolean
  networkState: NetworkState
  updaterState: UpdaterState | null
  onUpdateConfig(patch: Partial<DesktopConfig>, origin?: TransitionOrigin): Promise<void>
  onUpdateCloudSettings(patch: Partial<UserCloudSettings>): Promise<void>
  onSyncUiPrefsToCloud(): Promise<void>
  onReconnectWs(): void
  onLogout(): Promise<void>
  onDeleteAccount?(): Promise<void>
  onSwitchToCloudLogin?(): void
  onBack(): void
}

const TABS: { id: SettingsTab; label: string; desc: string }[] = [
  { id: 'appearance', label: '外观与显示', desc: '深浅色主题与强调色板' },
  { id: 'reminders', label: '持续提醒', desc: '系统通知、托盘闪烁与默认延后' },
  { id: 'desktop', label: '桌面端行为', desc: '关闭窗口、开机自启与快捷键' },
  { id: 'data', label: '数据与备份', desc: '导出与恢复本地 JSON 备份' },
  { id: 'account', label: '账号与同步', desc: '账号信息与云端实时同步' },
  { id: 'about', label: '关于 ChopChop', desc: '版本与品牌标识' }
]

const CODE_TO_ACCEL_KEY: Record<string, string> = {
  Space: 'Space',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown'
}

function keyEventToAccelerator(e: ReactKeyboardEvent): { accelerator?: string; error?: string } | null {
  if (e.key === 'Control' || e.key === 'Shift' || e.key === 'Alt' || e.key === 'Meta') {
    return null
  }
  let mainKey = ''
  if (/^Key[A-Z]$/.test(e.code)) mainKey = e.code.slice(3)
  else if (/^Digit[0-9]$/.test(e.code)) mainKey = e.code.slice(5)
  else if (/^F([1-9]|1[0-2])$/.test(e.code)) mainKey = e.code
  else if (CODE_TO_ACCEL_KEY[e.code]) mainKey = CODE_TO_ACCEL_KEY[e.code]
  else return { error: '暂不支持该按键，请使用字母、数字或功能键。' }

  const isFunctionKey = /^F([1-9]|1[0-2])$/.test(mainKey)
  const mods: string[] = []
  if (e.ctrlKey) mods.push('Ctrl')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  if (e.metaKey) mods.push('Super')

  if (mods.length === 0 && !isFunctionKey) {
    return { error: '请至少搭配 Ctrl、Alt 或 Shift 等修饰键。' }
  }
  if (mods.length === 1 && mods[0] === 'Shift' && !isFunctionKey) {
    return { error: '不能仅使用 Shift，请搭配 Ctrl 或 Alt。' }
  }
  return { accelerator: [...mods, mainKey].join('+') }
}

const PALETTES: { id: PaletteMode; label: string; swatch: string }[] = [
  { id: 'red', label: 'ChopChop 红', swatch: '#d6282f' },
  { id: 'default', label: '经典蓝', swatch: '#0a74da' },
  { id: 'blue', label: '钴蓝', swatch: '#2563eb' },
  { id: 'green', label: '翠绿', swatch: '#15803d' },
  { id: 'orange', label: '暖橙', swatch: '#c2410c' },
  { id: 'pink', label: '樱粉', swatch: '#d6336c' },
  { id: 'purple', label: '暮光紫', swatch: '#6c5ce7' }
]

function formatAcceleratorLabel(accel: string): string {
  if (!accel) return '未设置'
  if (!IS_MAC) return accel
  return accel
    .replace(/CommandOrControl/gi, '⌘')
    .replace(/Super/gi, '⌘')
    .replace(/Shift/gi, '⇧')
    .replace(/Alt/gi, '⌥')
    .replace(/Ctrl/gi, '⌃')
}

export default function SettingsPage({
  initialTab = 'appearance',
  config,
  cloudSettings,
  user,
  isGuestMode = false,
  wsConnected,
  networkState,
  updaterState,
  onUpdateConfig,
  onUpdateCloudSettings,
  onSyncUiPrefsToCloud,
  onReconnectWs,
  onLogout,
  onDeleteAccount,
  onSwitchToCloudLogin,
  onBack
}: Props) {
  const confirm = useConfirm()
  const [tab, setTab] = useState<SettingsTab>(initialTab)
  useEffect(() => {
    setTab(initialTab)
  }, [initialTab])
  const [backupNotice, setBackupNotice] = useState('')
  const [backupError, setBackupError] = useState('')
  const [backupBusy, setBackupBusy] = useState(false)
  const [restoredSafetyPath, setRestoredSafetyPath] = useState<string | null>(null)
  const [diagNotice, setDiagNotice] = useState('')
  const [deletingAccount, setDeletingAccount] = useState(false)
  const [accountError, setAccountError] = useState('')
  const [recordingField, setRecordingField] = useState<'toggleWindow' | 'newTask' | null>(null)
  const [shortcutStatus, setShortcutStatus] = useState<DesktopShortcutStatus>({ toggleWindow: true, newTask: true })
  const [shortcutMessage, setShortcutMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [completionSoundOn, setCompletionSoundOn] = useState(() => isCompletionSoundEnabled())

  useEffect(() => {
    if (tab !== 'desktop' || !window.chopchopDesktop?.getShortcutStatus) return
    void window.chopchopDesktop.getShortcutStatus().then(setShortcutStatus).catch(() => {})
  }, [tab])

  const applyShortcuts = async (next: { toggleWindow: string; newTask: string }) => {
    await onUpdateConfig({ shortcuts: next })
    const status = await window.chopchopDesktop?.getShortcutStatus().catch(() => null)
    if (status) {
      setShortcutStatus(status)
      if (!status.toggleWindow || !status.newTask) {
        setShortcutMessage({ tone: 'error', text: '部分快捷键已被系统或其他应用占用，请更换组合键。' })
      } else {
        setShortcutMessage({ tone: 'ok', text: '快捷键已保存并生效。' })
      }
    } else {
      setShortcutMessage({ tone: 'ok', text: '快捷键已保存。' })
    }
  }

  const handleShortcutKeyDown = (field: 'toggleWindow' | 'newTask', e: ReactKeyboardEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') {
      setRecordingField(null)
      setShortcutMessage(null)
      return
    }
    const parsed = keyEventToAccelerator(e)
    if (!parsed) return
    if (parsed.error || !parsed.accelerator) {
      setShortcutMessage({ tone: 'error', text: parsed.error || '无效的快捷键组合。' })
      return
    }
    const otherField = field === 'toggleWindow' ? 'newTask' : 'toggleWindow'
    if (parsed.accelerator.toLowerCase() === config.shortcuts[otherField].toLowerCase()) {
      setShortcutMessage({ tone: 'error', text: '两个全局快捷键不能重复，请更换组合键。' })
      return
    }
    setRecordingField(null)
    void applyShortcuts({ ...config.shortcuts, [field]: parsed.accelerator })
  }

  const displayName = user.name || user.preferredUsername || user.email || user.id
  const avatarLetter = displayName.trim().charAt(0).toUpperCase() || 'U'
  const isMacAppStore = Boolean(updaterState?.storeManaged && IS_MAC)

  const handleExportBackup = async () => {
    setBackupBusy(true)
    setBackupNotice('')
    setBackupError('')
    setRestoredSafetyPath(null)
    try {
      const ok = await window.electronAPI.tasks.exportBackup(readTaskUiSettings())
      if (ok) setBackupNotice('备份已导出为 JSON 文件。')
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : '导出备份失败。')
    } finally {
      setBackupBusy(false)
    }
  }

  const handleImportBackup = async () => {
    setBackupBusy(true)
    setBackupNotice('')
    setBackupError('')
    setRestoredSafetyPath(null)
    try {
      const preview = await window.electronAPI.tasks.selectBackup()
      if (!preview) return
      const safetyWhere = window.chopchopDesktop ? '本机的 ChopChop 数据目录' : '浏览器的下载目录'
      const confirmed = await confirm({
        title: '确认恢复任务备份',
        message: `该备份包含 ${preview.taskCount} 项任务、${preview.projectCount} 个清单与 ${preview.trashCount} 条回收站记录（导出于 ${new Date(preview.createdAt).toLocaleString()}）。\n\n继续操作将替换当前全部任务数据。恢复前会自动备份现有数据到${safetyWhere}；若自动备份失败，恢复将被取消。是否继续？`,
        confirmLabel: '确认恢复备份',
        tone: 'primary'
      })
      if (!confirmed) return
      const result = await window.electronAPI.tasks.restoreBackup(preview.token, readTaskUiSettings())
      try {
        applyTaskUiSettings(result.settings)
      } catch {
        // Ignore non-fatal UI settings write failure
      }
      setRestoredSafetyPath(result.safetyBackupPath)
      setBackupNotice(`已成功恢复 ${preview.taskCount} 条任务、${preview.projectCount} 个清单。恢复前的数据已自动保存。`)
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : '导入备份失败。')
    } finally {
      setBackupBusy(false)
    }
  }

  const openLegalDoc = (path: '/legal/terms' | '/legal/privacy') => {
    const target = `${chopchopClient.getServerUrl()}${path}`
    if (window.chopchopDesktop?.openExternal) {
      void window.chopchopDesktop.openExternal(target)
    } else {
      window.open(target, '_blank', 'noopener,noreferrer')
    }
  }

  const handleExportDiagnostics = async () => {
    if (!window.chopchopDesktop?.exportDiagnostics) return
    setDiagNotice('')
    try {
      const saved = await window.chopchopDesktop.exportDiagnostics({
        isGuestMode,
        wsConnected,
        networkState,
        serverUrl: chopchopClient.getServerUrl()
      })
      if (saved) setDiagNotice(`诊断日志已导出：${saved}`)
    } catch (err) {
      setDiagNotice(`导出失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const handleDeleteAccount = async () => {
    if (!onDeleteAccount || deletingAccount) return
    setAccountError('')
    const first = await confirm({
      title: '永久注销账号并删除全部云端数据？',
      message: '此操作将永久删除你在 ChopChop 云端的全部任务、清单、分组、自定义视图、提醒记录、推送设备与登录凭证，且无法恢复。建议先在「数据与备份」中导出 JSON 备份。',
      confirmLabel: '继续注销',
      tone: 'danger'
    })
    if (!first) return
    const second = await confirm({
      title: '最后确认：无法撤销',
      message: `确认永久清空账号「${displayName}」在服务器上的全部数据？删除后将立即退出登录。`,
      confirmLabel: '确认永久删除',
      tone: 'danger'
    })
    if (!second) return
    setDeletingAccount(true)
    try {
      await onDeleteAccount()
    } catch (err) {
      setAccountError(err instanceof Error ? err.message : '注销账号失败，请稍后重试。')
    } finally {
      setDeletingAccount(false)
    }
  }

  return (
    <div className="cc-settings-page">
      <aside className="cc-settings-nav" aria-label="设置分类">
        <div className="cc-settings-nav-head">
          <button type="button" className="cc-back-btn" onClick={onBack}>
            ← 返回任务
          </button>
          <h2>设置</h2>
        </div>

        <ul className="cc-settings-nav-list" role="list">
          {TABS.map(item => (
            <li key={item.id}>
              <button
                type="button"
                className="cc-settings-nav-item"
                aria-current={tab === item.id ? 'page' : undefined}
                onClick={() => setTab(item.id)}
              >
                <span className="cc-settings-nav-title">{item.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className="cc-settings-content" aria-label="设置详情">
        <div className="cc-settings-inner">
          {tab === 'appearance' && (
            <>
              <header className="cc-settings-page-head">
                <h1>外观与显示</h1>
                <p>调整 ChopChop 的明暗主题与界面强调色，品牌图标始终保留 ChopChop 标志红。</p>
              </header>

              <div className="cc-setting-card">
                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">主题模式</div>
                    <div className="cc-setting-desc">可跟随操作系统自动切换，或固定为浅色 / 深色。</div>
                  </div>
                  <div className="cc-theme-segment">
                    {([
                      { id: 'system', label: '跟随系统' },
                      { id: 'light', label: '浅色' },
                      { id: 'dark', label: '深色' }
                    ] as const).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`cc-theme-opt ${config.theme === opt.id ? 'active' : ''}`}
                        onClick={e => void onUpdateConfig({ theme: opt.id }, getEventTransitionOrigin(e))}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">界面强调色</div>
                    <div className="cc-setting-desc">用于选中态、主按钮与交互高亮，打造专属视觉风格。</div>
                  </div>
                  <div className="cc-palette-list">
                    {PALETTES.map(p => (
                      <button
                        key={p.id}
                        type="button"
                        className={`cc-palette-chip ${config.palette === p.id ? 'active' : ''}`}
                        onClick={e => void onUpdateConfig({ palette: p.id }, getEventTransitionOrigin(e))}
                      >
                        <span className="cc-palette-swatch" style={{ background: p.swatch }} />
                        <span>{p.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">列表顶部快速添加输入框</div>
                    <div className="cc-setting-desc">在列表视图顶部展示轻量输入框，输入标题后按回车即可快速新建任务。</div>
                  </div>
                  <label className="cc-switch">
                    <input
                      type="checkbox"
                      aria-label="列表顶部快速添加输入框"
                      checked={config.quickAddEnabled}
                      onChange={e => void onUpdateConfig({ quickAddEnabled: e.target.checked })}
                    />
                    <span className="cc-switch-track" />
                  </label>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">直接展示默认清单（隐藏默认分组层级）</div>
                    <div className="cc-setting-desc">开启后在左侧栏直接平铺默认分组下的清单，减少一层折叠；关闭后显示默认分组文件夹，方便在其中新建或管理子清单。</div>
                  </div>
                  <label className="cc-switch">
                    <input
                      type="checkbox"
                      aria-label="直接展示默认清单（隐藏默认分组层级）"
                      checked={config.flattenDefaultGroup}
                      onChange={e => void onUpdateConfig({ flattenDefaultGroup: e.target.checked })}
                    />
                    <span className="cc-switch-track" />
                  </label>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">任务完成音效</div>
                    <div className="cc-setting-desc">完成任务、取消完成、勾选子项或清空今日待办时播放轻脆的交互提示音。</div>
                  </div>
                  <div className="cc-setting-control-group">
                    <button type="button" className="cc-top-btn" onClick={() => playTaskCompleteSound(true)}>
                      试听
                    </button>
                    <label className="cc-switch">
                      <input
                        type="checkbox"
                        aria-label="任务完成音效"
                        checked={completionSoundOn}
                        onChange={e => {
                          const next = e.target.checked
                          setCompletionSoundOn(next)
                          setCompletionSoundEnabled(next)
                          if (next) playTaskCompleteSound(true)
                        }}
                      />
                      <span className="cc-switch-track" />
                    </label>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === 'reminders' && (
            <>
              <header className="cc-settings-page-head">
                <h1>持续提醒</h1>
                <p>到期未处理的任务会由云端统一调度持续提醒，在任意一端处理后全端同步停止。</p>
              </header>

              <div className="cc-setting-card">
                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">推送到系统通知中心</div>
                    <div className="cc-setting-desc">开启后会在系统通知中心弹出提醒；关闭则仅使用应用内提醒与托盘闪烁。</div>
                  </div>
                  <label className="cc-switch">
                    <input
                      type="checkbox"
                      aria-label="推送到系统通知中心"
                      checked={config.notificationsEnabled}
                      onChange={e => void onUpdateConfig({ notificationsEnabled: e.target.checked })}
                    />
                    <span className="cc-switch-track" />
                  </label>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">托盘图标持续闪烁</div>
                    <div className="cc-setting-desc">存在待处理持续提醒时，系统托盘图标将在红/琥珀色之间持续闪烁。</div>
                  </div>
                  <label className="cc-switch">
                    <input
                      type="checkbox"
                      aria-label="托盘图标持续闪烁"
                      checked={config.trayFlashEnabled}
                      onChange={e => void onUpdateConfig({ trayFlashEnabled: e.target.checked })}
                    />
                    <span className="cc-switch-track" />
                  </label>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">柔和提醒音效</div>
                    <div className="cc-setting-desc">提醒触发时播放一声克制的双音提示音（默认关闭）。</div>
                  </div>
                  <div className="cc-setting-control-group">
                    <button type="button" className="cc-top-btn" onClick={() => playGentleReminderChime()}>
                      试听
                    </button>
                    <label className="cc-switch">
                      <input
                        type="checkbox"
                        aria-label="柔和提醒音效"
                        checked={config.soundEnabled}
                        onChange={e => void onUpdateConfig({ soundEnabled: e.target.checked })}
                      />
                      <span className="cc-switch-track" />
                    </label>
                  </div>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">云端默认持续提醒间隔</div>
                    <div className="cc-setting-desc">新到期的提醒未处理时，每隔多久在所有端再次提醒（云端生效，单条提醒可在抽屉内单独调整）。</div>
                  </div>
                  <ThemedSelect
                    className="cc-setting-select"
                    ariaLabel="云端默认持续提醒间隔"
                    value={String(cloudSettings.defaultReminderIntervalMinutes)}
                    options={[
                      { value: '3', label: '每 3 分钟' },
                      { value: '5', label: '每 5 分钟' },
                      { value: '10', label: '每 10 分钟' },
                      { value: '15', label: '每 15 分钟' },
                      { value: '30', label: '每 30 分钟' },
                      { value: '60', label: '每 1 小时' }
                    ]}
                    onChange={val => void onUpdateCloudSettings({ defaultReminderIntervalMinutes: Number(val) })}
                  />
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">快捷延后默认时长</div>
                    <div className="cc-setting-desc">提醒抽屉中快捷延后按钮的默认时长。</div>
                  </div>
                  <ThemedSelect
                    className="cc-setting-select"
                    ariaLabel="快捷延后默认时长"
                    value={String(config.defaultSnoozeMinutes)}
                    options={[
                      { value: '5', label: '5 分钟' },
                      { value: '15', label: '15 分钟' },
                      { value: '30', label: '30 分钟' },
                      { value: '60', label: '1 小时' }
                    ]}
                    onChange={val => void onUpdateConfig({ defaultSnoozeMinutes: Number(val) })}
                  />
                </div>
              </div>

              <div className="cc-setting-card">
                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">{isMacAppStore ? '多端推送通道（移动端）' : '多端推送通道（iOS / Android）'}</div>
                    <div className="cc-setting-desc">
                      {isMacAppStore
                        ? '支持移动端即时推送，登录移动端后自动同步提醒状态，任意一端处理全端停止。'
                        : '支持 iOS 与 Android 移动端即时推送，登录移动端后自动同步提醒状态，任意一端处理全端停止。'}
                    </div>
                  </div>
                  <span className="cc-badge">多端同步支持</span>
                </div>
              </div>
            </>
          )}

          {tab === 'desktop' && (
            <>
              <header className="cc-settings-page-head">
                <h1>桌面端行为</h1>
                <p>配置窗口关闭、常驻托盘、开机自启与全局唤起快捷键。</p>
              </header>

              <div className="cc-setting-card">
                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">关闭窗口时最小化到托盘</div>
                    <div className="cc-setting-desc">推荐开启，关闭主窗口后保持后台长连接与托盘闪烁提醒，可通过托盘菜单彻底退出。</div>
                  </div>
                  <label className="cc-switch">
                    <input
                      type="checkbox"
                      aria-label="关闭窗口时最小化到托盘"
                      checked={config.closeToTray}
                      onChange={e => void onUpdateConfig({ closeToTray: e.target.checked })}
                    />
                    <span className="cc-switch-track" />
                  </label>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">开机自动启动</div>
                    <div className="cc-setting-desc">安装打包版后生效，开机自动在后台启动 ChopChop。</div>
                  </div>
                  <label className="cc-switch">
                    <input
                      type="checkbox"
                      aria-label="开机自动启动"
                      checked={config.launchAtLogin}
                      onChange={e => void onUpdateConfig({ launchAtLogin: e.target.checked })}
                    />
                    <span className="cc-switch-track" />
                  </label>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">全局唤起快捷键</div>
                    <div className="cc-setting-desc">在任意应用中一键显示或隐藏 ChopChop 窗口，点击右侧按钮直接按下组合键录制。</div>
                    {!shortcutStatus.toggleWindow && (
                      <div className="cc-shortcut-conflict">当前快捷键已被其他应用占用，请点击重新录制</div>
                    )}
                  </div>
                  <div className="cc-shortcut-actions">
                    <button
                      type="button"
                      className={`cc-shortcut-recorder${recordingField === 'toggleWindow' ? ' is-recording' : ''}${!shortcutStatus.toggleWindow ? ' is-conflict' : ''}`}
                      onClick={() => {
                        setShortcutMessage(null)
                        setRecordingField(v => (v === 'toggleWindow' ? null : 'toggleWindow'))
                      }}
                      onBlur={() => {
                        if (recordingField === 'toggleWindow') setRecordingField(null)
                      }}
                      onKeyDown={e => {
                        if (recordingField === 'toggleWindow') handleShortcutKeyDown('toggleWindow', e)
                      }}
                    >
                      {recordingField === 'toggleWindow' ? '请按下组合键… (Esc 取消)' : formatAcceleratorLabel(config.shortcuts.toggleWindow)}
                    </button>
                  </div>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">快速新建任务快捷键</div>
                    <div className="cc-setting-desc">全局或窗口内随时一键唤起并打开「新建任务」弹窗。</div>
                    {!shortcutStatus.newTask && (
                      <div className="cc-shortcut-conflict">当前快捷键已被其他应用占用，请点击重新录制</div>
                    )}
                  </div>
                  <div className="cc-shortcut-actions">
                    <button
                      type="button"
                      className={`cc-shortcut-recorder${recordingField === 'newTask' ? ' is-recording' : ''}${!shortcutStatus.newTask ? ' is-conflict' : ''}`}
                      onClick={() => {
                        setShortcutMessage(null)
                        setRecordingField(v => (v === 'newTask' ? null : 'newTask'))
                      }}
                      onBlur={() => {
                        if (recordingField === 'newTask') setRecordingField(null)
                      }}
                      onKeyDown={e => {
                        if (recordingField === 'newTask') handleShortcutKeyDown('newTask', e)
                      }}
                    >
                      {recordingField === 'newTask' ? '请按下组合键… (Esc 取消)' : formatAcceleratorLabel(config.shortcuts.newTask)}
                    </button>
                    <button
                      type="button"
                      className="cc-top-btn"
                      onClick={() => {
                        setRecordingField(null)
                        void applyShortcuts(
                          IS_MAC
                            ? { toggleWindow: 'CommandOrControl+Shift+T', newTask: 'CommandOrControl+Shift+N' }
                            : { toggleWindow: 'Alt+C', newTask: 'Alt+N' }
                        )
                      }}
                    >
                      恢复默认
                    </button>
                  </div>
                </div>

                {shortcutMessage && (
                  <div className={`cc-shortcut-feedback ${shortcutMessage.tone}`}>
                    {shortcutMessage.text}
                  </div>
                )}

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">关闭 / 隐藏当前窗口</div>
                    <div className="cc-setting-desc">快速隐藏到系统托盘（或关闭窗口）。</div>
                  </div>
                  <kbd className="cc-kbd">{IS_MAC ? '⌘ W' : 'Ctrl + W'}</kbd>
                </div>
              </div>
            </>
          )}

          {tab === 'data' && (
            <>
              <header className="cc-settings-page-head">
                <h1>数据与备份</h1>
                <p>全部任务实时同步至云端，同时支持随时导出或恢复本地 JSON 备份。</p>
              </header>

              <div className="cc-setting-card">
                {!isGuestMode && (
                  <div className="cc-setting-row">
                    <div>
                      <div className="cc-setting-title">同步视图与排序偏好到云端</div>
                      <div className="cc-setting-desc">将本机的列表/看板分组、排序和侧栏配置同步到云端，换电脑登录自动恢复。</div>
                    </div>
                    <button
                      type="button"
                      className="cc-top-btn"
                      disabled={backupBusy}
                      onClick={() => {
                        setBackupBusy(true)
                        setBackupNotice('')
                        setBackupError('')
                        void onSyncUiPrefsToCloud()
                          .then(() => setBackupNotice('视图与排序偏好已同步至云端。'))
                          .catch(err => setBackupError(err instanceof Error ? err.message : '同步失败。'))
                          .finally(() => setBackupBusy(false))
                      }}
                    >
                      立即同步
                    </button>
                  </div>
                )}

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">导出 JSON 备份</div>
                    <div className="cc-setting-desc">将所有任务、清单、分组、自定义视图、自定义字段与回收站导出到本地文件。</div>
                  </div>
                  <button type="button" className="cc-top-btn" disabled={backupBusy} onClick={() => void handleExportBackup()}>
                    导出备份
                  </button>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">导入 / 恢复备份</div>
                    <div className="cc-setting-desc">支持导入 ChopChop 或旧版导出的任务备份 JSON 文件，自动兼容旧版重复规则。</div>
                  </div>
                  <button type="button" className="cc-top-btn" disabled={backupBusy} onClick={() => void handleImportBackup()}>
                    选择文件恢复
                  </button>
                </div>
              </div>

              {backupNotice && (
                <div className="cc-setting-notice">
                  <div>{backupNotice}</div>
                  {restoredSafetyPath && (
                    <div className="cc-setting-control-group" style={{ marginTop: 8 }}>
                      {window.chopchopDesktop?.showBackupInFolder && (
                        <button
                          type="button"
                          className="cc-top-btn"
                          onClick={() => void window.chopchopDesktop?.showBackupInFolder?.(restoredSafetyPath)}
                        >
                          查看自动备份文件
                        </button>
                      )}
                      <button
                        type="button"
                        className="cc-rem-btn primary"
                        onClick={() => window.location.reload()}
                      >
                        重新载入界面
                      </button>
                    </div>
                  )}
                </div>
              )}
              {backupError && <div className="cc-login-error">{backupError}</div>}
            </>
          )}

          {tab === 'account' && (
            <>
              <header className="cc-settings-page-head">
                <h1>账号与同步</h1>
                <p>{isGuestMode ? '当前正在本地试用模式运行，登录即可开启多端实时云同步。' : '管理当前登录账号、云端实时同步连接与数据隐私。'}</p>
              </header>

              {isGuestMode ? (
                <div className="cc-setting-card">
                  <div className="cc-setting-row">
                    <div className="cc-account-profile">
                      <span className="cc-user-avatar large">试</span>
                      <div>
                        <div className="cc-setting-title">本地试用模式</div>
                        <div className="cc-setting-desc">任务与提醒仅保存在本机浏览器存储中；登录账号后可选择将本地任务导入云端。</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="cc-rem-btn primary"
                      onClick={() => onSwitchToCloudLogin?.()}
                    >
                      登录开启云同步
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="cc-setting-card">
                    <div className="cc-setting-row">
                      <div className="cc-account-profile">
                        <span className="cc-user-avatar large">{avatarLetter}</span>
                        <div>
                          <div className="cc-setting-title">{displayName}</div>
                          <div className="cc-setting-desc">{user.email || `ID: ${user.id}`}</div>
                        </div>
                      </div>
                      <button type="button" className="cc-logout-btn" onClick={() => void onLogout()}>
                        退出登录
                      </button>
                    </div>

                    <div className="cc-setting-row">
                      <div>
                        <div className="cc-setting-title">服务端地址</div>
                        <div className="cc-setting-desc">{chopchopClient.getServerUrl()}</div>
                      </div>
                      <div className="cc-sync-status">
                        <span className={`cc-ws-dot ${networkState.offline ? 'offline' : wsConnected ? 'online' : 'offline'}`} />
                        <span>
                          {networkState.offline
                            ? `离线模式${networkState.pendingCount > 0 ? `（${networkState.pendingCount} 项待同步）` : ''}`
                            : networkState.syncing
                            ? '正在同步离线修改…'
                            : wsConnected
                            ? '实时同步已连接'
                            : '正在重连…'}
                        </span>
                        <button type="button" className="cc-top-btn" onClick={onReconnectWs}>
                          {networkState.pendingCount > 0 ? '立即同步' : '重连'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {onDeleteAccount && (
                    <div className="cc-setting-card cc-danger-card">
                      <div className="cc-setting-row">
                        <div>
                          <div className="cc-setting-title">永久注销账号并清空数据</div>
                          <div className="cc-setting-desc">彻底删除云端全部任务、清单、提醒记录与设备授权记录，操作不可撤销。</div>
                        </div>
                        <button
                          type="button"
                          className="cc-danger-btn"
                          disabled={deletingAccount}
                          onClick={() => void handleDeleteAccount()}
                        >
                          {deletingAccount ? '正在删除…' : '注销账号'}
                        </button>
                      </div>
                    </div>
                  )}
                  {accountError && <div className="cc-login-error">{accountError}</div>}
                </>
              )}
            </>
          )}

          {tab === 'about' && (
            <>
              <header className="cc-settings-page-head">
                <h1>关于 ChopChop</h1>
                <p>一个接一个，麻溜搞定。</p>
              </header>

              <div className="cc-setting-card cc-about-card">
                <ChopChopLogo size={72} />
                <div className="cc-about-name">ChopChop</div>
                <div className="cc-setting-desc">
                  版本 {updaterState?.currentVersion ?? '1.0.0'} · 点击上方图标可放大预览
                </div>
                <div className="cc-setting-desc">
                  {isMacAppStore
                    ? '跨端个人待办与持续提醒助手（macOS · iOS · Web）'
                    : '跨端个人待办与持续提醒助手（Desktop · iOS · Android · Web）'}
                </div>
                <div className="cc-about-links">
                  <button type="button" className="cc-inline-link" onClick={() => openLegalDoc('/legal/privacy')}>
                    隐私政策
                  </button>
                  <button type="button" className="cc-inline-link" onClick={() => openLegalDoc('/legal/terms')}>
                    服务条款
                  </button>
                </div>
              </div>

              {window.chopchopDesktop?.updater && (
                <div className="cc-setting-card">
                  <div className="cc-setting-row">
                    <div>
                      <div className="cc-setting-title">应用更新</div>
                      <div className="cc-setting-desc">
                        {updaterState?.storeManaged ? (
                          '当前为应用商店分发版本，系统应用商店会自动为你保持最新。'
                        ) : (
                          <>
                            {updaterState?.status === 'checking' && '正在检查最新版本…'}
                            {updaterState?.status === 'available' && `发现新版本 v${updaterState.availableVersion}，可立即下载更新。`}
                            {updaterState?.status === 'downloading' && `正在下载新版本… ${updaterState.percent ?? 0}%`}
                            {updaterState?.status === 'downloaded' && `新版本 v${updaterState.availableVersion} 已下载完成，重启应用即可生效。`}
                            {updaterState?.status === 'not-available' && `当前已是最新版本（v${updaterState.currentVersion}）。`}
                            {updaterState?.status === 'unpublished' && (updaterState.error || '更新通道暂未发布对应版本，请稍后再试。')}
                            {updaterState?.status === 'error' && (updaterState.error || '检查更新失败，请稍后重试。')}
                            {(!updaterState || updaterState.status === 'idle') && '自动检查并安装 ChopChop 桌面端最新版本。'}
                          </>
                        )}
                      </div>
                    </div>
                    {updaterState?.storeManaged ? (
                      <span className="cc-badge">商店托管更新</span>
                    ) : (
                      <div className="cc-setting-control-group">
                        {updaterState?.status === 'available' ? (
                          <button
                            type="button"
                            className="cc-rem-btn primary"
                            onClick={() => void window.chopchopDesktop?.updater?.download()}
                          >
                            下载 v{updaterState.availableVersion}
                          </button>
                        ) : updaterState?.status === 'downloaded' ? (
                          <button
                            type="button"
                            className="cc-rem-btn primary"
                            onClick={() => void window.chopchopDesktop?.updater?.install()}
                          >
                            重启并安装
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="cc-top-btn"
                            disabled={updaterState?.status === 'checking' || updaterState?.status === 'downloading'}
                            onClick={() => void window.chopchopDesktop?.updater?.check()}
                          >
                            {updaterState?.status === 'checking'
                              ? '检查中…'
                              : updaterState?.status === 'downloading'
                              ? `下载中 ${updaterState.percent ?? 0}%`
                              : '检查更新'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {window.chopchopDesktop?.exportDiagnostics && (
                <div className="cc-setting-card">
                  <div className="cc-setting-row">
                    <div>
                      <div className="cc-setting-title">诊断与问题排查</div>
                      <div className="cc-setting-desc">导出已脱敏的运行与同步诊断日志，用于排查闪退或通知异常（不含任何令牌与任务正文）。</div>
                    </div>
                    <button type="button" className="cc-top-btn" onClick={() => void handleExportDiagnostics()}>
                      导出诊断日志
                    </button>
                  </div>
                </div>
              )}
              {diagNotice && <div className="cc-setting-notice">{diagNotice}</div>}
            </>
          )}
        </div>
      </section>
    </div>
  )
}
