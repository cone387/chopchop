import { useState, type FormEvent } from 'react'
import ChopChopLogo from './ChopChopLogo'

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
  const [urlInput, setUrlInput] = useState(serverUrl)
  const [manualCode, setManualCode] = useState('')
  const [showManual, setShowManual] = useState(false)

  const handleLogin = async () => {
    const clean = urlInput.trim().replace(/\/+$/, '')
    if (clean && clean !== serverUrl) {
      await onSaveServerUrl(clean)
    }
    await onOpenOidcLogin()
  }

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!manualCode.trim()) return
    const clean = urlInput.trim().replace(/\/+$/, '')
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

        {isDesktop && (
          <div className="cc-login-field">
            <label htmlFor="cc-server-url">服务端地址</label>
            <input
              id="cc-server-url"
              type="url"
              value={urlInput}
              onChange={e => setUrlInput(e.target.value)}
              placeholder="https://chop.cone387.top"
            />
          </div>
        )}

        <button
          type="button"
          className="cc-login-btn primary"
          disabled={loading}
          onClick={() => void handleLogin()}
        >
          {loading ? '正在登录…' : '通过 Authentik 登录'}
        </button>

        {isDesktop && (
          <>
            <button
              type="button"
              className="cc-login-link"
              onClick={() => setShowManual(v => !v)}
            >
              {showManual ? '隐藏手动输入登录码' : '浏览器未自动跳回？手动输入登录码'}
            </button>

            {showManual && (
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
          </>
        )}

        {error && <div className="cc-login-error">{error}</div>}
      </div>
    </div>
  )
}
