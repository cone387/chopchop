import * as oidc from 'openid-client'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Pool } from 'pg'
import type { FastifyRequest } from 'fastify'
import type { AuthUser } from '@chopchop/shared'
import type { ServerConfig } from '../config.js'

const SESSION_COOKIE_NAME = 'chopchop_session'
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days
const DEVICE_TOKEN_TTL_MS = 180 * 24 * 60 * 60 * 1000 // 180 days
const EXCHANGE_CODE_TTL_MS = 5 * 60 * 1000 // 5 min

interface PendingOidcFlow {
  codeVerifier: string
  clientType: 'web' | 'desktop' | 'mobile'
  redirectTo?: string
  desktopPort?: number
  /** Opaque value from the desktop app, echoed back on the loopback redirect so the app can reject forged callbacks. */
  desktopState?: string
  expiresAt: number
}

const WS_TICKET_TTL_MS = 60 * 1000

interface WsTicket {
  user: AuthUser
  expiresAt: number
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export class AuthService {
  private oidcConfig: oidc.Configuration | null = null
  private oidcInitPromise: Promise<oidc.Configuration | null> | null = null
  private readonly pendingFlows = new Map<string, PendingOidcFlow>()
  private readonly wsTickets = new Map<string, WsTicket>()

  constructor(
    private readonly config: ServerConfig,
    private readonly pool: Pool
  ) {}

  get cookieName(): string {
    return SESSION_COOKIE_NAME
  }

  isOidcConfigured(): boolean {
    return Boolean(this.config.oidcIssuer && this.config.oidcClientId && this.config.oidcRedirectUri)
  }

  private async getOidcConfig(): Promise<oidc.Configuration | null> {
    if (!this.isOidcConfigured()) return null
    if (this.oidcConfig) return this.oidcConfig
    if (!this.oidcInitPromise) {
      this.oidcInitPromise = (async () => {
        const issuerUrl = new URL(this.config.oidcIssuer!)
        const cfg = await oidc.discovery(
          issuerUrl,
          this.config.oidcClientId!,
          this.config.oidcClientSecret || undefined
        )
        this.oidcConfig = cfg
        return cfg
      })().catch(err => {
        this.oidcInitPromise = null
        throw err
      })
    }
    return this.oidcInitPromise
  }

  async createAuthorizationUrl(clientType: 'web' | 'desktop' | 'mobile', redirectTo?: string, desktopPort?: number, desktopState?: string): Promise<string> {
    const cfg = await this.getOidcConfig()
    if (!cfg || !this.config.oidcRedirectUri) {
      throw new Error('OIDC 尚未配置。')
    }
    const state = oidc.randomState()
    const codeVerifier = oidc.randomPKCECodeVerifier()
    const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier)

    const now = Date.now()
    for (const [k, v] of this.pendingFlows.entries()) {
      if (v.expiresAt < now) this.pendingFlows.delete(k)
    }
    const validPort = desktopPort && Number.isInteger(desktopPort) && desktopPort >= 1024 && desktopPort <= 65535 ? desktopPort : undefined
    const validDesktopState = typeof desktopState === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(desktopState) ? desktopState : undefined
    this.pendingFlows.set(state, {
      codeVerifier,
      clientType,
      redirectTo,
      desktopPort: validPort,
      desktopState: validDesktopState,
      expiresAt: now + 10 * 60 * 1000
    })

    const url = oidc.buildAuthorizationUrl(cfg, {
      redirect_uri: this.config.oidcRedirectUri,
      scope: 'openid email profile',
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state
    })
    return url.href
  }

  async handleCallback(callbackUrl: URL): Promise<{ user: AuthUser; clientType: 'web' | 'desktop' | 'mobile'; redirectTo?: string; desktopPort?: number; desktopState?: string }> {
    const cfg = await this.getOidcConfig()
    if (!cfg) throw new Error('OIDC 尚未配置。')

    const state = callbackUrl.searchParams.get('state')
    if (!state) throw new Error('缺少 OIDC state 参数。')
    const flow = this.pendingFlows.get(state)
    this.pendingFlows.delete(state)
    if (!flow || flow.expiresAt < Date.now()) {
      throw new Error('登录状态已过期，请重新登录。')
    }

    const tokens = await oidc.authorizationCodeGrant(cfg, callbackUrl, {
      pkceCodeVerifier: flow.codeVerifier,
      expectedState: state
    })
    const claims = tokens.claims()
    if (!claims?.sub) throw new Error('未能从 Authentik 获取用户标识。')

    const user: AuthUser = {
      id: String(claims.sub),
      ...(typeof claims.email === 'string' ? { email: claims.email } : {}),
      ...(typeof claims.name === 'string' ? { name: claims.name } : {}),
      ...(typeof claims.preferred_username === 'string' ? { preferredUsername: claims.preferred_username } : {})
    }
    return { user, clientType: flow.clientType, redirectTo: flow.redirectTo, desktopPort: flow.desktopPort, desktopState: flow.desktopState }
  }

  signSessionCookie(user: AuthUser): string {
    const payload = Buffer.from(JSON.stringify({
      user,
      exp: Date.now() + SESSION_TTL_MS
    })).toString('base64url')
    const sig = createHmac('sha256', this.config.sessionSecret).update(payload).digest('base64url')
    return `${payload}.${sig}`
  }

