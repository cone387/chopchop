import { randomBytes } from 'node:crypto'
import type { AuthUser } from '@chopchop/shared'
import type { ServerConfig } from '../config.js'
import type { AuthService } from './oidc.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const MFA_SESSION_TTL_MS = 5 * 60 * 1000
const OTP_SESSION_TTL_MS = 10 * 60 * 1000
const OTP_COOLDOWN_MS = 60 * 1000
const REGISTER_SESSION_TTL_MS = 10 * 60 * 1000
const REGISTER_COOLDOWN_MS = 60 * 1000
const FETCH_TIMEOUT_MS = 12_000
const MAX_REDIRECT_HOPS = 8

export class HeadlessAuthError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400
  ) {
    super(message)
    this.name = 'HeadlessAuthError'
  }
}

interface FlowErrorItem {
  string?: string
  code?: string
}

interface DeviceChallengeItem {
  device_class: string
  device_uid: string
  challenge?: Record<string, unknown>
  last_used?: string | null
}

interface ConfigStageItem {
  pk: string
  name?: string
  verbose_name?: string
}

interface FlowExecutorResponse {
  component?: string
  to?: string
  response_errors?: Record<string, FlowErrorItem[]>
  device_classes?: string[]
  device_challenges?: DeviceChallengeItem[]
  configuration_stages?: ConfigStageItem[]
  email_required?: boolean
  pending_user?: string
  detail?: string
}

export class CookieJar {
  private readonly cookies = new Map<string, string>()

  ingest(headers: Headers): void {
    const rawList: string[] =
      typeof headers.getSetCookie === 'function'
        ? headers.getSetCookie()
        : headers.get('set-cookie')
        ? [headers.get('set-cookie')!]
        : []
    for (const raw of rawList) {
      const pair = raw.split(';')[0]?.trim()
      if (!pair) continue
      const eq = pair.indexOf('=')
      if (eq <= 0) continue
      const name = pair.slice(0, eq).trim()
      const value = pair.slice(eq + 1).trim()
      if (!value) {
        this.cookies.delete(name)
      } else {
        this.cookies.set(name, value)
      }
    }
  }

  toHeader(): string {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
  }
}

interface PendingMfaSession {
  jar: CookieJar
  executorUrl: string
  origin: string
  expiresAt: number
}

interface PendingOtpSession {
  jar: CookieJar
  executorUrl: string
  origin: string
  stageComponent: 'ak-stage-authenticator-email' | 'ak-stage-authenticator-validate'
  email: string
  expiresAt: number
}

interface PendingRegisterSession {
  jar: CookieJar
  executorUrl: string
  origin: string
  stageComponent: 'ak-stage-authenticator-email' | 'ak-stage-authenticator-validate'
  email: string
  password: string
  expiresAt: number
}

interface AuthentikGroupSummary {
  pk: string
  name: string
  is_superuser?: boolean
}

interface AuthentikUserRecord {
  pk: number
  username: string
  email?: string
  uid?: string
  type?: string
  is_active?: boolean
  last_login?: string | null
  is_superuser?: boolean
  groups?: string[]
  groups_obj?: AuthentikGroupSummary[]
}

export type HeadlessLoginResult =
  | { mfaRequired: false; user: AuthUser }
  | { mfaRequired: true; mfaToken: string; deviceClasses: string[] }

export interface HeadlessRegisterResult {
  ok: true
  verificationMethod: 'otp' | 'link' | 'none'
  requiresEmailVerification: boolean
  registerToken?: string
  cooldownSeconds?: number
  message: string
}

function requireValidEmail(raw: string): string {
  const email = (raw || '').trim().toLowerCase()
  if (!EMAIL_RE.test(email)) {
    throw new HeadlessAuthError('请输入正确的邮箱地址。', 400)
  }
  return email
}

function translateAuthentikError(raw: string): string {
  const lower = raw.toLowerCase()
  if (lower.includes('failed to authenticate') || lower.includes('invalid password') || lower.includes('unable to log in')) {
    return '邮箱或密码不正确。'
  }
  if (
    lower.includes('invalid code') ||
    lower.includes('invalid token') ||
    lower.includes('code is not valid') ||
    lower.includes('token is invalid') ||
    lower.includes('code does not match') ||
    lower.includes('incorrect code')
  ) {
    return '验证码不正确或已过期，请重试。'
  }
  if (lower.includes('already exists') || lower.includes('unique') || lower.includes('already taken')) {
    return '该邮箱已被注册，请直接登录或找回密码。'
  }
  if (lower.includes('valid email')) {
    return '请输入正确的邮箱地址。'
  }
  if (lower.includes('do not match') || lower.includes('passwords must match')) {
    return '两次输入的密码不一致。'
  }
  if (lower.includes('too short') || lower.includes('at least') || lower.includes('minimum length')) {
    return '密码长度不足，请至少输入 8 位密码。'
  }
  if (lower.includes('too common') || lower.includes('entirely numeric')) {
    return '密码过于简单，请包含字母和数字。'
  }
  if (lower.includes('inactive') || lower.includes('disabled')) {
    return '账号尚未激活或已被停用，请先查收注册验证邮件完成激活。'
  }
  if (lower.includes('denied') || lower.includes('access')) {
    return '当前账号暂无访问 ChopChop 的权限。'
  }
  return raw
}

