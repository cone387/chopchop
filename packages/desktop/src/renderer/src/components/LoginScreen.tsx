import { useEffect, useState, type FormEvent } from 'react'
import ChopChopLogo from './ChopChopLogo'

const OFFICIAL_SERVER_URL = 'https://gochopchop.com'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

type AuthMode = 'password' | 'otp' | 'mfa' | 'register' | 'forgot'

interface Props {
  serverUrl: string
  error: string
  loading: boolean
  onClearError?(): void
  onSaveServerUrl(url: string): Promise<void>
  onPasswordLogin(email: string, password: string): Promise<{ mfaRequired: boolean; mfaToken?: string }>
  onSendLoginOtp(email: string): Promise<{ otpToken: string; cooldownSeconds: number }>
  onVerifyLoginOtp(otpToken: string, code: string): Promise<void>
  onVerifyMfa(mfaToken: string, code: string): Promise<void>
  onRegister(input: { email: string; name?: string; password: string }): Promise<{ message: string }>
  onForgotPassword(email: string): Promise<{ message: string }>
  onOpenOidcLogin(): Promise<void>
  onExchangeCode(code: string): Promise<void>
  onStartGuestMode(): void
}

function normalizeUrl(value: string): string {
  return value.trim().replace(/\/+$/, '')
}

