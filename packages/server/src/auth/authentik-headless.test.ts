import { describe, expect, it, vi } from 'vitest'
import { AuthentikHeadlessService } from './authentik-headless.js'
import { loadConfig } from '../config.js'
import type { AuthService } from './oidc.js'

const config = loadConfig({
  APP_ORIGIN: 'https://gochopchop.com',
  OIDC_ISSUER: 'https://auth.gochopchop.com/application/o/chopchop/',
  OIDC_CLIENT_ID: 'chopchop-test',
  OIDC_CLIENT_SECRET: 'secret',
  OIDC_REDIRECT_URI: 'https://gochopchop.com/auth/callback'
})

function makeFakeAuth(): AuthService {
  return {
    isOidcConfigured: () => true,
    createAuthorizationUrl: vi.fn(async () => 'https://auth.gochopchop.com/application/o/authorize/?client_id=chopchop-test&state=st_123'),
    handleCallback: vi.fn(async (url: URL) => {
      expect(url.searchParams.get('code')).toBe('ak_code_999')
      expect(url.searchParams.get('state')).toBe('st_123')
      return {
        user: { id: 'sub_cone_1', email: 'cone@example.com', name: 'cone', preferredUsername: 'cone' },
        clientType: 'web' as const
      }
    })
  } as unknown as AuthService
}