function extractFlowError(body: FlowExecutorResponse): string | null {
  if (body.response_errors && typeof body.response_errors === 'object') {
    for (const items of Object.values(body.response_errors)) {
      if (Array.isArray(items) && items.length > 0) {
        const msg = items[0]?.string
        if (msg) return translateAuthentikError(msg)
      }
    }
  }
  if (body.detail && typeof body.detail === 'string') {
    return translateAuthentikError(body.detail)
  }
  return null
}

export class AuthentikHeadlessService {
  private readonly pendingMfa = new Map<string, PendingMfaSession>()
  private readonly pendingOtp = new Map<string, PendingOtpSession>()
  private readonly pendingRegister = new Map<string, PendingRegisterSession>()
  private readonly otpSendCooldown = new Map<string, number>()
  private readonly registerSendCooldown = new Map<string, number>()
  private readonly fetchImpl: typeof fetch

  constructor(
    private readonly config: ServerConfig,
    private readonly auth: AuthService,
    fetchImpl: typeof fetch = fetch
  ) {
    this.fetchImpl = fetchImpl
  }

  isEnabled(): boolean {
    return this.auth.isOidcConfigured()
  }

  private getAuthentikOrigin(): string {
    if (!this.config.oidcIssuer) {
      throw new HeadlessAuthError('OIDC 认证服务尚未配置。', 503)
    }
    return new URL(this.config.oidcIssuer).origin
  }

