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

  it('registers strictly using email as username (legacy email-link fallback) and supports forgot-password', async () => {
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
    expect(reg.verificationMethod).toBe('link')
    expect(reg.requiresEmailVerification).toBe(true)
    expect(submittedUsername).toBe('newuser@example.com')

    const rec = await svc.forgotPassword('cone@example.com')
    expect(rec.ok).toBe(true)
  })

  it('supports in-app 6-digit Email OTP registration with automatic OIDC sign-in', async () => {
    let step: 'prompt' | 'otp' | 'done' = 'prompt'
    let submittedUsername = ''
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? 'GET'
      const headers = new Headers()

      if (url === 'https://auth.gochopchop.com/api/v3/flows/executor/chopchop-enrollment/' && method === 'GET') {
        if (step === 'prompt') {
          headers.set('set-cookie', 'authentik_session=reg_sess; Path=/')
          return new Response(JSON.stringify({ component: 'ak-stage-prompt' }), { status: 200, headers })
        }
        if (step === 'otp') {
          return new Response(JSON.stringify({ component: 'ak-stage-authenticator-email', email_required: false }), { status: 200 })
        }
        headers.set('set-cookie', 'authentik_session=reg_authed; Path=/')
        return new Response(JSON.stringify({ component: 'xak-flow-redirect', to: '/if/user/' }), { status: 200, headers })
      }
      if (url === 'https://auth.gochopchop.com/api/v3/flows/executor/chopchop-enrollment/' && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        if (body.component === 'ak-stage-prompt') {
          submittedUsername = String(body.username)
          step = 'otp'
          headers.set('location', '/api/v3/flows/executor/chopchop-enrollment/')
          return new Response(null, { status: 302, headers })
        }
        if (body.component === 'ak-stage-authenticator-email') {
          if (body.code !== '654321') {
            return new Response(JSON.stringify({
              component: 'ak-stage-authenticator-email',
              response_errors: { code: [{ string: 'Invalid code' }] }
            }), { status: 200 })
          }
          step = 'done'
          headers.set('location', '/api/v3/flows/executor/chopchop-enrollment/')
          return new Response(null, { status: 302, headers })
        }
      }
      if (url.startsWith('https://auth.gochopchop.com/application/o/authorize/?client_id=')) {
        expect((init?.headers as Record<string, string>)?.Cookie).toContain('authentik_session=reg_authed')
        headers.set('location', 'https://gochopchop.com/auth/callback?code=ak_code_999&state=st_123')
        return new Response(null, { status: 302, headers })
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`)
    }) as unknown as typeof fetch

    const svc = new AuthentikHeadlessService(config, makeFakeAuth(), mockFetch)
    const reg = await svc.register({ email: 'Fresh@Example.com', password: 'StrongPass123', name: 'Fresh' })
    expect(reg.verificationMethod).toBe('otp')
    expect(reg.registerToken).toBeTruthy()
    expect(submittedUsername).toBe('fresh@example.com')

    // Cooldown prevents spamming register OTP
    await expect(
      svc.register({ email: 'fresh@example.com', password: 'StrongPass123' })
    ).rejects.toThrow('验证码发送太频繁')

    // Wrong 6-digit code fails without invalidating the session so user can retry
    await expect(svc.verifyRegisterOtp(reg.registerToken!, '000000')).rejects.toThrow('验证码不正确')

    // Valid 6-digit code completes enrollment and returns authenticated AuthUser
    const user = await svc.verifyRegisterOtp(reg.registerToken!, '654321')
    expect(user.id).toBe('sub_cone_1')
  })

  it('cleans up stale unverified ChopChop-only users on re-register and falls back to API activation + password login when flow lacks UserLoginStage', async () => {
    const configWithToken = loadConfig({
      APP_ORIGIN: 'https://gochopchop.com',
      OIDC_ISSUER: 'https://auth.gochopchop.com/application/o/chopchop/',
      OIDC_CLIENT_ID: 'chopchop-test',
      OIDC_CLIENT_SECRET: 'secret',
      OIDC_REDIRECT_URI: 'https://gochopchop.com/auth/callback',
      AUTHENTIK_API_TOKEN: 'ak_service_token_123',
      AUTHENTIK_APP_GROUP: 'chopchop-users'
    })

    let userExistsAsInactive = true
    let activatedViaPatch = false
    const calls: string[] = []
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? 'GET'
      const headers = new Headers()
      calls.push(`${method} ${url}`)

      if (url === 'https://auth.gochopchop.com/api/v3/core/users/?email=retry%40gochopchop.com' && method === 'GET') {
        return new Response(JSON.stringify({
          results: userExistsAsInactive
            ? [{
                pk: 99,
                username: 'retry@gochopchop.com',
                email: 'retry@gochopchop.com',
                is_active: false,
                last_login: null,
                type: 'internal',
                is_superuser: false,
                groups_obj: [{ pk: 'grp-chopchop', name: 'chopchop-users', is_superuser: false }]
              }]
            : [{
                pk: 100,
                username: 'retry@gochopchop.com',
                email: 'retry@gochopchop.com',
                is_active: activatedViaPatch,
                last_login: null,
                type: 'internal',
                is_superuser: false,
                groups_obj: [{ pk: 'grp-chopchop', name: 'chopchop-users', is_superuser: false }]
              }]
        }), { status: 200 })
      }
      if (url === 'https://auth.gochopchop.com/api/v3/core/users/99/' && method === 'DELETE') {
        userExistsAsInactive = false
        return new Response(null, { status: 204 })
      }
      if (url === 'https://auth.gochopchop.com/api/v3/core/users/100/' && method === 'PATCH') {
        expect(JSON.parse(String(init?.body))).toEqual({ is_active: true })
        activatedViaPatch = true
        return new Response(JSON.stringify({ pk: 100, is_active: true }), { status: 200 })
      }
      if (url === 'https://auth.gochopchop.com/api/v3/flows/executor/chopchop-enrollment/' && method === 'GET') {
        headers.set('set-cookie', 'authentik_session=reg_nologin; Path=/')
        return new Response(JSON.stringify({ component: 'ak-stage-prompt' }), { status: 200, headers })
      }
      if (url === 'https://auth.gochopchop.com/api/v3/flows/executor/chopchop-enrollment/' && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        if (body.component === 'ak-stage-prompt') {
          return new Response(JSON.stringify({ component: 'ak-stage-authenticator-email', email_required: false }), { status: 200 })
        }
        if (body.component === 'ak-stage-authenticator-email' && body.code === '112233') {
          return new Response(JSON.stringify({ component: 'xak-flow-redirect', to: '/' }), { status: 200 })
        }
      }
      if (url.startsWith('https://auth.gochopchop.com/application/o/authorize/?client_id=')) {
        // Without UserLoginStage, reg_nologin session is not authenticated and redirects to login flow.
        headers.set('set-cookie', 'authentik_session=login_sess; Path=/')
        headers.set('location', '/if/flow/chopchop-authentication/?next=%2Fapplication%2Fo%2Fauthorize%2F%3Fdone%3D1')
        return new Response(null, { status: 302, headers })
      }
      if (url.startsWith('https://auth.gochopchop.com/api/v3/flows/executor/chopchop-authentication/') && method === 'GET') {
        return new Response(JSON.stringify({ component: 'ak-stage-identification', password_fields: true }), { status: 200 })
      }
      if (url.startsWith('https://auth.gochopchop.com/api/v3/flows/executor/chopchop-authentication/') && method === 'POST') {
        expect(activatedViaPatch).toBe(true)
        headers.set('set-cookie', 'authentik_session=login_authed; Path=/')
        return new Response(JSON.stringify({ component: 'xak-flow-redirect', to: '/application/o/authorize/?done=1' }), { status: 200, headers })
      }
      if (url === 'https://auth.gochopchop.com/application/o/authorize/?done=1') {
        headers.set('location', 'https://gochopchop.com/auth/callback?code=ak_code_999&state=st_123')
        return new Response(null, { status: 302, headers })
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`)
    }) as unknown as typeof fetch

    const svc = new AuthentikHeadlessService(configWithToken, makeFakeAuth(), mockFetch)
    const reg = await svc.register({ email: 'retry@gochopchop.com', password: 'StrongPass123' })
    expect(calls).toContain('DELETE https://auth.gochopchop.com/api/v3/core/users/99/')
    expect(reg.verificationMethod).toBe('otp')

    const user = await svc.verifyRegisterOtp(reg.registerToken!, '112233')
    expect(activatedViaPatch).toBe(true)
    expect(user.id).toBe('sub_cone_1')
  })

  it('permanently deletes ChopChop-only users from Authentik and protects shared/admin users', async () => {
    const configWithToken = loadConfig({
      APP_ORIGIN: 'https://gochopchop.com',
      OIDC_ISSUER: 'https://auth.gochopchop.com/application/o/chopchop/',
      OIDC_CLIENT_ID: 'chopchop-test',
      OIDC_CLIENT_SECRET: 'secret',
      OIDC_REDIRECT_URI: 'https://gochopchop.com/auth/callback',
      AUTHENTIK_API_TOKEN: 'ak_service_token_123',
      AUTHENTIK_APP_GROUP: 'chopchop-users'
    })

    const calls: string[] = []
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? 'GET'
      expect((init?.headers as Record<string, string>)?.Authorization).toBe('Bearer ak_service_token_123')
      calls.push(`${method} ${url}`)

      if (url === 'https://auth.gochopchop.com/api/v3/core/users/?email=delete%40gochopchop.com' && method === 'GET') {
        return new Response(JSON.stringify({
          results: [{
            pk: 14,
            username: 'delete@gochopchop.com',
            email: 'delete@gochopchop.com',
            uid: 'uid_delete_14',
            type: 'internal',
            is_superuser: false,
            groups_obj: [{ pk: 'grp-chopchop', name: 'chopchop-users', is_superuser: false }]
          }]
        }), { status: 200 })
      }
      if (url === 'https://auth.gochopchop.com/api/v3/core/users/14/' && method === 'DELETE') {
        return new Response(null, { status: 204 })
      }
      if (url === 'https://auth.gochopchop.com/api/v3/core/users/?email=multi%40example.com' && method === 'GET') {
        return new Response(JSON.stringify({
          results: [{
            pk: 7,
            username: 'multi@example.com',
            email: 'multi@example.com',
            uid: 'uid_multi_7',
            type: 'internal',
            is_superuser: false,
            groups_obj: [
              { pk: 'grp-chopchop', name: 'chopchop-users', is_superuser: false },
              { pk: 'grp-other', name: 'serpent-users', is_superuser: false }
            ]
          }]
        }), { status: 200 })
      }
      if (url === 'https://auth.gochopchop.com/api/v3/core/groups/grp-chopchop/remove_user/' && method === 'POST') {
        expect(JSON.parse(String(init?.body))).toEqual({ pk: 7 })
        return new Response(null, { status: 204 })
      }
      if (url === 'https://auth.gochopchop.com/api/v3/core/users/?email=admin%40example.com' && method === 'GET') {
        return new Response(JSON.stringify({
          results: [{
            pk: 1,
            username: 'admin',
            email: 'admin@example.com',
            uid: 'uid_admin_1',
            type: 'internal',
            is_superuser: true,
            groups_obj: [{ pk: 'grp-admins', name: 'authentik Admins', is_superuser: true }]
          }]
        }), { status: 200 })
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`)
    }) as unknown as typeof fetch

    const svc = new AuthentikHeadlessService(configWithToken, makeFakeAuth(), mockFetch)

    // Standard ChopChop-only user is permanently deleted in Authentik
    expect(await svc.deleteOrRevokeAccount({ id: 'uid_delete_14', email: 'delete@gochopchop.com' })).toBe('deleted')
    expect(calls).toContain('DELETE https://auth.gochopchop.com/api/v3/core/users/14/')

    // Shared multi-app user is NOT deleted, only removed from chopchop-users
    expect(await svc.deleteOrRevokeAccount({ id: 'uid_multi_7', email: 'multi@example.com' })).toBe('revoked')
    expect(calls).toContain('POST https://auth.gochopchop.com/api/v3/core/groups/grp-chopchop/remove_user/')
    expect(calls).not.toContain('DELETE https://auth.gochopchop.com/api/v3/core/users/7/')

    // Superuser is NEVER deleted
    expect(await svc.deleteOrRevokeAccount({ id: 'uid_admin_1', email: 'admin@example.com' })).toBe('revoked')
    expect(calls).not.toContain('DELETE https://auth.gochopchop.com/api/v3/core/users/1/')

    // Without API token configured, returns skipped cleanly
    const svcNoToken = new AuthentikHeadlessService(config, makeFakeAuth(), mockFetch)
    expect(await svcNoToken.deleteOrRevokeAccount({ id: 'uid_delete_14', email: 'delete@gochopchop.com' })).toBe('skipped')
  })
})