describe('AuthentikHeadlessService (email-only + native Email OTP)', () => {
  it('enforces email-only login and completes password login via Authentik Flow Executor + silent OIDC', async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? 'GET'
      const headers = new Headers()

      if (url.startsWith('https://auth.gochopchop.com/application/o/authorize/?client_id=')) {
        headers.set('set-cookie', 'authentik_session=sess_1; Path=/; HttpOnly')
        headers.set('location', '/if/flow/chopchop-authentication/?next=%2Fapplication%2Fo%2Fauthorize%2F%3Fdone%3D1')
        return new Response(null, { status: 302, headers })
      }
      if (url.startsWith('https://auth.gochopchop.com/api/v3/flows/executor/chopchop-authentication/') && method === 'GET') {
        expect((init?.headers as Record<string, string>)?.Cookie).toContain('authentik_session=sess_1')
        return new Response(JSON.stringify({ component: 'ak-stage-identification', password_fields: true }), { status: 200 })
      }
      if (url.startsWith('https://auth.gochopchop.com/api/v3/flows/executor/chopchop-authentication/') && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as { uid_field: string; password: string }
        if (body.password !== 'GoodPass123') {
          return new Response(JSON.stringify({
            component: 'ak-stage-identification',
            response_errors: { non_field_errors: [{ string: 'Failed to authenticate.', code: 'invalid' }] }
          }), { status: 200 })
        }
        headers.set('set-cookie', 'authentik_session=sess_authed; Path=/; HttpOnly')
        return new Response(JSON.stringify({
          component: 'xak-flow-redirect',
          to: '/application/o/authorize/?done=1'
        }), { status: 200, headers })
      }
      if (url === 'https://auth.gochopchop.com/application/o/authorize/?done=1') {
        expect((init?.headers as Record<string, string>)?.Cookie).toContain('authentik_session=sess_authed')
        headers.set('location', 'https://gochopchop.com/auth/callback?code=ak_code_999&state=st_123')
        return new Response(null, { status: 302, headers })
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`)
    }) as unknown as typeof fetch

    const svc = new AuthentikHeadlessService(config, makeFakeAuth(), mockFetch)

    // Non-email usernames are rejected
    await expect(svc.loginWithPassword('cone', 'GoodPass123')).rejects.toThrow('请输入正确的邮箱地址')
    await expect(svc.forgotPassword('cone')).rejects.toThrow('请输入正确的邮箱地址')

    // Wrong password returns localized error
    await expect(svc.loginWithPassword('cone@example.com', 'WrongPass')).rejects.toThrow('邮箱或密码不正确')

    // Valid email + password succeeds
    const ok = await svc.loginWithPassword('Cone@Example.com', 'GoodPass123', '1.2.3.4')
    expect(ok).toEqual({
      mfaRequired: false,
      user: { id: 'sub_cone_1', email: 'cone@example.com', name: 'cone', preferredUsername: 'cone' }
    })
  })

  it('supports Authentik native Email OTP login (with HTTP 302 stage transitions)', async () => {
    let selectedChallenge = false
    let otpStep: 'ident' | 'validate' | 'email_setup' | 'done' = 'ident'
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? 'GET'
      const headers = new Headers()

      if (url === 'https://auth.gochopchop.com/api/v3/flows/executor/chopchop-otp-login/' && method === 'GET') {
        if (otpStep === 'ident') {
          headers.set('set-cookie', 'authentik_session=otp_sess; Path=/')
          return new Response(JSON.stringify({ component: 'ak-stage-identification' }), { status: 200, headers })
        }
        if (otpStep === 'validate') {
          return new Response(JSON.stringify({
            component: 'ak-stage-authenticator-validate',
            device_challenges: [{ device_class: 'email', device_uid: '42', challenge: { email: 'e***@example.com' } }]
          }), { status: 200 })
        }
        if (otpStep === 'email_setup') {
          return new Response(JSON.stringify({
            component: 'ak-stage-authenticator-email',
            email_required: false
          }), { status: 200 })
        }
        headers.set('set-cookie', 'authentik_session=otp_authed; Path=/')
        return new Response(JSON.stringify({ component: 'xak-flow-redirect', to: '/if/user/' }), { status: 200, headers })
      }
      if (url === 'https://auth.gochopchop.com/api/v3/flows/executor/chopchop-otp-login/' && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        if (body.component === 'ak-stage-identification') {
          if (body.uid_field === 'existing@example.com') {
            otpStep = 'validate'
            headers.set('location', '/api/v3/flows/executor/chopchop-otp-login/')
            return new Response(null, { status: 302, headers })
          }
          if (body.uid_field === 'firsttime@example.com') {
            otpStep = 'email_setup'
            headers.set('location', '/api/v3/flows/executor/chopchop-otp-login/')
            return new Response(null, { status: 302, headers })
          }
          return new Response(JSON.stringify({
            component: 'ak-stage-identification',
            response_errors: { uid_field: [{ string: 'Failed to authenticate.' }] }
          }), { status: 200 })
        }
        if (body.component === 'ak-stage-authenticator-validate' && body.selected_challenge) {
          selectedChallenge = true
          return new Response(JSON.stringify({
            component: 'ak-stage-authenticator-validate',
            response_errors: { non_field_errors: [{ string: 'Empty response', code: 'invalid' }] }
          }), { status: 200 })
        }
        if ((body.component === 'ak-stage-authenticator-validate' || body.component === 'ak-stage-authenticator-email') && body.code) {
          if (body.code !== '123456') {
            return new Response(JSON.stringify({
              component: body.component,
              response_errors: { code: [{ string: 'Invalid code' }] }
            }), { status: 200 })
          }
          otpStep = 'done'
          headers.set('location', '/api/v3/flows/executor/chopchop-otp-login/')
          return new Response(null, { status: 302, headers })
        }
      }
      if (url.startsWith('https://auth.gochopchop.com/application/o/authorize/?client_id=')) {
        expect((init?.headers as Record<string, string>)?.Cookie).toContain('authentik_session=otp_authed')
        headers.set('location', 'https://gochopchop.com/auth/callback?code=ak_code_999&state=st_123')
        return new Response(null, { status: 302, headers })
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`)
    }) as unknown as typeof fetch

    const svc = new AuthentikHeadlessService(config, makeFakeAuth(), mockFetch)

    // Unknown email rejected with 404
    otpStep = 'ident'
    await expect(svc.sendLoginOtp('nobody@example.com')).rejects.toThrow('该邮箱尚未注册')

    // Returning user with EmailDevice
    otpStep = 'ident'
    const send1 = await svc.sendLoginOtp('existing@example.com')
    expect(selectedChallenge).toBe(true)
    expect(send1.otpToken).toBeTruthy()
    await expect(svc.sendLoginOtp('existing@example.com')).rejects.toThrow('验证码发送太频繁')
    await expect(svc.verifyLoginOtp(send1.otpToken, '000000')).rejects.toThrow('验证码不正确')
    const user1 = await svc.verifyLoginOtp(send1.otpToken, '123456')
    expect(user1.id).toBe('sub_cone_1')

    // First-time user without EmailDevice yet
    otpStep = 'ident'
    const send2 = await svc.sendLoginOtp('firsttime@example.com')
    const user2 = await svc.verifyLoginOtp(send2.otpToken, '123456')
    expect(user2.id).toBe('sub_cone_1')
  })

  it('registers strictly using email as username and supports forgot-password', async () => {
    let submittedUsername = ''
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? 'GET'

      if (url === 'https://auth.gochopchop.com/api/v3/flows/executor/chopchop-enrollment/' && method === 'GET') {
        return new Response(JSON.stringify({ component: 'ak-stage-prompt' }), { status: 200 })
      }
      if (url === 'https://auth.gochopchop.com/api/v3/flows/executor/chopchop-enrollment/' && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as { username: string; email: string }
        submittedUsername = body.username
        return new Response(JSON.stringify({ component: 'ak-stage-email' }), { status: 200 })
      }
      if (url === 'https://auth.gochopchop.com/api/v3/flows/executor/chopchop-recovery/' && method === 'GET') {
        return new Response(JSON.stringify({ component: 'ak-stage-identification' }), { status: 200 })
      }
      if (url === 'https://auth.gochopchop.com/api/v3/flows/executor/chopchop-recovery/' && method === 'POST') {
        return new Response(JSON.stringify({ component: 'ak-stage-email' }), { status: 200 })
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`)
    }) as unknown as typeof fetch

    const svc = new AuthentikHeadlessService(config, makeFakeAuth(), mockFetch)
    const reg = await svc.register({ email: 'NewUser@Example.com', password: 'StrongPass123', name: 'New' })
    expect(reg.requiresEmailVerification).toBe(true)
    expect(submittedUsername).toBe('newuser@example.com')

    const rec = await svc.forgotPassword('cone@example.com')
    expect(rec.ok).toBe(true)
  })
})
