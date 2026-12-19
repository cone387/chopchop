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

export default function LoginScreen({
  serverUrl,
  error,
  loading,
  onSaveServerUrl,
  onOpenOidcLogin,
  onExchangeCode
}: Props) {
  const isCustomInitial = serverUrl.replace(/\/+$/, '') !== OFFICIAL_SERVER_URL
  const [urlInput, setUrlInput] = useState(serverUrl)
  const [showServerConfig, setShowServerConfig] = useState(isCustomInitial)
  const [manualCode, setManualCode] = useState('')
  const [showManual, setShowManual] = useState(false)

  const handleLogin = async () => {
    const clean = (showServerConfig ? urlInput : OFFICIAL_SERVER_URL).trim().replace(/\/+$/, '')
    if (clean && clean !== serverUrl) {
      await onSaveServerUrl(clean)
    }
    await onOpenOidcLogin()
  }

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!manualCode.trim()) return
    const clean = (showServerConfig ? urlInput : OFFICIAL_SERVER_URL).trim().replace(/\/+$/, '')
    if (clean && clean !== serverUrl) {
      await onSaveServerUrl(clean)
    }
    await onExchangeCode(manualCode.trim())
  }

  const isDesktop = Boolean(window.chopchopDesktop)

  return (
    <div className="cc-login-wrap">
      <div className="cc-login-card">
        <div className="cc-login-logo-wrap"><ChopChopLogo size={52} /></div>
        <h1 className="cc-login-title">ChopChop</h1>
        <p className="cc-login-sub">一个接一个，麻溜搞定。</p>

        {isDesktop && showServerConfig && (
          <div className="cc-login-field">
            <div className="cc-login-field-head">
              <label htmlFor="cc-server-url">自建服务器地址</label>
              {urlInput.trim().replace(/\/+$/, '') !== OFFICIAL_SERVER_URL && (
                <button
                  type="button"
                  className="cc-login-reset-url"
                  onClick={() => setUrlInput(OFFICIAL_SERVER_URL)}
                >
                  恢复官方服务
                </button>
              )}
            </div>
            <input
              id="cc-server-url"
              type="url"
              value={urlInput}
              onChange={e => setUrlInput(e.target.value)}
              placeholder={OFFICIAL_SERVER_URL}
            />
          </div>
        )}

        <button
          type="button"
          className="cc-login-btn primary"
          disabled={loading}
          onClick={() => void handleLogin()}
        >
          {loading ? '正在登录…' : '登录 ChopChop'}
        </button>

        {isDesktop && (
          <div className="cc-login-secondary-links">
            <button
              type="button"
              className="cc-login-link"
              onClick={() => setShowServerConfig(v => !v)}
            >
              {showServerConfig ? '收起自建服务器设置' : '使用自建服务器 (Self-hosted)'}
            </button>
            <button
              type="button"
              className="cc-login-link"
              onClick={() => setShowManual(v => !v)}
            >
              {showManual ? '隐藏手动输入登录码' : '浏览器未自动跳回？手动输入登录码'}
            </button>
          </div>
        )}

        {isDesktop && showManual && (
          <form className="cc-manual-form" onSubmit={e => void handleManualSubmit(e)}>
            <input
              type="text"
              value={manualCode}
              onChange={e => setManualCode(e.target.value)}
              placeholder="粘贴回调页显示的一次性登录码"
            />
            <button type="submit" className="cc-login-btn" disabled={loading || !manualCode.trim()}>
              确认登录
            </button>
          </form>
        )}

        {error && <div className="cc-login-error">{error}</div>}
      </div>
    </div>
  )
}