  private buildHeaders(jar: CookieJar, origin: string, clientIp?: string, isJson = false): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Origin: origin,
      Referer: `${origin}/`
    }
    const cookie = jar.toHeader()
    if (cookie) headers.Cookie = cookie
    if (isJson) headers['Content-Type'] = 'application/json'
    if (clientIp) {
      headers['X-Forwarded-For'] = clientIp
      headers['X-Real-IP'] = clientIp
    }
    return headers
  }

  private async requestJson(
    url: string,
    jar: CookieJar,
    origin: string,
    options: { method?: 'GET' | 'POST'; body?: unknown; clientIp?: string } = {}
  ): Promise<FlowExecutorResponse> {
    let currentUrl = url
    let method: 'GET' | 'POST' = options.method ?? 'GET'
    let body = options.body

    for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop++) {
      const res = await this.fetchImpl(currentUrl, {
        method,
        redirect: 'manual',
        headers: this.buildHeaders(jar, origin, options.clientIp, method === 'POST'),
        ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      })
      jar.ingest(res.headers)

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location')
        if (!location) {
          throw new HeadlessAuthError('认证流程跳转缺少目标地址。', 502)
        }
        const resolved = new URL(location, currentUrl)
        // Authentik Flow Executor uses HTTP 302 to /api/v3/flows/executor/<slug>/ to advance between stages.
        if (resolved.origin === origin && resolved.pathname.startsWith('/api/v3/flows/executor/')) {
          currentUrl = resolved.href
          method = 'GET'
          body = undefined
          continue
        }
        return { component: 'xak-flow-redirect', to: location }
      }

      const text = await res.text()
      let data: FlowExecutorResponse
      try {
        data = JSON.parse(text) as FlowExecutorResponse
      } catch {
        throw new HeadlessAuthError(`认证服务返回异常响应（HTTP ${res.status}）。`, 502)
      }

      if (res.status >= 400) {
        const msg = extractFlowError(data) || `认证请求失败（HTTP ${res.status}）。`
        throw new HeadlessAuthError(msg, res.status === 401 || res.status === 403 ? res.status : 400)
      }
      return data
    }

    throw new HeadlessAuthError('认证流程步骤过多，请稍后重试。', 502)
  }

  private async followToOidcCallback(
    startLocation: string,
    jar: CookieJar,
    origin: string,
    clientIp?: string
  ): Promise<URL> {
    const callbackPrefix = this.config.oidcRedirectUri
    if (!callbackPrefix) {
      throw new HeadlessAuthError('OIDC 回调地址未配置。', 503)
    }

    let current = new URL(startLocation, origin)
    for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop++) {
      if (current.href.startsWith(callbackPrefix)) {
        return current
      }
      if (current.origin !== origin) {
        throw new HeadlessAuthError('认证重定向目标异常，请稍后重试。', 502)
      }
      const res = await this.fetchImpl(current.href, {
        method: 'GET',
        redirect: 'manual',
        headers: this.buildHeaders(jar, origin, clientIp, false),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      })
      jar.ingest(res.headers)

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location')
        if (!loc) break
        current = new URL(loc, current)
        continue
      }
      if (res.status === 403) {
        throw new HeadlessAuthError('当前账号暂无访问 ChopChop 的权限。', 403)
      }
      if (current.pathname.startsWith('/if/flow/')) {
        throw new HeadlessAuthError('当前账号需要额外授权或权限验证，请尝试在高级选项中使用浏览器登录。', 403)
      }
      throw new HeadlessAuthError(`认证授权未能完成（HTTP ${res.status}）。`, 502)
    }

    if (current.href.startsWith(callbackPrefix)) {
      return current
    }
    throw new HeadlessAuthError('登录授权跳转次数过多，请重试。', 502)
  }

  private cleanupExpiredSessions(): void {
    const now = Date.now()
    for (const [k, v] of this.pendingMfa.entries()) {
      if (v.expiresAt < now) this.pendingMfa.delete(k)
    }
    for (const [k, v] of this.pendingOtp.entries()) {
      if (v.expiresAt < now) this.pendingOtp.delete(k)
    }
    for (const [k, v] of this.pendingRegister.entries()) {
      if (v.expiresAt < now) this.pendingRegister.delete(k)
    }
    for (const [email, until] of this.otpSendCooldown.entries()) {
      if (until < now) this.otpSendCooldown.delete(email)
    }
    for (const [email, until] of this.registerSendCooldown.entries()) {
      if (until < now) this.registerSendCooldown.delete(email)
    }
  }

  private isChopChopOnlyManagedUser(target: AuthentikUserRecord): boolean {
    const appGroupName = this.config.authentikAppGroup
    const groupsObj = Array.isArray(target.groups_obj) ? target.groups_obj : []
    const isProtectedType = target.type === 'service_account' || target.type === 'internal_service_account'
    const hasSuperuserGroup = groupsObj.some(g => Boolean(g.is_superuser))
    const hasOtherAppGroup = groupsObj.some(g => g.name !== appGroupName)
    const unknownGroups = !Array.isArray(target.groups_obj) && Array.isArray(target.groups) && target.groups.length > 0
    return !target.is_superuser && !isProtectedType && !hasSuperuserGroup && !hasOtherAppGroup && !unknownGroups
  }

  private async findAuthentikUserByEmail(email: string): Promise<{ apiOrigin: string; target: AuthentikUserRecord } | null> {
    const apiToken = this.config.authentikApiToken
    if (!apiToken || !this.auth.isOidcConfigured()) return null
    const apiOrigin = this.config.authentikApiBaseUrl || this.getAuthentikOrigin()
    const searchRes = await this.fetchImpl(
      `${apiOrigin}/api/v3/core/users/?email=${encodeURIComponent(email)}`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${apiToken}`
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      }
    )
    if (!searchRes.ok) return null
    const payload = (await searchRes.json()) as { results?: AuthentikUserRecord[] }
    const candidates = Array.isArray(payload.results) ? payload.results : []
    const target = candidates.find(
      c => c.email?.trim().toLowerCase() === email || c.username?.trim().toLowerCase() === email
    )
    return target ? { apiOrigin, target } : null
  }

  /**
   * Best-effort cleanup for stale unactivated accounts left behind by abandoned enrollment attempts.
   * Guardrail: ONLY deletes ChopChop-only users that are inactive AND have never logged in (`last_login == null`).
   */
  private async cleanupUnverifiedEnrollmentUser(email: string): Promise<void> {
    const apiToken = this.config.authentikApiToken
    if (!apiToken || !this.auth.isOidcConfigured()) return
    try {
      const found = await this.findAuthentikUserByEmail(email)
      if (!found) return
      const { apiOrigin, target } = found
      if (target.is_active !== false || target.last_login || !this.isChopChopOnlyManagedUser(target)) {
        return
      }
      await this.fetchImpl(`${apiOrigin}/api/v3/core/users/${target.pk}/`, {
        method: 'DELETE',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${apiToken}`
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      })
    } catch {
      // Best-effort cleanup; never block normal enrollment flow.
    }
  }

  /**
   * Fallback activation after Authentik's Email Authenticator OTP stage has already succeeded,
   * in case the enrollment flow omitted the activation policy or UserLoginStage.
   */
  private async activateUserViaApiIfNeeded(email: string): Promise<void> {
    const apiToken = this.config.authentikApiToken
    if (!apiToken || !this.auth.isOidcConfigured()) return
    try {
      const found = await this.findAuthentikUserByEmail(email)
      if (!found) return
      const { apiOrigin, target } = found
      if (target.is_active !== false || !this.isChopChopOnlyManagedUser(target)) {
        return
      }
      await this.fetchImpl(`${apiOrigin}/api/v3/core/users/${target.pk}/`, {
        method: 'PATCH',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ is_active: true }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      })
    } catch {
      // Best-effort fallback.
    }
  }

  async loginWithPassword(rawEmail: string, password: string, clientIp?: string): Promise<HeadlessLoginResult> {
    const email = requireValidEmail(rawEmail)
    if (typeof password !== 'string' || !password) {
      throw new HeadlessAuthError('请输入密码。', 400)
    }
    const origin = this.getAuthentikOrigin()
    const jar = new CookieJar()

    const authUrl = await this.auth.createAuthorizationUrl('web')
    const initRes = await this.fetchImpl(authUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: this.buildHeaders(jar, origin, clientIp, false),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    })
    jar.ingest(initRes.headers)

    if (initRes.status < 300 || initRes.status >= 400) {
      throw new HeadlessAuthError(`无法连接认证服务（HTTP ${initRes.status}）。`, 502)
    }
    const flowLocation = initRes.headers.get('location')
    if (!flowLocation) {
      throw new HeadlessAuthError('认证服务未返回登录流程地址。', 502)
    }
    const flowUrl = new URL(flowLocation, origin)
    const slugMatch = flowUrl.pathname.match(/\/if\/flow\/([^/]+)\/?/)
    const flowSlug = slugMatch?.[1] || 'chopchop-authentication'
    const rawQuery = flowUrl.search.startsWith('?') ? flowUrl.search.slice(1) : ''
    const executorUrl = rawQuery
      ? `${origin}/api/v3/flows/executor/${flowSlug}/?query=${encodeURIComponent(rawQuery)}`
      : `${origin}/api/v3/flows/executor/${flowSlug}/`

    const initialStage = await this.requestJson(executorUrl, jar, origin, { method: 'GET', clientIp })
    if (initialStage.component !== 'ak-stage-identification') {
      throw new HeadlessAuthError('认证流程状态异常，请稍后重试。', 502)
    }

    let next = await this.requestJson(executorUrl, jar, origin, {
      method: 'POST',
      clientIp,
      body: {
        component: 'ak-stage-identification',
        uid_field: email,
        password
      }
    })

    if (next.component === 'ak-stage-password') {
      const pwErr = extractFlowError(next)
      if (pwErr) throw new HeadlessAuthError(pwErr, 401)
      next = await this.requestJson(executorUrl, jar, origin, {
        method: 'POST',
        clientIp,
        body: {
          component: 'ak-stage-password',
          password
        }
      })
    }

    const errMsg = extractFlowError(next)
    if (errMsg) {
      throw new HeadlessAuthError(errMsg, 401)
    }

    if (next.component === 'ak-stage-authenticator-validate') {
      this.cleanupExpiredSessions()
      const mfaToken = randomBytes(24).toString('base64url')
      this.pendingMfa.set(mfaToken, {
        jar,
        executorUrl,
        origin,
        expiresAt: Date.now() + MFA_SESSION_TTL_MS
      })
      return {
        mfaRequired: true,
        mfaToken,
        deviceClasses: Array.isArray(next.device_classes) ? next.device_classes : ['totp']
      }
    }

    if (next.component === 'xak-flow-redirect' && next.to) {
      const callbackUrl = await this.followToOidcCallback(next.to, jar, origin, clientIp)
      const { user } = await this.auth.handleCallback(callbackUrl)
      return { mfaRequired: false, user }
    }

    if (next.component === 'ak-stage-access-denied') {
      throw new HeadlessAuthError('账号未激活或无权限访问 ChopChop。', 403)
    }

    throw new HeadlessAuthError('登录未完成，请确认邮箱和密码后重试。', 401)
  }

  async verifyMfa(mfaToken: string, code: string, clientIp?: string): Promise<AuthUser> {
    this.cleanupExpiredSessions()
    const session = this.pendingMfa.get(mfaToken)
    if (!session || session.expiresAt < Date.now()) {
      this.pendingMfa.delete(mfaToken)
      throw new HeadlessAuthError('二次验证已过期，请重新登录。', 401)
    }
    const trimmedCode = (code || '').trim()
    if (!trimmedCode) {
      throw new HeadlessAuthError('请输入二次验证码。', 400)
    }

    const next = await this.requestJson(session.executorUrl, session.jar, session.origin, {
      method: 'POST',
      clientIp,
      body: {
        component: 'ak-stage-authenticator-validate',
        code: trimmedCode
      }
    })

    const errMsg = extractFlowError(next)
    if (errMsg) {
      throw new HeadlessAuthError(errMsg, 401)
    }

    if (next.component === 'xak-flow-redirect' && next.to) {
      this.pendingMfa.delete(mfaToken)
      const callbackUrl = await this.followToOidcCallback(next.to, session.jar, session.origin, clientIp)
      const { user } = await this.auth.handleCallback(callbackUrl)
      return user
    }

    throw new HeadlessAuthError('二次验证失败，请检查验证码后重试。', 401)
  }

  async sendLoginOtp(rawEmail: string, clientIp?: string): Promise<{ ok: true; otpToken: string; cooldownSeconds: number }> {
    const email = requireValidEmail(rawEmail)
    this.cleanupExpiredSessions()

    const now = Date.now()
    const cooldownUntil = this.otpSendCooldown.get(email) ?? 0
    if (cooldownUntil > now) {
      const waitSec = Math.max(1, Math.ceil((cooldownUntil - now) / 1000))
      throw new HeadlessAuthError(`验证码发送太频繁，请在 ${waitSec} 秒后重试。`, 429)
    }

    const origin = this.getAuthentikOrigin()
    const jar = new CookieJar()
    const executorUrl = `${origin}/api/v3/flows/executor/chopchop-otp-login/`

    const initial = await this.requestJson(executorUrl, jar, origin, { method: 'GET', clientIp })
    if (initial.component !== 'ak-stage-identification') {
      throw new HeadlessAuthError('验证码登录服务暂不可用，请稍后重试。', 503)
    }

    let next = await this.requestJson(executorUrl, jar, origin, {
      method: 'POST',
      clientIp,
      body: {
        component: 'ak-stage-identification',
        uid_field: email
      }
    })

    const identErr = extractFlowError(next)
    if (identErr || next.component === 'ak-stage-identification') {
      throw new HeadlessAuthError('该邮箱尚未注册，请先注册账号。', 404)
    }

    let stageComponent: PendingOtpSession['stageComponent']

    // If user has no EmailDevice configured yet and Authentik prompts to pick a configuration stage, pick it automatically.
    if (
      next.component === 'ak-stage-authenticator-validate' &&
      !(next.device_challenges ?? []).some(c => c.device_class === 'email') &&
      (next.configuration_stages?.length ?? 0) > 0
    ) {
      next = await this.requestJson(executorUrl, jar, origin, {
        method: 'POST',
        clientIp,
        body: {
          component: 'ak-stage-authenticator-validate',
          selected_stage: next.configuration_stages![0].pk
        }
      })
      const cfgErr = extractFlowError(next)
      if (cfgErr) throw new HeadlessAuthError(cfgErr, 400)
    }

    if (next.component === 'ak-stage-authenticator-email') {
      // First-time Email OTP setup: if email_required is true, submit email to trigger OTP send;
      // otherwise Authentik already dispatched the OTP email during transition.
      if (next.email_required) {
        next = await this.requestJson(executorUrl, jar, origin, {
          method: 'POST',
          clientIp,
          body: {
            component: 'ak-stage-authenticator-email',
            email
          }
        })
        const sendErr = extractFlowError(next)
        if (sendErr) throw new HeadlessAuthError(sendErr, 400)
      }
      stageComponent = 'ak-stage-authenticator-email'
    } else if (next.component === 'ak-stage-authenticator-validate') {
      const emailChallenge = (next.device_challenges ?? []).find(c => c.device_class === 'email')
      if (!emailChallenge) {
        throw new HeadlessAuthError('该账号暂未启用邮箱验证码登录，请使用密码登录。', 400)
      }
      // Selecting the email challenge tells Authentik to generate and send the 6-digit OTP via DirectMail.
      // Because no `code` is submitted yet, Authentik intentionally responds with "Empty response" to stay on this stage.
      next = await this.requestJson(executorUrl, jar, origin, {
        method: 'POST',
        clientIp,
        body: {
          component: 'ak-stage-authenticator-validate',
          selected_challenge: emailChallenge
        }
      })
      const selectErr = extractFlowError(next)
      if (selectErr && selectErr.toLowerCase() !== 'empty response') {
        throw new HeadlessAuthError(selectErr, 400)
      }
      stageComponent = 'ak-stage-authenticator-validate'
    } else {
      throw new HeadlessAuthError('当前账号无法发起邮箱验证码登录，请使用密码登录。', 400)
    }

    const otpToken = randomBytes(24).toString('base64url')
    this.pendingOtp.set(otpToken, {
      jar,
      executorUrl,
      origin,
      stageComponent,
      email,
      expiresAt: now + OTP_SESSION_TTL_MS
    })
    this.otpSendCooldown.set(email, now + OTP_COOLDOWN_MS)

    return { ok: true, otpToken, cooldownSeconds: Math.round(OTP_COOLDOWN_MS / 1000) }
  }

  async verifyLoginOtp(otpToken: string, code: string, clientIp?: string): Promise<AuthUser> {
    this.cleanupExpiredSessions()
    const session = this.pendingOtp.get(otpToken)
    if (!session || session.expiresAt < Date.now()) {
      this.pendingOtp.delete(otpToken)
      throw new HeadlessAuthError('验证码已过期，请重新获取。', 401)
    }
    const trimmedCode = (code || '').trim()
    if (!/^\d{6}$/.test(trimmedCode)) {
      throw new HeadlessAuthError('请输入 6 位数字验证码。', 400)
    }

    const next = await this.requestJson(session.executorUrl, session.jar, session.origin, {
      method: 'POST',
      clientIp,
      body: {
        component: session.stageComponent,
        code: trimmedCode
      }
    })

    const errMsg = extractFlowError(next)
    if (errMsg) {
      throw new HeadlessAuthError(errMsg, 401)
    }

    if (next.component === 'xak-flow-redirect') {
      this.pendingOtp.delete(otpToken)
      // The Authentik session in session.jar is now authenticated -> run silent standard OIDC PKCE exchange.
      const authUrl = await this.auth.createAuthorizationUrl('web')
      const callbackUrl = await this.followToOidcCallback(authUrl, session.jar, session.origin, clientIp)
      const { user } = await this.auth.handleCallback(callbackUrl)
      return user
    }

    throw new HeadlessAuthError('验证码校验未通过，请重试。', 401)
  }

  async register(
    input: { email: string; name?: string; password: string },
    clientIp?: string
  ): Promise<HeadlessRegisterResult> {
    const email = requireValidEmail(input.email)
    const password = input.password || ''
    if (password.length < 8) {
      throw new HeadlessAuthError('密码长度至少需要 8 位。', 400)
    }
    this.cleanupExpiredSessions()

    const now = Date.now()
    const cooldownUntil = this.registerSendCooldown.get(email) ?? 0
    if (cooldownUntil > now) {
      const waitSec = Math.max(1, Math.ceil((cooldownUntil - now) / 1000))
      throw new HeadlessAuthError(`验证码发送太频繁，请在 ${waitSec} 秒后重试。`, 429)
    }

    const displayName = (input.name || '').trim() || email.split('@')[0] || 'ChopChop 用户'

    // If a previous signup attempt for this email was abandoned before email verification, remove the stale inactive record.
    await this.cleanupUnverifiedEnrollmentUser(email)

    const origin = this.getAuthentikOrigin()
    const jar = new CookieJar()
    const executorUrl = `${origin}/api/v3/flows/executor/chopchop-enrollment/`

    const initial = await this.requestJson(executorUrl, jar, origin, { method: 'GET', clientIp })
    if (initial.component !== 'ak-stage-prompt') {
      throw new HeadlessAuthError('注册服务暂不可用，请稍后重试。', 503)
    }

    // Use email directly as username so ChopChop stays strictly email-based.
    let next = await this.requestJson(executorUrl, jar, origin, {
      method: 'POST',
      clientIp,
      body: {
        component: 'ak-stage-prompt',
        username: email,
        email,
        name: displayName,
        password,
        password_repeat: password
      }
    })

    const errMsg = extractFlowError(next)
    if (errMsg) {
      throw new HeadlessAuthError(errMsg, 400)
    }

    // If Authentik prompts to pick a configuration stage for Email OTP during enrollment, pick it automatically.
    if (
      next.component === 'ak-stage-authenticator-validate' &&
      !(next.device_challenges ?? []).some(c => c.device_class === 'email') &&
      (next.configuration_stages?.length ?? 0) > 0
    ) {
      next = await this.requestJson(executorUrl, jar, origin, {
        method: 'POST',
        clientIp,
        body: {
          component: 'ak-stage-authenticator-validate',
          selected_stage: next.configuration_stages![0].pk
        }
      })
      const cfgErr = extractFlowError(next)
      if (cfgErr) throw new HeadlessAuthError(cfgErr, 400)
    }

    if (next.component === 'ak-stage-authenticator-email') {
      if (next.email_required) {
        next = await this.requestJson(executorUrl, jar, origin, {
          method: 'POST',
          clientIp,
          body: {
            component: 'ak-stage-authenticator-email',
            email
          }
        })
        const sendErr = extractFlowError(next)
        if (sendErr) throw new HeadlessAuthError(sendErr, 400)
      }
      const registerToken = randomBytes(24).toString('base64url')
      this.pendingRegister.set(registerToken, {
        jar,
        executorUrl,
        origin,
        stageComponent: 'ak-stage-authenticator-email',
        email,
        password,
        expiresAt: now + REGISTER_SESSION_TTL_MS
      })
      this.registerSendCooldown.set(email, now + REGISTER_COOLDOWN_MS)
      return {
        ok: true,
        verificationMethod: 'otp',
        requiresEmailVerification: true,
        registerToken,
        cooldownSeconds: Math.round(REGISTER_COOLDOWN_MS / 1000),
        message: '6 位注册验证码已发送到你的邮箱，10 分钟内有效。'
      }
    }

    if (next.component === 'ak-stage-authenticator-validate') {
      const emailChallenge = (next.device_challenges ?? []).find(c => c.device_class === 'email')
      if (!emailChallenge) {
        throw new HeadlessAuthError('注册邮箱验证服务配置异常，请稍后重试。', 503)
      }
      next = await this.requestJson(executorUrl, jar, origin, {
        method: 'POST',
        clientIp,
        body: {
          component: 'ak-stage-authenticator-validate',
          selected_challenge: emailChallenge
        }
      })
      const selectErr = extractFlowError(next)
      if (selectErr && selectErr.toLowerCase() !== 'empty response') {
        throw new HeadlessAuthError(selectErr, 400)
      }
      const registerToken = randomBytes(24).toString('base64url')
      this.pendingRegister.set(registerToken, {
        jar,
        executorUrl,
        origin,
        stageComponent: 'ak-stage-authenticator-validate',
        email,
        password,
        expiresAt: now + REGISTER_SESSION_TTL_MS
      })
      this.registerSendCooldown.set(email, now + REGISTER_COOLDOWN_MS)
      return {
        ok: true,
        verificationMethod: 'otp',
        requiresEmailVerification: true,
        registerToken,
        cooldownSeconds: Math.round(REGISTER_COOLDOWN_MS / 1000),
        message: '6 位注册验证码已发送到你的邮箱，10 分钟内有效。'
      }
    }

    if (next.component === 'ak-stage-email') {
      this.registerSendCooldown.set(email, now + REGISTER_COOLDOWN_MS)
      return {
        ok: true,
        verificationMethod: 'link',
        requiresEmailVerification: true,
        cooldownSeconds: Math.round(REGISTER_COOLDOWN_MS / 1000),
        message: '验证邮件已发送至你的邮箱，请打开邮件点击激活链接，激活后即可直接登录。'
      }
    }

    if (next.component === 'xak-flow-redirect') {
      return {
        ok: true,
        verificationMethod: 'none',
        requiresEmailVerification: false,
        message: '账号注册成功，请直接登录。'
      }
    }

    throw new HeadlessAuthError('注册未能完成，请检查填写信息后重试。', 400)
  }

  async verifyRegisterOtp(registerToken: string, code: string, clientIp?: string): Promise<AuthUser> {
    this.cleanupExpiredSessions()
    const session = this.pendingRegister.get(registerToken)
    if (!session || session.expiresAt < Date.now()) {
      this.pendingRegister.delete(registerToken)
      throw new HeadlessAuthError('注册验证码已过期，请重新获取。', 401)
    }
    const trimmedCode = (code || '').trim()
    if (!/^\d{6}$/.test(trimmedCode)) {
      throw new HeadlessAuthError('请输入 6 位数字验证码。', 400)
    }

    const next = await this.requestJson(session.executorUrl, session.jar, session.origin, {
      method: 'POST',
      clientIp,
      body: {
        component: session.stageComponent,
        code: trimmedCode
      }
    })

    const errMsg = extractFlowError(next)
    if (errMsg) {
      throw new HeadlessAuthError(errMsg, 401)
    }

    if (next.component === 'xak-flow-redirect') {
      this.pendingRegister.delete(registerToken)
      this.registerSendCooldown.delete(session.email)
      try {
        const authUrl = await this.auth.createAuthorizationUrl('web')
        const callbackUrl = await this.followToOidcCallback(authUrl, session.jar, session.origin, clientIp)
        const { user } = await this.auth.handleCallback(callbackUrl)
        return user
      } catch (err) {
        // Fallback if the Authentik enrollment flow didn't attach UserLoginStage or activation policy:
        // OTP verification already succeeded, so activate via API (if configured) and complete sign-in.
        await this.activateUserViaApiIfNeeded(session.email)
        const loginRes = await this.loginWithPassword(session.email, session.password, clientIp)
        if (!loginRes.mfaRequired) {
          return loginRes.user
        }
        throw err
      }
    }

    throw new HeadlessAuthError('注册验证码校验未通过，请重试。', 401)
  }

  async forgotPassword(rawEmail: string, clientIp?: string): Promise<{ ok: true; message: string }> {
    const email = requireValidEmail(rawEmail)
    const origin = this.getAuthentikOrigin()
    const jar = new CookieJar()
    const executorUrl = `${origin}/api/v3/flows/executor/chopchop-recovery/`

    const initial = await this.requestJson(executorUrl, jar, origin, { method: 'GET', clientIp })
    if (initial.component !== 'ak-stage-identification') {
      throw new HeadlessAuthError('密码找回服务暂不可用，请稍后重试。', 503)
    }

    const next = await this.requestJson(executorUrl, jar, origin, {
      method: 'POST',
      clientIp,
      body: {
        component: 'ak-stage-identification',
        uid_field: email
      }
    })

    const errMsg = extractFlowError(next)
    if (errMsg) {
      throw new HeadlessAuthError(errMsg, 400)
    }

    return {
      ok: true,
      message: '重置密码邮件已发送（如该邮箱已注册），请查收邮箱并点击邮件中的链接设置新密码。'
    }
  }

  /**
   * Permanently deletes a ChopChop-only user from Authentik on `DELETE /api/account` (Apple Guideline 5.1.1(v)).
   * Shared-IdP guardrail: if the account is a superuser, service account, or belongs to any other application group,
   * the global Authentik user is NEVER deleted — only removed from the ChopChop user group to revoke ChopChop access.
   */
  async deleteOrRevokeAccount(user: AuthUser): Promise<'deleted' | 'revoked' | 'skipped' | 'not_found'> {
    const apiToken = this.config.authentikApiToken
    if (!apiToken || !this.auth.isOidcConfigured()) {
      return 'skipped'
    }

    const apiOrigin = this.config.authentikApiBaseUrl || this.getAuthentikOrigin()
    const apiHeaders = (hasJsonBody = false): Record<string, string> => ({
      Accept: 'application/json',
      Authorization: `Bearer ${apiToken}`,
      ...(hasJsonBody ? { 'Content-Type': 'application/json' } : {})
    })

    const lookupParams = new URLSearchParams()
    if (user.email?.trim()) {
      lookupParams.set('email', user.email.trim().toLowerCase())
    } else if (user.preferredUsername?.trim()) {
      lookupParams.set('username', user.preferredUsername.trim())
    } else {
      return 'not_found'
    }

    const searchRes = await this.fetchImpl(`${apiOrigin}/api/v3/core/users/?${lookupParams.toString()}`, {
      method: 'GET',
      headers: apiHeaders(false),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    })
    if (!searchRes.ok) {
      throw new HeadlessAuthError(`无法查询认证账号状态（HTTP ${searchRes.status}），请稍后重试。`, 502)
    }
    const payload = (await searchRes.json()) as { results?: AuthentikUserRecord[] }
    const candidates = Array.isArray(payload.results) ? payload.results : []
    const emailLower = user.email?.trim().toLowerCase()
    const target =
      candidates.find(c => c.uid && c.uid === user.id) ??
      (emailLower ? candidates.find(c => c.email?.trim().toLowerCase() === emailLower) : undefined) ??
      candidates[0]

    if (!target) {
      return 'not_found'
    }

    const appGroupName = this.config.authentikAppGroup
    const groupsObj = Array.isArray(target.groups_obj) ? target.groups_obj : []

    if (this.isChopChopOnlyManagedUser(target)) {
      const delRes = await this.fetchImpl(`${apiOrigin}/api/v3/core/users/${target.pk}/`, {
        method: 'DELETE',
        headers: apiHeaders(false),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      })
      if (delRes.status === 404) return 'not_found'
      if (!delRes.ok) {
        throw new HeadlessAuthError(`永久删除认证账号失败（HTTP ${delRes.status}），请稍后重试。`, 502)
      }
      return 'deleted'
    }

    const appGroup = groupsObj.find(g => g.name === appGroupName)
    if (appGroup) {
      const revokeRes = await this.fetchImpl(`${apiOrigin}/api/v3/core/groups/${encodeURIComponent(appGroup.pk)}/remove_user/`, {
        method: 'POST',
        headers: apiHeaders(true),
        body: JSON.stringify({ pk: target.pk }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      })
      if (!revokeRes.ok && revokeRes.status !== 404) {
        throw new HeadlessAuthError(`移除应用访问权限失败（HTTP ${revokeRes.status}），请稍后重试。`, 502)
      }
    }
    return 'revoked'
  }
}
