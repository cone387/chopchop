import { useEffect, useState, type FormEvent } from 'react'
import ChopChopLogo from './ChopChopLogo'

const OFFICIAL_SERVER_URL = 'https://gochopchop.com'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const LEGAL_CONSENT_STORAGE_KEY = 'chopchop:legal-agreed:v1'
const REMEMBERED_EMAIL_STORAGE_KEY = 'chopchop:remembered-email:v1'

type AuthMode = 'password' | 'otp' | 'mfa' | 'register' | 'forgot'

interface RegisterResponse {
  verificationMethod?: 'otp' | 'link' | 'none'
  requiresEmailVerification?: boolean
  registerToken?: string
  cooldownSeconds?: number
  message: string
}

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
  onRegister(input: { email: string; name?: string; password: string }): Promise<RegisterResponse>
  onVerifyRegisterOtp(registerToken: string, code: string): Promise<void>
  onForgotPassword(email: string): Promise<{ message: string }>
  onOpenOidcLogin(): Promise<void>
  onExchangeCode(code: string): Promise<void>
  onStartGuestMode(): void
}

function normalizeUrl(value: string): string {
  return value.trim().replace(/\/+$/, '')
}

function readStoredLegalConsent(): boolean {
  try {
    return localStorage.getItem(LEGAL_CONSENT_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function writeStoredLegalConsent(agreed: boolean): void {
  try {
    if (agreed) {
      localStorage.setItem(LEGAL_CONSENT_STORAGE_KEY, '1')
    } else {
      localStorage.removeItem(LEGAL_CONSENT_STORAGE_KEY)
    }
  } catch {
    // ignore storage errors
  }
}

function readRememberedEmail(): string {
  try {
    return localStorage.getItem(REMEMBERED_EMAIL_STORAGE_KEY)?.trim() || ''
  } catch {
    return ''
  }
}

function writeRememberedEmail(email: string): void {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return
  try {
    localStorage.setItem(REMEMBERED_EMAIL_STORAGE_KEY, normalized)
  } catch {
    // ignore storage errors
  }
}

function EyeIcon({ open }: { open: boolean }) {
  if (open) {
    return (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </svg>
    )
  }
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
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
  onVerifyRegisterOtp,
  onForgotPassword,
  onOpenOidcLogin,
  onExchangeCode,
  onStartGuestMode
}: Props) {
  const isDesktop = Boolean(window.chopchopDesktop)
  const isCustomInitial = isDesktop && normalizeUrl(serverUrl) !== OFFICIAL_SERVER_URL
  const [mode, setMode] = useState<AuthMode>('password')
  const [email, setEmail] = useState(() => readRememberedEmail())
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  const [otpToken, setOtpToken] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [sendingOtp, setSendingOtp] = useState(false)
  const [cooldown, setCooldown] = useState(0)

  const [registerToken, setRegisterToken] = useState('')
  const [registerCode, setRegisterCode] = useState('')
  const [sendingRegisterOtp, setSendingRegisterOtp] = useState(false)
  const [registerCooldown, setRegisterCooldown] = useState(0)
  const [registerLinkSent, setRegisterLinkSent] = useState(false)

  const [mfaToken, setMfaToken] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  const [notice, setNotice] = useState('')

  const [urlInput, setUrlInput] = useState(serverUrl)
  const [showAdvanced, setShowAdvanced] = useState(isCustomInitial)
  const [useCustomServer, setUseCustomServer] = useState(isCustomInitial)
  const [manualCode, setManualCode] = useState('')
  const [waitingForBrowser, setWaitingForBrowser] = useState(false)
  const [localError, setLocalError] = useState('')
  const [legalAgreed, setLegalAgreedState] = useState(() => readStoredLegalConsent())
  const [pendingConsentAction, setPendingConsentAction] = useState<(() => void) | null>(null)

  const isPrimaryLogin = mode === 'password' || mode === 'otp'

  const setLegalAgreed = (agreed: boolean) => {
    setLegalAgreedState(agreed)
    writeStoredLegalConsent(agreed)
  }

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

  useEffect(() => {
    if (registerCooldown <= 0) return
    const timer = window.setInterval(() => {
      setRegisterCooldown(prev => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [registerCooldown])

  const handleEmailChange = (next: string) => {
    setEmail(next)
    if (otpToken) {
      setOtpToken('')
      setOtpCode('')
    }
    if (registerToken || registerLinkSent) {
      setRegisterToken('')
      setRegisterCode('')
      setRegisterLinkSent(false)
    }
  }

  const handlePasswordChange = (next: string) => {
    setPassword(next)
    if (mode === 'register' && (registerToken || registerLinkSent)) {
      setRegisterToken('')
      setRegisterCode('')
      setRegisterLinkSent(false)
    }
  }

  const switchMode = (next: AuthMode, keepNotice = '') => {
    setMode(next)
    setLocalError('')
    onClearError?.()
    setNotice(keepNotice)
    setPassword('')
    setShowPassword(false)
    setOtpCode('')
    setRegisterCode('')
    setRegisterToken('')
    setRegisterLinkSent(false)
    setMfaCode('')
  }

  const ensureServer = async (): Promise<boolean> => {
    if (!isDesktop) return true
    const wanted = useCustomServer ? normalizeUrl(urlInput) : OFFICIAL_SERVER_URL
    if (useCustomServer && !/^https?:\/\/[^\s/]+/i.test(wanted)) {
      setLocalError('请输入完整的服务器地址，例如 https://todo.yourdomain.com')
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
      writeRememberedEmail(trimmed)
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

  const runSendRegisterOtp = async () => {
    setLocalError('')
    setNotice('')
    const trimmed = email.trim()
    if (!EMAIL_RE.test(trimmed)) {
      setLocalError('请输入正确的邮箱地址。')
      return
    }
    if (password.length < 8) {
      setLocalError('请先填写至少 8 位密码，再获取注册验证码。')
      return
    }
    if (!await ensureServer()) return
    setSendingRegisterOtp(true)
    try {
      const res = await onRegister({
        email: trimmed,
        name: name.trim() || undefined,
        password
      })
      writeRememberedEmail(trimmed)
      if (res.verificationMethod === 'otp' && res.registerToken) {
        setRegisterToken(res.registerToken)
        setRegisterLinkSent(false)
        setRegisterCooldown(res.cooldownSeconds || 60)
        setNotice(res.message)
      } else if (res.verificationMethod === 'none' || res.requiresEmailVerification === false) {
        switchMode('password', res.message)
      } else {
        setRegisterToken('')
        setRegisterLinkSent(true)
        setRegisterCooldown(res.cooldownSeconds || 60)
        setNotice(res.message)
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '注册验证码发送失败，请稍后重试。')
    } finally {
      setSendingRegisterOtp(false)
    }
  }

  const handleSendRegisterOtp = () => {
    const trimmed = email.trim()
    if (!EMAIL_RE.test(trimmed)) {
      setLocalError('请输入正确的邮箱地址。')
      return
    }
    if (password.length < 8) {
      setLocalError('请先填写至少 8 位密码，再获取注册验证码。')
      return
    }
    requireLegalConsent(() => { void runSendRegisterOtp() })
  }

  const runSubmit = async () => {
    setLocalError('')
    setNotice('')
    if (mode === 'register' && registerLinkSent && !registerToken) {
      switchMode('password', '激活完成后即可使用该邮箱直接登录。')
      return
    }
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
        writeRememberedEmail(trimmedEmail)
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
        writeRememberedEmail(trimmedEmail)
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
        if (!registerToken) {
          setLocalError('请先点击「获取验证码」验证你的邮箱。')
          return
        }
        if (!/^\d{6}$/.test(registerCode.trim())) {
          setLocalError('请输入 6 位数字验证码。')
          return
        }
        await onVerifyRegisterOtp(registerToken, registerCode.trim())
        writeRememberedEmail(trimmedEmail)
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
    if (mode === 'mfa' || mode === 'forgot' || (mode === 'register' && registerLinkSent && !registerToken)) {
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
                    onChange={e => handleEmailChange(e.target.value)}
                    placeholder="you@gochopchop.com"
                    autoComplete={mode === 'password' ? 'username' : 'email'}
                    autoFocus={!email}
                  />
                </div>
              )}

              {mode === 'password' && (
                <div className="cc-login-field">
                  <label htmlFor="cc-login-password">密码</label>
                  <div className="cc-login-password-wrap">
                    <input
                      id="cc-login-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={e => handlePasswordChange(e.target.value)}
                      placeholder="请输入密码"
                      autoComplete="current-password"
                      autoFocus={Boolean(email)}
                    />
                    <button
                      type="button"
                      className="cc-login-password-toggle"
                      aria-label={showPassword ? '隐藏密码' : '显示密码'}
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword(v => !v)}
                    >
                      <EyeIcon open={showPassword} />
                    </button>
                  </div>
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
                    <div className="cc-login-password-wrap">
                      <input
                        id="cc-reg-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={e => handlePasswordChange(e.target.value)}
                        placeholder="请输入至少 8 位密码"
                        autoComplete="new-password"
                      />
                      <button
                        type="button"
                        className="cc-login-password-toggle"
                        aria-label={showPassword ? '隐藏密码' : '显示密码'}
                        aria-pressed={showPassword}
                        onClick={() => setShowPassword(v => !v)}
                      >
                        <EyeIcon open={showPassword} />
                      </button>
                    </div>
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
                  <div className="cc-login-field">
                    <label htmlFor="cc-reg-code">邮箱验证码</label>
                    <div className="cc-login-code-row">
                      <input
                        id="cc-reg-code"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={registerCode}
                        onChange={e => setRegisterCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="6 位数字验证码"
                        autoComplete="one-time-code"
                      />
                      <button
                        type="button"
                        className="cc-login-code-btn"
                        disabled={sendingRegisterOtp || registerCooldown > 0 || !email.trim()}
                        onClick={handleSendRegisterOtp}
                      >
                        {sendingRegisterOtp ? '发送中…' : registerCooldown > 0 ? `${registerCooldown}s` : '获取验证码'}
                      </button>
                    </div>
                  </div>
                </>
              )}

              <button type="submit" className="cc-login-btn primary" disabled={loading}>
                {loading
                  ? '请稍候…'
                  : mode === 'mfa'
                  ? '验证并登录'
                  : mode === 'register'
                  ? registerLinkSent && !registerToken
                    ? '前往登录'
                    : '完成注册并登录'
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
                  placeholder="https://todo.yourdomain.com"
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
