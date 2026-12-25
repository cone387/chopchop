import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createStores, fakePush, newUserId, at } from './test/pgHarness.js'
import { createChopChopApp, type ChopChopAppContext } from './app.js'
import { loadConfig } from './config.js'

let ctx: ChopChopAppContext
let closeDb: () => Promise<void>
let tempRoot: string

beforeAll(async () => {
  tempRoot = mkdtempSync(join(tmpdir(), 'chopchop-static-'))
  const siteDir = join(tempRoot, 'site')
  const webDir = join(tempRoot, 'web')
  mkdirSync(join(siteDir, 'assets'), { recursive: true })
  mkdirSync(join(webDir, 'assets'), { recursive: true })
  writeFileSync(join(siteDir, 'index.html'), '<!doctype html><title>ChopChop Official Site</title>')
  writeFileSync(join(siteDir, 'assets', 'site.js'), 'console.log("site")')
  writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>ChopChop Web App</title>')
  writeFileSync(join(webDir, 'assets', 'app.js'), 'console.log("app")')

  const stores = await createStores(5)
  closeDb = stores.close
  const config = loadConfig({
    APP_ORIGIN: 'https://chop.example.com',
    SUPPORT_EMAIL: 'help@example.com',
    RATE_LIMIT_PER_MINUTE: '50',
    AI_API_KEY: 'test-key-not-called',
    AI_PARSE_PER_MINUTE: '0',
    AI_PARSE_PER_DAY: '1',
    AI_BASE_URL: 'http://127.0.0.1:1',
    AI_TIMEOUT_MS: '2000',
    DEV_AUTH_BYPASS: 'false'
  })
  ctx = await createChopChopApp({
    config,
    pool: stores.pool,
    push: fakePush().push,
    enableScheduler: false,
    siteDistDir: siteDir,
    webDistDir: webDir
  })
  await ctx.app.ready()
})

afterAll(async () => {
  await ctx.app.close()
  await closeDb()
  rmSync(tempRoot, { recursive: true, force: true })
})

