import { useState } from 'react'
import type { AuthUser, UserCloudSettings } from '@chopchop/shared'
import type { DesktopConfig, PaletteMode, UpdaterState } from '../../../preload/index.d'
import ChopChopLogo from './ChopChopLogo'
import { chopchopClient, type NetworkState } from '../api/client'
import {
  isCompletionSoundEnabled,
  playGentleReminderChime,
  playTaskCompleteSound,
  setCompletionSoundEnabled
} from '../utils/sound'

type SettingsTab = 'appearance' | 'reminders' | 'desktop' | 'data' | 'account' | 'about'

interface Props {
  config: DesktopConfig
  cloudSettings: UserCloudSettings
  user: AuthUser
  wsConnected: boolean
  networkState: NetworkState
  updaterState: UpdaterState | null
  onUpdateConfig(patch: Partial<DesktopConfig>): Promise<void>
  onUpdateCloudSettings(patch: Partial<UserCloudSettings>): Promise<void>
  onSyncUiPrefsToCloud(): Promise<void>
  onReconnectWs(): void
  onLogout(): Promise<void>
  onBack(): void
}

const TABS: { id: SettingsTab; label: string; desc: string }[] = [
  { id: 'appearance', label: '外观与显示', desc: '深浅色主题与强调色板' },
  { id: 'reminders', label: '持续提醒', desc: '系统通知、托盘闪烁与默认延后' },
  { id: 'desktop', label: '桌面端行为', desc: '关闭窗口、开机自启与快捷键' },
  { id: 'data', label: '数据与备份', desc: '导出与导入 ChouYu / ChopChop 备份' },
  { id: 'account', label: '账号与同步', desc: 'Authentik 账号与云端实时连接' },
  { id: 'about', label: '关于 ChopChop', desc: '版本与品牌标识' }
]

const PALETTES: { id: PaletteMode; label: string; swatch: string }[] = [
  { id: 'red', label: 'ChopChop 红', swatch: '#e5484d' },
  { id: 'default', label: '默认蓝', swatch: '#0a74da' },
  { id: 'blue', label: '钴蓝', swatch: '#2563eb' },
  { id: 'green', label: '翠绿', swatch: '#15803d' },
  { id: 'orange', label: '暖橙', swatch: '#c2410c' },
  { id: 'pink', label: '樱粉', swatch: '#d6336c' }
]