export default function LoginScreen({
  serverUrl,
  error,
  loading,
  onClearError,
  onSaveServerUrl,
  onPasswordLogin,
  onSendLoginOtp,
  onVerifyLoginOtp,
  onVerifyMfa,
  onRegister,
  onForgotPassword,
  onOpenOidcLogin,
  onExchangeCode,
  onStartGuestMode
}: Props) {
  const isDesktop = Boolean(window.chopchopDesktop)
  const isCustomInitial = isDesktop && normalizeUrl(serverUrl) !== OFFICIAL_SERVER_URL
  const [mode, setMode] = useState<AuthMode>('password')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [otpToken, setOtpToken] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [sendingOtp, setSendingOtp] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [mfaToken, setMfaToken] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  const [notice, setNotice] = useState('')

  const [urlInput, setUrlInput] = useState(serverUrl)
  const [showAdvanced, setShowAdvanced] = useState(isCustomInitial)
  const [useCustomServer, setUseCustomServer] = useState(isCustomInitial)
  const [manualCode, setManualCode] = useState('')
  const [waitingForBrowser, setWaitingForBrowser] = useState(false)
  const [localError, setLocalError] = useState('')
  const [legalAgreed, setLegalAgreed] = useState(false)
  const [pendingConsentAction, setPendingConsentAction] = useState<(() => void) | null>(null)

  const isPrimaryLogin = mode === 'password' || mode === 'otp'

  useEffect(() => {
    setUrlInput(serverUrl)
    if (isDesktop) {
      const custom = normalizeUrl(serverUrl) !== OFFICIAL_SERVER_URL
      setUseCustomServer(custom)
    }
  }, [isDesktop, serverUrl])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => {
      setCooldown(prev => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  const switchMode = (next: AuthMode) => {
    setMode(next)
    setLocalError('')
    onClearError?.()
    setNotice('')
    setPassword('')
    setOtpCode('')
    setMfaCode('')
  }

  const ensureServer = async (): Promise<boolean> => {
    if (!isDesktop) return true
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

  const requireLegalConsent = (action: () => void) => {
    if (legalAgreed) {
      action()
      return
    }
    setLocalError('')
    setPendingConsentAction(() => action)
  }

  const handleConfirmLegalConsent = () => {
    const action = pendingConsentAction
    setLegalAgreed(true)
    setPendingConsentAction(null)
    if (action) action()
  }

  const runSendOtp = async () => {
    setLocalError('')
    setNotice('')
    const trimmed = email.trim()
    if (!EMAIL_RE.test(trimmed)) {
      setLocalError('请输入正确的邮箱地址。')
      return
    }
    if (!await ensureServer()) return
    setSendingOtp(true)
    try {
      const res = await onSendLoginOtp(trimmed)
      setOtpToken(res.otpToken)
      setCooldown(res.cooldownSeconds || 60)
      setNotice('6 位登录验证码已发送到你的邮箱，10 分钟内有效。')
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '验证码发送失败，请稍后重试。')
    } finally {
      setSendingOtp(false)
    }
  }

  const handleSendOtp = () => {
    const trimmed = email.trim()
    if (!EMAIL_RE.test(trimmed)) {
      setLocalError('请输入正确的邮箱地址。')
      return
    }
    requireLegalConsent(() => { void runSendOtp() })
  }

  const runSubmit = async () => {
    setLocalError('')
    setNotice('')
    if (!await ensureServer()) return

    try {
      const trimmedEmail = email.trim()
      if (mode === 'password') {
        if (!EMAIL_RE.test(trimmedEmail)) {
          setLocalError('请输入正确的邮箱地址。')
          return
        }
        if (!password) {
          setLocalError('请输入密码。')
          return
        }
        const res = await onPasswordLogin(trimmedEmail, password)
        if (res.mfaRequired && res.mfaToken) {
          setMfaToken(res.mfaToken)
          setMfaCode('')
          setMode('mfa')
        }
      } else if (mode === 'otp') {
        if (!EMAIL_RE.test(trimmedEmail)) {
          setLocalError('请输入正确的邮箱地址。')
          return
        }
        if (!otpToken) {
          setLocalError('请先点击获取邮箱验证码。')
          return
        }
        if (!/^\d{6}$/.test(otpCode.trim())) {
          setLocalError('请输入 6 位数字验证码。')
          return
        }
        await onVerifyLoginOtp(otpToken, otpCode.trim())
      } else if (mode === 'mfa') {
        if (!mfaCode.trim()) {
          setLocalError('请输入 6 位动态验证码。')
          return
        }
        await onVerifyMfa(mfaToken, mfaCode.trim())
      } else if (mode === 'register') {
        if (!EMAIL_RE.test(trimmedEmail) || password.length < 8) {
          setLocalError('请填写正确的邮箱地址和至少 8 位密码。')
          return
        }
        const res = await onRegister({
          email: trimmedEmail,
          name: name.trim() || undefined,
          password
        })
        setNotice(res.message)
        setPassword('')
      } else {
        if (!EMAIL_RE.test(trimmedEmail)) {
          setLocalError('请输入正确的邮箱地址。')
          return
        }
        const res = await onForgotPassword(trimmedEmail)
        setNotice(res.message)
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '操作失败，请重试。')
    }
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (mode === 'mfa' || mode === 'forgot') {
      void runSubmit()
      return
    }
    requireLegalConsent(() => { void runSubmit() })
  }

  const runOidcLogin = async () => {
    setLocalError('')
    setNotice('')
    if (!await ensureServer()) return
    await onOpenOidcLogin()
    if (isDesktop) setWaitingForBrowser(true)
  }

  const handleOidcLogin = () => {
    requireLegalConsent(() => { void runOidcLogin() })
  }

  const handleGuestModeClick = () => {
    requireLegalConsent(() => { onStartGuestMode() })
  }

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setLocalError('')
    if (!manualCode.trim()) return
    if (!await ensureServer()) return
    await onExchangeCode(manualCode.trim())
  }

  const shownError = localError || error
  const activeServerUrl = isDesktop
    ? ((useCustomServer ? normalizeUrl(urlInput) : OFFICIAL_SERVER_URL) || OFFICIAL_SERVER_URL)
    : (normalizeUrl(serverUrl) || OFFICIAL_SERVER_URL)

  const openLegalDoc = (path: '/legal/terms' | '/legal/privacy') => {
    const target = `${activeServerUrl}${path}`
    if (window.chopchopDesktop?.openExternal) {
      void window.chopchopDesktop.openExternal(target)
    } else {
      window.open(target, '_blank', 'noopener,noreferrer')
    }
  }

  return (
    <div className="cc-login-wrap">
      <div className="cc-login-card">
        <div className="cc-login-logo-wrap"><ChopChopLogo size={48} /></div>
        <h1 className="cc-login-title">ChopChop</h1>
        <p className="cc-login-sub">一个接一个，麻溜搞定。</p>

        {waitingForBrowser && !loading ? (
          <div className="cc-login-waiting" role="status">
            <p className="cc-login-waiting-title">已在浏览器中打开登录页面</p>
            <p className="cc-login-waiting-desc">请在浏览器中完成登录，完成后会自动回到 ChopChop。</p>
            <button type="button" className="cc-login-btn" onClick={() => void runOidcLogin()}>
              重新打开登录页面
            </button>
            {isDesktop && (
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
            )}
            <button type="button" className="cc-login-link" onClick={() => setWaitingForBrowser(false)}>
              返回邮箱登录
            </button>
          </div>
        ) : (
          <>
            {isPrimaryLogin ? (
              <div className="cc-login-tabs" role="tablist" aria-label="登录方式">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'password'}
                  className={`cc-login-tab${mode === 'password' ? ' active' : ''}`}
                  onClick={() => switchMode('password')}
                >
                  账号密码登录
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'otp'}
                  className={`cc-login-tab${mode === 'otp' ? ' active' : ''}`}
                  onClick={() => switchMode('otp')}
                >
                  验证码登录
                </button>
              </div>
            ) : (
              <div className="cc-login-reset-header">
                <strong>
                  {mode === 'mfa' ? '两步验证' : mode === 'register' ? '注册账号' : '找回密码'}
                </strong>
                <button type="button" className="cc-login-subtle-link" onClick={() => switchMode('password')}>
                  返回登录
                </button>
              </div>
            )}

            <form className="cc-login-form" onSubmit={handleSubmit}>
              {mode !== 'mfa' && (
                <div className="cc-login-field">
                  <label htmlFor="cc-login-email">邮箱</label>
                  <input
                    id="cc-login-email"
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    autoComplete="email"
                    autoFocus
                  />
                </div>
              )}

              {mode === 'password' && (
                <div className="cc-login-field">
                  <label htmlFor="cc-login-password">密码</label>
                  <input
                    id="cc-login-password"
                    type="password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="请输入密码"
                    autoComplete="current-password"
                  />
                </div>
              )}

              {mode === 'otp' && (
                <div className="cc-login-field">
                  <label htmlFor="cc-otp-code">邮箱验证码</label>
                  <div className="cc-login-code-row">
                    <input
                      id="cc-otp-code"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otpCode}
                      onChange={e => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="6 位数字验证码"
                      autoComplete="one-time-code"
                    />
                    <button
                      type="button"
                      className="cc-login-code-btn"
                      disabled={sendingOtp || cooldown > 0 || !email.trim()}
                      onClick={handleSendOtp}
                    >
                      {sendingOtp ? '发送中…' : cooldown > 0 ? `${cooldown}s` : '获取验证码'}
                    </button>
                  </div>
                </div>
              )}

              {mode === 'mfa' && (
                <div className="cc-login-field">
                  <label htmlFor="cc-mfa-code">身份验证器动态码</label>
                  <input
                    id="cc-mfa-code"
                    type="text"
                    inputMode="numeric"
                    value={mfaCode}
                    onChange={e => setMfaCode(e.target.value.replace(/\s+/g, ''))}
                    placeholder="请输入 6 位动态验证码"
                    autoComplete="one-time-code"
                    autoFocus
                  />
                </div>
              )}

              {mode === 'register' && (
                <>
                  <div className="cc-login-field">
                    <label htmlFor="cc-reg-password">密码（至少 8 位）</label>
                    <input
                      id="cc-reg-password"
                      type="password"
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      placeholder="请输入至少 8 位密码"
                      autoComplete="new-password"
                    />
                  </div>
                  <div className="cc-login-field">
                    <label htmlFor="cc-reg-name">昵称（选填）</label>
                    <input
                      id="cc-reg-name"
                      type="text"
                      maxLength={64}
                      value={name}
                      onChange={e => setName(e.target.value)}
                      placeholder="怎么称呼你"
                      autoComplete="nickname"
                    />
                  </div>
                </>
              )}

              <button type="submit" className="cc-login-btn primary" disabled={loading}>
                {loading
                  ? '请稍候…'
                  : mode === 'mfa'
                  ? '验证并登录'
                  : mode === 'register'
                  ? '发送验证邮件并注册'
                  : mode === 'forgot'
                  ? '发送重置密码邮件'
                  : '登录'}
              </button>
            </form>

            {notice && <div className="cc-login-success" role="status">{notice}</div>}

            {isPrimaryLogin && (
              <button
                type="button"
                className="cc-login-btn cc-login-guest-btn"
                disabled={loading}
                onClick={handleGuestModeClick}
              >
                先本地试用（免登录）
              </button>
            )}

            <div className="cc-login-footer-links">
              {mode !== 'register' && (
                <button type="button" className="cc-login-subtle-link" onClick={() => switchMode('register')}>
                  注册账号
                </button>
              )}
              {mode !== 'forgot' && (
                <>
                  {mode !== 'register' && <span className="cc-login-link-dot" aria-hidden="true">·</span>}
                  <button type="button" className="cc-login-subtle-link" onClick={() => switchMode('forgot')}>
                    忘记密码
                  </button>
                </>
              )}
              <span className="cc-login-link-dot" aria-hidden="true">·</span>
              <button
                type="button"
                className="cc-login-subtle-link"
                aria-expanded={showAdvanced}
                onClick={() => setShowAdvanced(v => !v)}
              >
                {showAdvanced ? '收起高级选项' : '高级选项'}
              </button>
            </div>
          </>
        )}

        {showAdvanced && !waitingForBrowser && (
          <div className="cc-login-advanced">
            {isDesktop && (
              <label className="cc-login-check">
                <input
                  type="checkbox"
                  checked={useCustomServer}
                  onChange={e => {
                    setUseCustomServer(e.target.checked)
                    setLocalError('')
                    onClearError?.()
                    if (!e.target.checked) setUrlInput(OFFICIAL_SERVER_URL)
                  }}
                />
                <span>使用自建服务器</span>
              </label>
            )}
            {isDesktop && useCustomServer && (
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
            <button
              type="button"
              className="cc-login-btn"
              disabled={loading}
              onClick={handleOidcLogin}
            >
              使用浏览器 SSO 登录
            </button>
          </div>
        )}

        {shownError && <div className="cc-login-error" role="alert">{shownError}</div>}

        <div className="cc-login-legal">
          <label className="cc-login-legal-check">
            <input
              type="checkbox"
              checked={legalAgreed}
              onChange={e => setLegalAgreed(e.target.checked)}
            />
            <span>已阅读并同意</span>
          </label>
          <button type="button" className="cc-inline-link" onClick={() => openLegalDoc('/legal/terms')}>
            服务条款
          </button>
          <span>与</span>
          <button type="button" className="cc-inline-link" onClick={() => openLegalDoc('/legal/privacy')}>
            隐私政策
          </button>
        </div>
      </div>

      {pendingConsentAction && (
        <div
          className="cc-legal-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cc-legal-modal-title"
          onClick={() => setPendingConsentAction(null)}
        >
          <div className="cc-legal-modal" onClick={e => e.stopPropagation()}>
            <h2 id="cc-legal-modal-title" className="cc-legal-modal-title">服务条款与隐私政策</h2>
            <p className="cc-legal-modal-desc">
              继续使用 ChopChop 前，请阅读并同意
              <button type="button" className="cc-inline-link" onClick={() => openLegalDoc('/legal/terms')}>
                《服务条款》
              </button>
              与
              <button type="button" className="cc-inline-link" onClick={() => openLegalDoc('/legal/privacy')}>
                《隐私政策》
              </button>
              。
            </p>
            <div className="cc-legal-modal-actions">
              <button type="button" className="cc-login-btn" onClick={() => setPendingConsentAction(null)}>
                取消
              </button>
              <button type="button" className="cc-login-btn primary" onClick={handleConfirmLegalConsent}>
                同意并继续
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