describe('ToC compliance & security hardening', () => {
  it('serves privacy policy and terms of service pages with support email', async () => {
    const privacy = await ctx.app.inject({ method: 'GET', url: '/legal/privacy' })
    expect(privacy.statusCode).toBe(200)
    expect(privacy.headers['content-type']).toContain('text/html')
    expect(privacy.body).toContain('ChopChop 隐私政策')
    expect(privacy.body).toContain('help@example.com')

    const terms = await ctx.app.inject({ method: 'GET', url: '/legal/terms' })
    expect(terms.statusCode).toBe(200)
    expect(terms.body).toContain('ChopChop 服务条款')
  })

  it('enforces strict CORS allowlist', async () => {
    const allowed = await ctx.app.inject({
      method: 'GET',
      url: '/healthz',
      headers: { origin: 'https://chop.example.com' }
    })
    expect(allowed.headers['access-control-allow-origin']).toBe('https://chop.example.com')

    const blocked = await ctx.app.inject({
      method: 'GET',
      url: '/healthz',
      headers: { origin: 'https://evil-attacker.example' }
    })
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('deletes all cloud data, revokes tokens, and disconnects websockets on DELETE /api/account', async () => {
    const targetUser = newUserId()
    const otherUser = newUserId()

    const token = await ctx.auth.issueDeviceToken({ id: targetUser, name: 'Alice' }, 'Desktop')
    const otherToken = await ctx.auth.issueDeviceToken({ id: otherUser, name: 'Bob' }, 'Desktop')

    const task = await ctx.taskStore.create(targetUser, { title: 'Mine', dueAt: at(2026, 12, 22, 10), reminderTimes: [at(2026, 12, 22, 10)] })
    await ctx.reminderStore.createFromClaimed(targetUser, [{ task, reminderAt: at(2026, 12, 22, 10) }])
    await ctx.reminderStore.registerDevice(targetUser, { token: 'expo-tok-1', platform: 'ios' })
    await ctx.reminderStore.updateUserSettings(targetUser, { defaultReminderIntervalMinutes: 10 })
    await ctx.taskStore.create(otherUser, { title: 'Bob task' })

    let wsClosed = false
    ctx.hub.add(targetUser, {
      OPEN: 1,
      readyState: 1,
      send: () => {},
      close: () => { wsClosed = true }
    })

    // Missing confirmation is rejected
    const badReq = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/account',
      headers: { authorization: `Bearer ${token}` },
      payload: {}
    })
    expect(badReq.statusCode).toBe(400)

    // Confirmed deletion wipes everything for targetUser
    const okReq = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/account',
      headers: { authorization: `Bearer ${token}` },
      payload: { confirm: 'DELETE' }
    })
    expect(okReq.statusCode).toBe(200)
    expect(wsClosed).toBe(true)

    // Old device token is immediately invalid
    const meAfter = await ctx.app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { authorization: `Bearer ${token}` }
    })
    expect(meAfter.json().authenticated).toBe(false)

    // Target user's tasks, reminders, push devices are gone
    expect((await ctx.taskStore.list(targetUser, { includeDone: true })).open).toHaveLength(0)
    expect(await ctx.reminderStore.listActive(targetUser)).toHaveLength(0)
    expect(await ctx.reminderStore.listPushDevices(targetUser)).toHaveLength(0)

    // Other user is completely untouched
    const otherMe = await ctx.app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { authorization: `Bearer ${otherToken}` }
    })
    expect(otherMe.json().authenticated).toBe(true)
    expect((await ctx.taskStore.list(otherUser)).open).toHaveLength(1)
  })

  it('falls back to local parser when daily AI quota is exceeded', async () => {
    const u = newUserId()
    const token = await ctx.auth.issueDeviceToken({ id: u }, 'Desktop')
    // First call consumes the daily quota of 1 (and falls back locally because AI_BASE_URL is unreachable)
    const first = await ctx.app.inject({
      method: 'POST',
      url: '/api/tasks/parse',
      headers: { authorization: `Bearer ${token}` },
      payload: { text: '明天下午3点开会 高优' }
    })
    expect(first.statusCode).toBe(200)
    // Second call hits daily quota -> immediately falls back locally with quota header
    const second = await ctx.app.inject({
      method: 'POST',
      url: '/api/tasks/parse',
      headers: { authorization: `Bearer ${token}` },
      payload: { text: '后天交报告' }
    })
    expect(second.statusCode).toBe(200)
    expect(second.headers['x-chopchop-ai-quota']).toBe('exceeded')
    expect(second.json().source).toBe('local')
  })

  it('targeted due-work scheduler query skips idle users without due reminders or recurrence', async () => {
    const idleUser = newUserId()
    const dueUser = newUserId()
    const now = at(2026, 12, 22, 12, 0)
    await ctx.taskStore.create(idleUser, { title: 'Plain open task without reminder' })
    await ctx.taskStore.create(dueUser, { title: 'Due reminder task', dueAt: now - 1000, reminderTimes: [now - 1000] })

    const dueUsers = await ctx.taskStore.listUsersWithDueWork(now)
    expect(dueUsers).toContain(dueUser)
    expect(dueUsers).not.toContain(idleUser)
  })

  it('hosts official marketing site at / and Web SPA at /app without leaking missing assets', async () => {
    const home = await ctx.app.inject({ method: 'GET', url: '/' })
    expect(home.statusCode).toBe(200)
    expect(home.headers['cache-control']).toBe('no-store')
    expect(home.body).toContain('ChopChop Official Site')

    const signedCookie = ctx.auth.signSessionCookie({ id: 'signed-in-user', name: 'Alice' })
    const homeAuthed = await ctx.app.inject({
      method: 'GET',
      url: '/',
      headers: { cookie: `${ctx.auth.cookieName}=${signedCookie}` }
    })
    expect(homeAuthed.statusCode).toBe(302)
    expect(homeAuthed.headers.location).toBe('/app')
    expect(homeAuthed.headers['cache-control']).toBe('no-store')

    const homeTampered = await ctx.app.inject({
      method: 'GET',
      url: '/',
      headers: { cookie: `${ctx.auth.cookieName}=invalid.signature` }
    })
    expect(homeTampered.statusCode).toBe(200)
    expect(homeTampered.body).toContain('ChopChop Official Site')

    const about = await ctx.app.inject({
      method: 'GET',
      url: '/about',
      headers: { cookie: `${ctx.auth.cookieName}=${signedCookie}` }
    })
    expect(about.statusCode).toBe(200)
    expect(about.body).toContain('ChopChop Official Site')

    const siteAsset = await ctx.app.inject({ method: 'GET', url: '/assets/site.js' })
    expect(siteAsset.statusCode).toBe(200)
    expect(siteAsset.body).toContain('console.log("site")')

    const appExact = await ctx.app.inject({ method: 'GET', url: '/app' })
    expect(appExact.statusCode).toBe(200)
    expect(appExact.body).toContain('ChopChop Web App')

    const appSlash = await ctx.app.inject({ method: 'GET', url: '/app/' })
    expect(appSlash.statusCode).toBe(200)
    expect(appSlash.body).toContain('ChopChop Web App')

    const appAsset = await ctx.app.inject({ method: 'GET', url: '/app/assets/app.js' })
    expect(appAsset.statusCode).toBe(200)
    expect(appAsset.body).toContain('console.log("app")')

    const appNested = await ctx.app.inject({ method: 'GET', url: '/app/tasks/today' })
    expect(appNested.statusCode).toBe(200)
    expect(appNested.body).toContain('ChopChop Web App')

    const missingAppAsset = await ctx.app.inject({ method: 'GET', url: '/app/assets/missing.js' })
    expect(missingAppAsset.statusCode).toBe(404)

    const missingApi = await ctx.app.inject({ method: 'GET', url: '/api/nonexistent' })
    expect(missingApi.statusCode).toBe(404)
  })

  it('streams realtime events over SSE (/api/events) for authenticated users', async () => {
    const unauth = await ctx.app.inject({ method: 'GET', url: '/api/events' })
    expect(unauth.statusCode).toBe(401)

    const userId = newUserId()
    const token = await ctx.auth.issueDeviceToken({ id: userId, name: 'SSE User' }, 'iOS')
    const address = await ctx.app.listen({ port: 0, host: '127.0.0.1' })
    const controller = new AbortController()
    const res = await fetch(`${address}/api/events`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    expect(res.headers.get('x-accel-buffering')).toBe('no')

    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    const first = await reader.read()
    const firstText = decoder.decode(first.value)
    expect(firstText).toContain('"type":"connected"')
    expect(firstText).toContain(`"userId":"${userId}"`)

    // Trigger a broadcast via hub and verify SSE delivers it immediately
    ctx.hub.broadcast(userId, { type: 'tasks:changed', revisionAt: 424242 })
    const second = await reader.read()
    const secondText = decoder.decode(second.value)
    expect(secondText).toContain('"type":"tasks:changed"')
    expect(secondText).toContain('424242')

    controller.abort()
    await reader.cancel().catch(() => {})
  })
})