export default function SettingsPage({
  config,
  cloudSettings,
  user,
  wsConnected,
  networkState,
  updaterState,
  onUpdateConfig,
  onUpdateCloudSettings,
  onSyncUiPrefsToCloud,
  onReconnectWs,
  onLogout,
  onBack
}: Props) {
  const [tab, setTab] = useState<SettingsTab>('appearance')
  const [backupNotice, setBackupNotice] = useState('')
  const [backupError, setBackupError] = useState('')
  const [backupBusy, setBackupBusy] = useState(false)
  const [toggleKeyInput, setToggleKeyInput] = useState(config.shortcuts.toggleWindow)
  const [newTaskKeyInput, setNewTaskKeyInput] = useState(config.shortcuts.newTask)
  const [shortcutSaved, setShortcutSaved] = useState(false)
  const [completionSoundOn, setCompletionSoundOn] = useState(() => isCompletionSoundEnabled())

  const displayName = user.name || user.preferredUsername || user.email || user.id
  const avatarLetter = displayName.trim().charAt(0).toUpperCase() || 'U'

  const handleExportBackup = async () => {
    setBackupBusy(true)
    setBackupNotice('')
    setBackupError('')
    try {
      const ok = await window.electronAPI.tasks.exportBackup({
        preferences: localStorage.getItem('chopchop:task-view-preferences:v1') || '{}',
        layoutOrder: localStorage.getItem('chopchop:task-layout-order:v1') || '{}',
        selection: localStorage.getItem('chopchop:task-selection:v1') || 'today'
      })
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
    try {
      const preview = await window.electronAPI.tasks.selectBackup()
      if (!preview) return
      const currentSettings = {
        preferences: localStorage.getItem('chopchop:task-view-preferences:v1') || '{}',
        layoutOrder: localStorage.getItem('chopchop:task-layout-order:v1') || '{}',
        selection: localStorage.getItem('chopchop:task-selection:v1') || 'today'
      }
      await window.electronAPI.tasks.restoreBackup(preview.token, currentSettings)
      setBackupNotice(`已成功恢复 ${preview.taskCount} 条任务、${preview.projectCount} 个清单。`)
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : '导入备份失败。')
    } finally {
      setBackupBusy(false)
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
                        onClick={() => void onUpdateConfig({ theme: opt.id })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">界面强调色</div>
                    <div className="cc-setting-desc">用于选中态、主按钮与交互高亮，与 ChouYu 色板保持一致。</div>
                  </div>
                  <div className="cc-palette-list">
                    {PALETTES.map(p => (
                      <button
                        key={p.id}
                        type="button"
                        className={`cc-palette-chip ${config.palette === p.id ? 'active' : ''}`}
                        onClick={() => void onUpdateConfig({ palette: p.id })}
                      >
                        <span className="cc-palette-swatch" style={{ background: p.swatch }} />
                        <span>{p.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">任务完成音效</div>
                    <div className="cc-setting-desc">完成任务、取消完成、勾选子项或清空今日待办时播放轻脆的交互提示音。</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button type="button" className="cc-top-btn" onClick={() => playTaskCompleteSound(true)}>
                      试听
                    </button>
                    <label className="cc-switch">
                      <input
                        type="checkbox"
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
                    <div className="cc-setting-desc">默认关闭（仅使用应用内持续提醒条与托盘闪烁）；开启后会在 Windows / macOS 通知中心弹出系统通知。</div>
                  </div>
                  <label className="cc-switch">
                    <input
                      type="checkbox"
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
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button type="button" className="cc-top-btn" onClick={() => playGentleReminderChime()}>
                      试听
                    </button>
                    <label className="cc-switch">
                      <input
                        type="checkbox"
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
                  <select
                    className="cc-setting-select"
                    value={cloudSettings.defaultReminderIntervalMinutes}
                    onChange={e => void onUpdateCloudSettings({ defaultReminderIntervalMinutes: Number(e.target.value) })}
                  >
                    <option value={3}>每 3 分钟</option>
                    <option value={5}>每 5 分钟</option>
                    <option value={10}>每 10 分钟</option>
                    <option value={15}>每 15 分钟</option>
                    <option value={30}>每 30 分钟</option>
                    <option value={60}>每 1 小时</option>
                  </select>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">快捷延后默认时长</div>
                    <div className="cc-setting-desc">提醒抽屉中快捷延后按钮的默认时长。</div>
                  </div>
                  <select
                    className="cc-setting-select"
                    value={config.defaultSnoozeMinutes}
                    onChange={e => void onUpdateConfig({ defaultSnoozeMinutes: Number(e.target.value) })}
                  >
                    <option value={5}>5 分钟</option>
                    <option value={15}>15 分钟</option>
                    <option value={30}>30 分钟</option>
                    <option value={60}>1 小时</option>
                  </select>
                </div>
              </div>

              <div className="cc-setting-card">
                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">多端推送通道（iOS / Android）</div>
                    <div className="cc-setting-desc">云端已就绪 Expo Push（iOS Time-Sensitive 时效性通知 + Android 高优先级通知），接入移动端后自动同步设备令牌。</div>
                  </div>
                  <span className="cc-badge">服务端已就绪</span>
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
                      checked={config.launchAtLogin}
                      onChange={e => void onUpdateConfig({ launchAtLogin: e.target.checked })}
                    />
                    <span className="cc-switch-track" />
                  </label>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">全局唤起快捷键</div>
                    <div className="cc-setting-desc">在任意应用中一键显示或隐藏 ChopChop 窗口（如 Alt+C、Ctrl+Shift+T）。</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="text"
                      className="cc-shortcut-input"
                      value={toggleKeyInput}
                      onChange={e => { setToggleKeyInput(e.target.value); setShortcutSaved(false) }}
                    />
                  </div>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">快速新建任务快捷键</div>
                    <div className="cc-setting-desc">全局或窗口内随时一键唤起并打开「新建任务」弹窗（如 Alt+N）。</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="text"
                      className="cc-shortcut-input"
                      value={newTaskKeyInput}
                      onChange={e => { setNewTaskKeyInput(e.target.value); setShortcutSaved(false) }}
                    />
                    <button
                      type="button"
                      className="cc-top-btn"
                      onClick={() => {
                        void onUpdateConfig({
                          shortcuts: {
                            toggleWindow: toggleKeyInput.trim() || 'Alt+C',
                            newTask: newTaskKeyInput.trim() || 'Alt+N'
                          }
                        }).then(() => setShortcutSaved(true))
                      }}
                    >
                      {shortcutSaved ? '已生效' : '保存'}
                    </button>
                  </div>
                </div>

                <div className="cc-setting-row">
                  <div>
                    <div className="cc-setting-title">关闭 / 隐藏当前窗口</div>
                    <div className="cc-setting-desc">快速隐藏到系统托盘（或关闭窗口）。</div>
                  </div>
                  <kbd className="cc-kbd">Ctrl + W</kbd>
                </div>
              </div>
            </>
          )}

          {tab === 'data' && (
            <>
              <header className="cc-settings-page-head">
                <h1>数据与备份</h1>
                <p>全部任务实时保存在云端 PostgreSQL，同时完全兼容 ChouYu 任务 JSON 备份的导入与导出。</p>
              </header>

              <div className="cc-setting-card">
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
                    <div className="cc-setting-title">导入 / 恢复备份（兼容 ChouYu）</div>
                    <div className="cc-setting-desc">支持直接导入 ChouYu 导出的任务备份 JSON，自动升级兼容旧版本重复规则。</div>
                  </div>
                  <button type="button" className="cc-top-btn" disabled={backupBusy} onClick={() => void handleImportBackup()}>
                    选择文件恢复
                  </button>
                </div>
              </div>

              {backupNotice && <div className="cc-setting-notice">{backupNotice}</div>}
              {backupError && <div className="cc-login-error">{backupError}</div>}
            </>
          )}

          {tab === 'account' && (
            <>
              <header className="cc-settings-page-head">
                <h1>账号与同步</h1>
                <p>管理 Authentik 统一身份登录与云端 WebSocket 实时同步连接。</p>
              </header>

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
                  版本 {updaterState?.currentVersion ?? '0.1.0'} · 点击上方图标可放大预览
                </div>
                <div className="cc-setting-desc">跨端个人待办与持续提醒助手（Desktop · iOS · Android · Web）</div>
              </div>

              {window.chopchopDesktop?.updater && (
                <div className="cc-setting-card">
                  <div className="cc-setting-row">
                    <div>
                      <div className="cc-setting-title">桌面端自动更新</div>
                      <div className="cc-setting-desc">
                        {updaterState?.status === 'checking' && '正在检查最新版本…'}
                        {updaterState?.status === 'available' && `发现新版本 v${updaterState.availableVersion}，可立即下载更新。`}
                        {updaterState?.status === 'downloading' && `正在下载新版本… ${updaterState.percent ?? 0}%`}
                        {updaterState?.status === 'downloaded' && `新版本 v${updaterState.availableVersion} 已下载完成，重启应用即可生效。`}
                        {updaterState?.status === 'not-available' && `当前已是最新版本（v${updaterState.currentVersion}）。`}
                        {updaterState?.status === 'error' && `检查更新失败：${updaterState.error || '请稍后重试'}`}
                        {(!updaterState || updaterState.status === 'idle') && '通过 GitHub Releases 自动检查并安装桌面端更新。'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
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
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  )
}
