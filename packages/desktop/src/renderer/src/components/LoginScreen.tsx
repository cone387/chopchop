import { useState, type FormEvent } from 'react'
import ChopChopLogo from './ChopChopLogo'

const OFFICIAL_SERVER_URL = 'https://chop.cone387.top'

interface Props {
  serverUrl: string
  error: string
  loading: boolean
  onSaveServerUrl(url: string): Promise<void>
  onOpenOidcLogin(): Promise<void>
  onExchangeCode(code: string): Promise<void>
}

const HIGHLIGHTS = [
  { icon: '⚡', title: '一句话记任务', desc: '「明天下午3点开周会 高优」自动识别时间和优先级' },
  { icon: '🔔', title: '持续提醒', desc: '到点持续提醒，直到你真正处理' },
  { icon: '☁️', title: '离线可用，多端同步', desc: '断网照常使用，联网自动同步' }
]

function normalizeUrl(value: string): string {
  return value.trim().replace(/\/+$/, '')
}

export default function LoginScreen({
  serverUrl,
  error,
  loading,
  onSaveServerUrl,
  onOpenOidcLogin,
  onExchangeCode
}: Props) {
  const isCustomInitial = normalizeUrl(serverUrl) !== OFFICIAL_SERVER_URL
  const [urlInput, setUrlInput] = useState(serverUrl)
  const [showAdvanced, setShowAdvanced] = useState(isCustomInitial)
  const [useCustomServer, setUseCustomServer] = useState(isCustomInitial)
  const [manualCode, setManualCode] = useState('')
  const [waitingForBrowser, setWaitingForBrowser] = useState(false)
  const [localError, setLocalError] = useState('')

  const isDesktop = Boolean(window.chopchopDesktop)

  const ensureServer = async (): Promise<boolean> => {
    const wanted = useCustomServer ? normalizeUrl(urlInput) : OFFICIAL_SERVER_URL
    if (useCustomServer && !/^https?:\/\/[^\s/]+/i.test(wanted)) {
      setLocalError('请输入完整的服务器地址，例如 https://todo.example.com')
      return false
    }
    if (wanted && wanted !== normalizeUrl(serverUrl)) {
      try {
        await onSaveServerUrl(wanted)
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : String(err))
        return false
      }
    }
    return true
  }

  const handleLogin = async () => {
    setLocalError('')
    if (!await ensureServer()) return
    await onOpenOidcLogin()
    if (isDesktop) setWaitingForBrowser(true)
  }

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setLocalError('')
    if (!manualCode.trim()) return
    if (!await ensureServer()) return
    await onExchangeCode(manualCode.trim())
  }

  const shownError = localError || error

  return (
    <div className="cc-login-wrap">
      <div className="cc-login-card">
        <div className="cc-login-logo-wrap"><ChopChopLogo size={52} /></div>
        <h1 className="cc-login-title">ChopChop</h1>
        <p className="cc-login-sub">一个接一个，麻溜搞定。</p>

        {!waitingForBrowser && (
          <ul className="cc-login-highlights">
            {HIGHLIGHTS.map(item => (
              <li key={item.title}>
                <span className="cc-login-highlight-icon" aria-hidden="true">{item.icon}</span>
                <span>
                  <strong>{item.title}</strong>
                  <span className="cc-login-highlight-desc">{item.desc}</span>
                </span>
              </li>
            ))}
          </ul>
        )}

        {waitingForBrowser && !loading ? (
          <div className="cc-login-waiting" role="status">
            <p className="cc-login-waiting-title">已在浏览器中打开登录页面</p>
            <p className="cc-login-waiting-desc">请在浏览器中完成登录或注册，完成后会自动回到 ChopChop。</p>
            <button type="button" className="cc-login-btn" onClick={() => void handleLogin()}>
              重新打开登录页面
            </button>
            <button type="button" className="cc-login-link" onClick={() => setWaitingForBrowser(false)}>
              返回
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              className="cc-login-btn primary"
              disabled={loading}
              onClick={() => void handleLogin()}
            >
              {loading ? '正在登录…' : '登录 / 注册'}
            </button>
            <p className="cc-login-hint">
              {isDesktop ? '将在浏览器中打开安全登录页面，新用户可直接注册。' : '新用户可在登录页面直接注册。'}
            </p>
          </>
        )}

        {isDesktop && (
          <div className="cc-login-secondary-links">
            <button
              type="button"
              className="cc-login-link"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced(v => !v)}
            >
              {showAdvanced ? '收起高级选项' : '高级选项'}
            </button>
          </div>
        )}

        {isDesktop && showAdvanced && (
          <div className="cc-login-advanced">
            <label className="cc-login-check">
              <input
                type="checkbox"
                checked={useCustomServer}
                onChange={e => {
                  setUseCustomServer(e.target.checked)
                  if (!e.target.checked) setUrlInput(OFFICIAL_SERVER_URL)
                }}
              />
              <span>使用自建服务器</span>
            </label>
            {useCustomServer && (
              <div className="cc-login-field">
                <label htmlFor="cc-server-url">服务器地址</label>
                <input
                  id="cc-server-url"
                  type="url"
                  value={urlInput}
                  onChange={e => setUrlInput(e.target.value)}
                  placeholder="https://todo.example.com"
                />
              </div>
            )}
            <form className="cc-manual-form" onSubmit={e => void handleManualSubmit(e)}>
              <label htmlFor="cc-manual-code" className="cc-login-field-label">浏览器没有自动跳回？粘贴一次性登录码</label>
              <input
                id="cc-manual-code"
                type="text"
                value={manualCode}
                onChange={e => setManualCode(e.target.value)}
                placeholder="粘贴回调页显示的一次性登录码"
                autoComplete="off"
              />
              <button type="submit" className="cc-login-btn" disabled={loading || !manualCode.trim()}>
                确认登录
              </button>
            </form>
          </div>
        )}

        {shownError && <div className="cc-login-error" role="alert">{shownError}</div>}
      </div>
    </div>
  )
}