  verifySessionCookie(raw: string | undefined): AuthUser | null {
    if (!raw) return null
    const parts = raw.split('.')
    if (parts.length !== 2) return null
    const [payload, sig] = parts
    const expected = createHmac('sha256', this.config.sessionSecret).update(payload).digest('base64url')
    const a = Buffer.from(sig)
    const b = Buffer.from(expected)
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null
    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { user: AuthUser; exp: number }
      if (!parsed.user?.id || !Number.isFinite(parsed.exp) || parsed.exp < Date.now()) return null
      return parsed.user
    } catch {
      return null
    }
  }

  async createExchangeCode(user: AuthUser): Promise<string> {
    const code = randomBytes(24).toString('base64url')
    const hash = sha256Hex(code)
    const expiresAt = Date.now() + EXCHANGE_CODE_TTL_MS
    await this.pool.query(
      `INSERT INTO auth_exchange_codes (code_hash, user_id, email, name, preferred_username, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [hash, user.id, user.email ?? null, user.name ?? null, user.preferredUsername ?? null, expiresAt]
    )
    return code
  }

  async exchangeCodeForDeviceToken(code: string, deviceName?: string): Promise<{ token: string; user: AuthUser }> {
    const hash = sha256Hex(code)
    const now = Date.now()
    const res = await this.pool.query(
      `DELETE FROM auth_exchange_codes WHERE code_hash = $1 AND expires_at >= $2 RETURNING *`,
      [hash, now]
    )
    const row = res.rows[0]
    if (!row) throw new Error('登录凭证无效或已过期，请重新登录。')

    const user: AuthUser = {
      id: row.user_id,
      ...(row.email ? { email: row.email } : {}),
      ...(row.name ? { name: row.name } : {}),
      ...(row.preferred_username ? { preferredUsername: row.preferred_username } : {})
    }
    const token = await this.issueDeviceToken(user, deviceName)
    return { token, user }
  }

  async issueDeviceToken(user: AuthUser, deviceName?: string): Promise<string> {
    const token = `cc_${randomBytes(32).toString('base64url')}`
    const hash = sha256Hex(token)
    const now = Date.now()
    await this.pool.query(
      `INSERT INTO device_tokens (token_hash, user_id, email, name, preferred_username, device_name, created_at, last_used_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8)`,
      [hash, user.id, user.email ?? null, user.name ?? null, user.preferredUsername ?? null, deviceName ?? null, now, now + DEVICE_TOKEN_TTL_MS]
    )
    return token
  }

  async revokeDeviceToken(token: string): Promise<void> {
    await this.pool.query(`DELETE FROM device_tokens WHERE token_hash = $1`, [sha256Hex(token)])
  }

  async verifyDeviceToken(token: string): Promise<AuthUser | null> {
    if (!token) return null
    const hash = sha256Hex(token)
    const now = Date.now()
    const res = await this.pool.query(
      `SELECT user_id, email, name, preferred_username, expires_at FROM device_tokens WHERE token_hash = $1`,
      [hash]
    )
    const row = res.rows[0]
    if (!row || Number(row.expires_at) < now) return null
    void this.pool.query(`UPDATE device_tokens SET last_used_at = $2 WHERE token_hash = $1`, [hash, now]).catch(() => {})
    return {
      id: row.user_id,
      ...(row.email ? { email: row.email } : {}),
      ...(row.name ? { name: row.name } : {}),
      ...(row.preferred_username ? { preferredUsername: row.preferred_username } : {})
    }
  }

  /** Issues a short-lived, single-use ticket for opening the realtime WebSocket without putting the device token in a URL. */
  issueWsTicket(user: AuthUser): string {
    const now = Date.now()
    for (const [k, v] of this.wsTickets.entries()) {
      if (v.expiresAt < now) this.wsTickets.delete(k)
    }
    const ticket = randomBytes(24).toString('base64url')
    this.wsTickets.set(sha256Hex(ticket), { user, expiresAt: now + WS_TICKET_TTL_MS })
    return ticket
  }

  consumeWsTicket(ticket: string): AuthUser | null {
    if (!ticket) return null
    const key = sha256Hex(ticket)
    const entry = this.wsTickets.get(key)
    this.wsTickets.delete(key)
    if (!entry || entry.expiresAt < Date.now()) return null
    return entry.user
  }

  /** WebSocket handshake auth: ticket (preferred), legacy `?token=` (older desktop / mobile builds), then cookie/header. */
  async authenticateWebSocket(req: FastifyRequest): Promise<AuthUser | null> {
    const query = (req.query as Record<string, unknown> | undefined) ?? {}
    if (typeof query.ticket === 'string') {
      const user = this.consumeWsTicket(query.ticket)
      if (user) return user
    }
    if (typeof query.token === 'string') {
      const user = await this.verifyDeviceToken(query.token)
      if (user) return user
    }
    return this.authenticateRequest(req)
  }

  /** HTTP auth: Bearer device token, then session cookie. Tokens in query strings are NOT accepted here. */
  async authenticateRequest(req: FastifyRequest): Promise<AuthUser | null> {
    const authHeader = req.headers.authorization
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim()
      const user = await this.verifyDeviceToken(token)
      if (user) return user
    }
    const cookieVal = req.cookies?.[SESSION_COOKIE_NAME]
    const cookieUser = this.verifySessionCookie(cookieVal)
    if (cookieUser) return cookieUser

    if (this.config.devAuthBypass) {
      return { id: this.config.devUserId, name: 'Dev User', preferredUsername: this.config.devUserId }
    }
    return null
  }
}
