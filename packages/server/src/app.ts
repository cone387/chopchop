import Fastify, { type FastifyInstance, type FastifyRequest, type FastifyReply } from 'fastify'
import cookie from '@fastify/cookie'
import cors from '@fastify/cors'
import fastifyStatic from '@fastify/static'
import websocket from '@fastify/websocket'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Pool } from 'pg'
import type Redis from 'ioredis'
import {
  parseTaskLocally,
  type AuthUser,
  type DashboardRange,
  type PersistentReminderActionInput,
  type PushDeviceRegistration,
  type TaskCreateInput,
  type TaskListOptions,
  type TaskParseRequest,
  type TaskSelectFieldInput,
  type TaskSelectFieldUpdateInput,
  type TaskStatus,
  type TaskStatusScope,
  type TaskUISettings,
  type TaskUpdateInput,
  type TaskViewInput
} from '@chopchop/shared'
import type { ServerConfig } from './config.js'
import { PostgresTaskStore } from './db/task-store.js'
import { PostgresReminderStore } from './db/reminder-store.js'
import { AuthService } from './auth/oidc.js'
import { AuthentikHeadlessService } from './auth/authentik-headless.js'
import { RealtimeHub } from './realtime/hub.js'
import { ExpoPushDispatcher, type PushDispatcher } from './push/expo.js'
import { startServerScheduler, type SchedulerHandle } from './scheduler.js'
import { parseTaskWithAi } from './ai/task-parser.js'
import { RateLimiter } from './security/rate-limit.js'
import { renderPrivacyPolicyHtml, renderTermsOfServiceHtml } from './legal.js'

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser
  }
}

export interface ChopChopAppContext {
  app: FastifyInstance
  taskStore: PostgresTaskStore
  reminderStore: PostgresReminderStore
  auth: AuthService
  hub: RealtimeHub
  scheduler: SchedulerHandle | null
}

export async function createChopChopApp(options: {
  config: ServerConfig
  pool: Pool
  redis?: Redis | null
  push?: PushDispatcher
  headlessFetch?: typeof fetch
  enableScheduler?: boolean
  siteDistDir?: string
  webDistDir?: string
}): Promise<ChopChopAppContext> {
  const { config, pool } = options
  const app = Fastify({ logger: true, bodyLimit: 12 * 1024 * 1024 })

  await app.register(cookie)
  const allowedOrigins = new Set(config.corsOrigins)
  await app.register(cors, {
    origin: (origin, cb) => {
      // Allow non-browser / native mobile / packaged Electron file:// renderer requests (no Origin or 'null')
      if (!origin || origin === 'null' || origin.startsWith('file://')) {
        cb(null, true)
        return
      }
      const normalized = origin.replace(/\/+$/, '')
      if (allowedOrigins.has(normalized)) {
        cb(null, true)
        return
      }
      if (config.devAuthBypass && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)) {
        cb(null, true)
        return
      }
      cb(null, false)
    },
    credentials: true
  })
  await app.register(websocket)

  const rateLimiter = new RateLimiter(options.redis, `${config.redisPrefix}rl:`)
  if (config.rateLimitPerMinute > 0) {
    app.addHook('onRequest', async (req, reply) => {
      const path = req.url.split('?')[0]
      const isAuth = path.startsWith('/auth/')
      const isApi = path.startsWith('/api/')
      if (!isAuth && !isApi) return
      const ip = req.ip || 'unknown'
      const limit = isAuth ? Math.min(config.rateLimitPerMinute, 30) : config.rateLimitPerMinute
      const res = await rateLimiter.check(`${isAuth ? 'auth' : 'api'}:${ip}`, limit, 60_000)
      if (!res.allowed) {
        reply
          .code(429)
          .header('Retry-After', String(res.retryAfterSeconds))
          .send({ error: '请求过于频繁，请稍后再试。' })
      }
    })
  }

  const taskStore = new PostgresTaskStore(pool)
  const reminderStore = new PostgresReminderStore(pool, config.defaultReminderIntervalMinutes)
  const auth = new AuthService(config, pool)
  const headlessAuth = new AuthentikHeadlessService(config, auth, options.headlessFetch)
  const hub = new RealtimeHub()
  const push = options.push ?? new ExpoPushDispatcher(config.expoPushAccessToken)

  const broadcastTasksChanged = (userId: string) => {
    hub.broadcast(userId, { type: 'tasks:changed', revisionAt: Date.now() })
  }

  const broadcastRemindersChanged = async (userId: string) => {
    const [reminders, activeCount] = await Promise.all([
      reminderStore.listActive(userId),
      reminderStore.listPendingAlertCount(userId)
    ])
    hub.broadcast(userId, { type: 'reminders:changed', activeCount, reminders })
  }

  const requireAuth = async (req: FastifyRequest, reply: FastifyReply) => {
    const user = await auth.authenticateRequest(req)
    if (!user) {
      reply.code(401).send({ error: '未登录或登录已过期。' })
      return
    }
    req.authUser = user
  }

  app.setErrorHandler((err, _req, reply) => {
    const status = (err as { statusCode?: number }).statusCode ?? 400
    const message = err instanceof Error ? err.message : String(err)
    reply.code(status >= 400 && status < 600 ? status : 400).send({ error: message })
  })

  // ---- Health & Legal ----
  app.get('/healthz', async () => ({ ok: true, service: 'chopchop-server' }))
  app.get('/legal/privacy', async (_req, reply) => {
    return reply.type('text/html; charset=utf-8').send(renderPrivacyPolicyHtml(config.supportEmail))
  })
  app.get('/legal/terms', async (_req, reply) => {
    return reply.type('text/html; charset=utf-8').send(renderTermsOfServiceHtml(config.supportEmail))
  })

  // ---- Auth (Authentik OIDC + Device Token Exchange) ----
  app.get('/auth/me', async req => {
    const user = await auth.authenticateRequest(req)
    if (user) {
      await taskStore.ensureOnboarding(user.id).catch(() => {})
    }
    return {
      authenticated: Boolean(user),
      user,
      oidcConfigured: auth.isOidcConfigured(),
      headlessAuthEnabled: headlessAuth.isEnabled(),
      devAuthBypass: config.devAuthBypass,
      aiConfigured: Boolean(config.aiApiKey)
    }
  })

  const getClientIp = (req: FastifyRequest): string | undefined => {
    const xff = req.headers['x-forwarded-for']
    if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim()
    return req.ip || undefined
  }

  const completeNativeAuth = async (
    user: AuthUser,
    reply: FastifyReply,
    client?: string,
    deviceName?: string
  ): Promise<{ user: AuthUser; token?: string }> => {
    await taskStore.ensureOnboarding(user.id).catch(() => {})
    if (client === 'desktop' || client === 'mobile') {
      const token = await auth.issueDeviceToken(user, deviceName || (client === 'mobile' ? 'ChopChop Mobile' : 'ChopChop Desktop'))
      return { token, user }
    }
    const cookieVal = auth.signSessionCookie(user)
    reply.setCookie(auth.cookieName, cookieVal, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.appOrigin.startsWith('https://'),
      path: '/',
      maxAge: 30 * 24 * 60 * 60
    })
    return { user }
  }

  app.post('/auth/password-login', async (req, reply) => {
    const body = (req.body as { email?: string; identifier?: string; password?: string; client?: string; deviceName?: string } | undefined) ?? {}
    const res = await headlessAuth.loginWithPassword(
      body.email ?? body.identifier ?? '',
      body.password ?? '',
      getClientIp(req)
    )
    if (res.mfaRequired) {
      return { mfaRequired: true, mfaToken: res.mfaToken, deviceClasses: res.deviceClasses }
    }
    return completeNativeAuth(res.user, reply, body.client, body.deviceName)
  })

  app.post('/auth/mfa-verify', async (req, reply) => {
    const body = (req.body as { mfaToken?: string; code?: string; client?: string; deviceName?: string } | undefined) ?? {}
    const user = await headlessAuth.verifyMfa(body.mfaToken ?? '', body.code ?? '', getClientIp(req))
    return completeNativeAuth(user, reply, body.client, body.deviceName)
  })

  app.post('/auth/otp-login/send', async req => {
    const body = (req.body as { email?: string } | undefined) ?? {}
    return headlessAuth.sendLoginOtp(body.email ?? '', getClientIp(req))
  })

  app.post('/auth/otp-login/verify', async (req, reply) => {
    const body = (req.body as { otpToken?: string; code?: string; client?: string; deviceName?: string } | undefined) ?? {}
    const user = await headlessAuth.verifyLoginOtp(body.otpToken ?? '', body.code ?? '', getClientIp(req))
    return completeNativeAuth(user, reply, body.client, body.deviceName)
  })

  app.post('/auth/register', async req => {
    const body = (req.body as { email?: string; name?: string; password?: string } | undefined) ?? {}
    return headlessAuth.register(
      {
        email: body.email ?? '',
        name: body.name,
        password: body.password ?? ''
      },
      getClientIp(req)
    )
  })

  app.post('/auth/register/verify', async (req, reply) => {
    const body = (req.body as { registerToken?: string; code?: string; client?: string; deviceName?: string } | undefined) ?? {}
    const user = await headlessAuth.verifyRegisterOtp(body.registerToken ?? '', body.code ?? '', getClientIp(req))
    return completeNativeAuth(user, reply, body.client, body.deviceName)
  })

  app.post('/auth/forgot-password', async req => {
    const body = (req.body as { email?: string; identifier?: string } | undefined) ?? {}
    return headlessAuth.forgotPassword(body.email ?? body.identifier ?? '', getClientIp(req))
  })

  app.get('/auth/login', async (req, reply) => {
    const q = req.query as { client?: string; redirect?: string; desktop_port?: string; desktop_state?: string }
    const clientType = q.client === 'desktop' || q.client === 'mobile' ? q.client : 'web'
    const desktopPort = q.desktop_port ? Number(q.desktop_port) : undefined
    const authUrl = await auth.createAuthorizationUrl(clientType, q.redirect, desktopPort, q.desktop_state)
    return reply.redirect(authUrl)
  })

  app.get('/auth/callback', async (req, reply) => {
    const fullUrl = new URL(req.url, config.appOrigin)
    const { user, clientType, redirectTo, desktopPort, desktopState } = await auth.handleCallback(fullUrl)
    if (clientType === 'desktop' || clientType === 'mobile') {
      const code = await auth.createExchangeCode(user)
      if (clientType === 'desktop' && desktopPort) {
        const stateParam = desktopState ? `&state=${encodeURIComponent(desktopState)}` : ''
        return reply.redirect(`http://127.0.0.1:${desktopPort}/callback?code=${encodeURIComponent(code)}${stateParam}`)
      }
      const deepLink = `chopchop://auth/callback?code=${encodeURIComponent(code)}`
      reply.type('text/html; charset=utf-8').send(`<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>ChopChop 登录成功</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#111318;color:#f3f4f6}.card{background:#1b1f27;padding:32px;border-radius:16px;text-align:center;max-width:420px;box-shadow:0 12px 32px rgba(0,0,0,.35)}a{display:inline-block;margin-top:16px;padding:10px 20px;border-radius:10px;background:#ef4444;color:#fff;text-decoration:none;font-weight:600}code{display:block;margin-top:12px;padding:8px;background:#0f1115;border-radius:8px;word-break:break-all;font-size:12px;color:#9ca3af}</style>
</head>
<body><div class="card">
<h2>登录成功</h2>
<p>正在唤起 ChopChop 客户端…</p>
<a href="${deepLink}">打开 ChopChop</a>
<p style="font-size:12px;color:#9ca3af;margin-top:18px">如果浏览器没有自动跳转，可复制下方一次性登录码粘贴到客户端：</p>
<code>${code}</code>
</div>
<script>window.location.href=${JSON.stringify(deepLink)};</script>
</body></html>`)
      return
    }

    const cookieVal = auth.signSessionCookie(user)
    reply.setCookie(auth.cookieName, cookieVal, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.appOrigin.startsWith('https://'),
      path: '/',
      maxAge: 30 * 24 * 60 * 60
    })
    const safeRedirect = redirectTo && redirectTo.startsWith('/') && !redirectTo.startsWith('//')
      ? redirectTo
      : '/app'
    return reply.redirect(safeRedirect)
  })

  app.post('/auth/exchange', async req => {
    const body = req.body as { code?: string; deviceName?: string }
    if (!body?.code) throw new Error('缺少登录码。')
    return auth.exchangeCodeForDeviceToken(body.code, body.deviceName)
  })

  app.post('/auth/logout', async (req, reply) => {
    const authHeader = req.headers.authorization
    if (authHeader?.startsWith('Bearer ')) {
      await auth.revokeDeviceToken(authHeader.slice(7).trim())
    }
    reply.clearCookie(auth.cookieName, { path: '/' })
    return { ok: true }
  })

  // ---- Account Deletion (Store Compliance) ----
  app.delete('/api/account', { preHandler: requireAuth }, async (req, reply) => {
    const body = (req.body as { confirm?: string } | undefined) ?? {}
    if (body.confirm !== 'DELETE') {
      reply.code(400).send({ error: '请确认永久删除账号操作。' })
      return
    }
    const authUser = req.authUser!
    await headlessAuth.deleteOrRevokeAccount(authUser)
    await taskStore.deleteAllUserData(authUser.id)
    hub.disconnectUser(authUser.id, 4401, 'Account deleted')
    reply.clearCookie(auth.cookieName, { path: '/' })
    return { ok: true }
  })

  // ---- WebSocket & SSE Realtime ----
  app.post('/api/ws-ticket', { preHandler: requireAuth }, async req => {
    return { ticket: auth.issueWsTicket(req.authUser!), expiresInMs: 60_000 }
  })

  app.get('/ws', { websocket: true }, async (socket, req) => {
    const user = await auth.authenticateWebSocket(req)
    if (!user) {
      socket.close(4401, 'Unauthorized')
      return
    }
    const remove = hub.add(user.id, socket)
    const activeReminderCount = await reminderStore.listPendingAlertCount(user.id)
    socket.send(JSON.stringify({ type: 'connected', userId: user.id, activeReminderCount }))
    socket.on('close', remove)
    socket.on('error', remove)
  })

  // Standard Server-Sent Events stream over HTTPS (works over HTTP/2 + TLS 1.3 on clients where legacy WS stacks fail)
  app.get('/api/events', { preHandler: requireAuth }, async (req, reply) => {
    const user = req.authUser!
    const activeReminderCount = await reminderStore.listPendingAlertCount(user.id)
    reply.hijack()
    const raw = reply.raw
    const headers: Record<string, string> = {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    }
    const origin = req.headers.origin
    if (origin && (allowedOrigins.has(origin.replace(/\/+$/, '')) || (config.devAuthBypass && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)))) {
      headers['Access-Control-Allow-Origin'] = origin
      headers['Access-Control-Allow-Credentials'] = 'true'
    }
    raw.writeHead(200, headers)
    raw.flushHeaders?.()

    let closed = false
    let keepaliveTimer: ReturnType<typeof setInterval> | null = null
    let removeHub: (() => void) | null = null

    const cleanup = () => {
      if (closed) return
      closed = true
      if (keepaliveTimer) {
        clearInterval(keepaliveTimer)
        keepaliveTimer = null
      }
      removeHub?.()
      removeHub = null
    }

    const sseSocket = {
      OPEN: 1,
      get readyState() {
        return closed || raw.writableEnded || raw.destroyed ? 3 : 1
      },
      send(data: string) {
        if (closed || raw.writableEnded || raw.destroyed) return
        try {
          raw.write(`data: ${data}\n\n`)
        } catch {
          cleanup()
        }
      },
      close() {
        cleanup()
        if (!raw.writableEnded && !raw.destroyed) {
          try { raw.end() } catch { /* ignore */ }
        }
      }
    }

    removeHub = hub.add(user.id, sseSocket)
    sseSocket.send(JSON.stringify({ type: 'connected', userId: user.id, activeReminderCount }))

    keepaliveTimer = setInterval(() => {
      if (closed || raw.writableEnded || raw.destroyed) {
        cleanup()
        return
      }
      try {
        raw.write(': keepalive\n\n')
      } catch {
        cleanup()
      }
    }, 25_000)

    req.raw.on('close', cleanup)
    raw.on('close', cleanup)
    raw.on('error', cleanup)
  })

  // ---- Tasks API ----
  app.post('/api/tasks/list', { preHandler: requireAuth }, async req => {
    await taskStore.ensureOnboarding(req.authUser!.id).catch(() => {})
    return taskStore.list(req.authUser!.id, (req.body as TaskListOptions) ?? {})
  })

  app.post('/api/tasks/parse', { preHandler: requireAuth }, async (req, reply) => {
    const body = (req.body as Partial<TaskParseRequest>) ?? {}
    const text = typeof body.text === 'string' ? body.text.trim() : ''
    if (!text) return { title: '', source: 'local' as const }
    const userId = req.authUser!.id
    const allProjects = await taskStore.projects(userId)
    const activeProjects = allProjects
      .filter(p => !p.archivedAt)
      .map(p => ({ id: p.id, name: p.name }))
    const parseInput = {
      text,
      now: body.now,
      timezoneOffsetMinutes: body.timezoneOffsetMinutes,
      defaultProjectId: body.defaultProjectId,
      projects: activeProjects
    }
    if (config.aiApiKey) {
      const minuteQuota = config.aiParsePerMinute > 0
        ? await rateLimiter.check(`ai:min:${userId}`, config.aiParsePerMinute, 60_000)
        : { allowed: true, remaining: 0, retryAfterSeconds: 0 }
      const dayQuota = config.aiParsePerDay > 0
        ? await rateLimiter.check(`ai:day:${userId}`, config.aiParsePerDay, 24 * 60 * 60_000)
        : { allowed: true, remaining: 0, retryAfterSeconds: 0 }
      if (!minuteQuota.allowed || !dayQuota.allowed) {
        reply.header('X-ChopChop-AI-Quota', 'exceeded')
        return parseTaskLocally(parseInput)
      }
    }
    return parseTaskWithAi(config, parseInput)
  })

  app.get('/api/tasks/today-count', { preHandler: requireAuth }, async req => {
    return { count: await taskStore.todayCount(req.authUser!.id) }
  })

  app.get('/api/tasks/statistics', { preHandler: requireAuth }, async req => {
    const q = req.query as { range?: string }
    const range: DashboardRange = Number(q.range) === 30 ? 30 : 7
    return taskStore.statistics(req.authUser!.id, range)
  })

  app.get('/api/tasks/:id', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    return taskStore.get(req.authUser!.id, id)
  })

  app.post('/api/tasks', { preHandler: requireAuth }, async req => {
    const task = await taskStore.create(req.authUser!.id, req.body as TaskCreateInput)
    broadcastTasksChanged(req.authUser!.id)
    return task
  })

  app.patch('/api/tasks/:id', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    const patch = req.body as TaskUpdateInput
    const task = await taskStore.update(req.authUser!.id, id, patch)
    if (
      patch.kind === 'idea' ||
      patch.kind === 'habit' ||
      patch.dueAt !== undefined ||
      patch.reminderTimes !== undefined ||
      patch.remindAt !== undefined ||
      patch.repeatRule !== undefined ||
      patch.checklist !== undefined
    ) {
      await broadcastRemindersChanged(req.authUser!.id)
    }
    broadcastTasksChanged(req.authUser!.id)
    return task
  })

  app.post('/api/tasks/:id/checklist/:itemId', { preHandler: requireAuth }, async req => {
    const { id, itemId } = req.params as { id: string; itemId: string }
    const { done } = (req.body as { done: boolean }) ?? {}
    const task = await taskStore.setChecklistItemDone(req.authUser!.id, id, itemId, Boolean(done))
    if (done) {
      const resolved = await reminderStore.resolveForChecklistItem(req.authUser!.id, id, itemId)
      if (resolved) await broadcastRemindersChanged(req.authUser!.id)
    }
    broadcastTasksChanged(req.authUser!.id)
    return task
  })

  app.post('/api/tasks/:id/complete', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    const result = await taskStore.setStatus(req.authUser!.id, id, 'done', { scope: 'single' })
    if (result.remindersChanged) await broadcastRemindersChanged(req.authUser!.id)
    broadcastTasksChanged(req.authUser!.id)
    return { completed: result.task, ...(result.next ? { next: result.next } : {}) }
  })

  app.post('/api/tasks/:id/reopen', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    const result = await taskStore.setStatus(req.authUser!.id, id, 'open', { scope: 'single' })
    if (result.remindersChanged) await broadcastRemindersChanged(req.authUser!.id)
    broadcastTasksChanged(req.authUser!.id)
    return result.task
  })

  app.post('/api/tasks/:id/status', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    const body = (req.body as { status?: TaskStatus; scope?: TaskStatusScope }) ?? {}
    const scope: TaskStatusScope = body.scope === 'series' ? 'series' : 'single'
    const { remindersChanged, ...result } = await taskStore.setStatus(req.authUser!.id, id, body.status as TaskStatus, { scope })
    if (remindersChanged) {
      await broadcastRemindersChanged(req.authUser!.id)
    }
    broadcastTasksChanged(req.authUser!.id)
    return result
  })

  app.delete('/api/tasks/:id', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    const q = req.query as { mode?: string }
    const mode = q.mode === 'single' || q.mode === 'series' ? q.mode : 'default'
    await taskStore.remove(req.authUser!.id, id, { mode })
    await broadcastRemindersChanged(req.authUser!.id)
    broadcastTasksChanged(req.authUser!.id)
    return { ok: true }
  })

  app.post('/api/tasks/overdue/complete', { preHandler: requireAuth }, async req => {
    const { seriesId, ids } = req.body as { seriesId: string; ids: string[] }
    const count = await taskStore.completeOverdue(req.authUser!.id, seriesId, ids)
    for (const id of ids) await reminderStore.resolveForTask(req.authUser!.id, id, 'done')
    await broadcastRemindersChanged(req.authUser!.id)
    broadcastTasksChanged(req.authUser!.id)
    return { count }
  })

  app.post('/api/tasks/overdue/delete', { preHandler: requireAuth }, async req => {
    const { seriesId, ids } = req.body as { seriesId: string; ids: string[] }
    const count = await taskStore.deleteOverdue(req.authUser!.id, seriesId, ids)
    for (const id of ids) await reminderStore.resolveForTask(req.authUser!.id, id, 'obsolete')
    await broadcastRemindersChanged(req.authUser!.id)
    broadcastTasksChanged(req.authUser!.id)
    return { count }
  })

  // ---- Projects ----
  app.get('/api/projects', { preHandler: requireAuth }, async req => taskStore.projects(req.authUser!.id))
  app.post('/api/projects', { preHandler: requireAuth }, async req => {
    const { name, groupId } = req.body as { name: string; groupId?: string | null }
    const p = await taskStore.createProject(req.authUser!.id, name, groupId)
    broadcastTasksChanged(req.authUser!.id)
    return p
  })
  app.patch('/api/projects/:id', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    const body = req.body as {
      name?: string
      groupId?: string | null
      isFavorite?: boolean
      excludeFromUnplanned?: boolean
      defaultTaskKind?: import('@chopchop/shared').TaskKind | null
      archived?: boolean
      icon?: string | null
      color?: string | null
    }
    let project = null
    if (body.name !== undefined) project = await taskStore.renameProject(req.authUser!.id, id, body.name)
    if (body.groupId !== undefined) project = await taskStore.moveProject(req.authUser!.id, id, body.groupId)
    if (body.isFavorite !== undefined) project = await taskStore.favoriteProject(req.authUser!.id, id, body.isFavorite)
    if (body.excludeFromUnplanned !== undefined) project = await taskStore.setProjectExcludeFromUnplanned(req.authUser!.id, id, body.excludeFromUnplanned)
    if (body.defaultTaskKind !== undefined) project = await taskStore.setProjectDefaultTaskKind(req.authUser!.id, id, body.defaultTaskKind)
    if (body.archived !== undefined) {
      project = await taskStore.archiveProject(req.authUser!.id, id, body.archived)
      if (body.archived) await broadcastRemindersChanged(req.authUser!.id)
    }
    if (body.icon !== undefined || body.color !== undefined) {
      project = await taskStore.setProjectAppearance(req.authUser!.id, id, { icon: body.icon, color: body.color })
    }
    broadcastTasksChanged(req.authUser!.id)
    return project
  })
  app.post('/api/projects/:id/apply-task-kind', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    const { kind } = (req.body ?? {}) as { kind: import('@chopchop/shared').TaskKind }
    const result = await taskStore.applyTaskKindToProject(req.authUser!.id, id, kind)
    await broadcastRemindersChanged(req.authUser!.id)
    broadcastTasksChanged(req.authUser!.id)
    return result
  })
  app.delete('/api/projects/:id', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    await taskStore.deleteProject(req.authUser!.id, id)
    await broadcastRemindersChanged(req.authUser!.id)
    broadcastTasksChanged(req.authUser!.id)
    return { ok: true }
  })

  // ---- Groups ----
  app.get('/api/groups', { preHandler: requireAuth }, async req => taskStore.groups(req.authUser!.id))
  app.post('/api/groups', { preHandler: requireAuth }, async req => {
    const { name } = req.body as { name: string }
    const g = await taskStore.createGroup(req.authUser!.id, name)
    broadcastTasksChanged(req.authUser!.id)
    return g
  })
  app.patch('/api/groups/:id', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    const body = req.body as {
      name?: string
      icon?: string | null
      color?: string | null
      defaultTaskKind?: import('@chopchop/shared').TaskKind | null
    }
    let g = null
    if (body.name !== undefined) g = await taskStore.renameGroup(req.authUser!.id, id, body.name)
    if (body.icon !== undefined || body.color !== undefined) {
      g = await taskStore.setGroupAppearance(req.authUser!.id, id, { icon: body.icon, color: body.color })
    }
    if (body.defaultTaskKind !== undefined) {
      g = await taskStore.setGroupDefaultTaskKind(req.authUser!.id, id, body.defaultTaskKind)
    }
    broadcastTasksChanged(req.authUser!.id)
    return g
  })
  app.post('/api/groups/:id/apply-task-kind', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    const { kind } = (req.body ?? {}) as { kind: import('@chopchop/shared').TaskKind }
    const result = await taskStore.applyTaskKindToGroup(req.authUser!.id, id, kind)
    await broadcastRemindersChanged(req.authUser!.id)
    broadcastTasksChanged(req.authUser!.id)
    return result
  })
  app.delete('/api/groups/:id', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    const q = req.query as { deleteContents?: string }
    const deleteContents = q.deleteContents === '1' || q.deleteContents === 'true'
    await taskStore.deleteGroup(req.authUser!.id, id, deleteContents)
    if (deleteContents) await broadcastRemindersChanged(req.authUser!.id)
    broadcastTasksChanged(req.authUser!.id)
    return { ok: true }
  })

  // ---- Views ----
  app.get('/api/views', { preHandler: requireAuth }, async req => taskStore.views(req.authUser!.id))
  app.post('/api/views', { preHandler: requireAuth }, async req => {
    const v = await taskStore.createView(req.authUser!.id, req.body as TaskViewInput)
    broadcastTasksChanged(req.authUser!.id)
    return v
  })
  app.patch('/api/views/:id', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    const v = await taskStore.updateView(req.authUser!.id, id, req.body as Partial<TaskViewInput>)
    broadcastTasksChanged(req.authUser!.id)
    return v
  })
  app.delete('/api/views/:id', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    await taskStore.deleteView(req.authUser!.id, id)
    broadcastTasksChanged(req.authUser!.id)
    return { ok: true }
  })

  // ---- Custom Fields ----
  app.get('/api/fields', { preHandler: requireAuth }, async req => taskStore.fields(req.authUser!.id))
  app.post('/api/fields', { preHandler: requireAuth }, async req => {
    const f = await taskStore.createField(req.authUser!.id, req.body as TaskSelectFieldInput)
    broadcastTasksChanged(req.authUser!.id)
    return f
  })
  app.patch('/api/fields/:id', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    const f = await taskStore.updateField(req.authUser!.id, id, req.body as TaskSelectFieldUpdateInput)
    broadcastTasksChanged(req.authUser!.id)
    return f
  })
  app.delete('/api/fields/:id', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    await taskStore.deleteField(req.authUser!.id, id)
    broadcastTasksChanged(req.authUser!.id)
    return { ok: true }
  })

  // ---- Trash ----
  app.get('/api/trash', { preHandler: requireAuth }, async req => taskStore.trash(req.authUser!.id))
  app.post('/api/trash/:id/restore', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    await taskStore.restoreTrash(req.authUser!.id, id)
    broadcastTasksChanged(req.authUser!.id)
    return { ok: true }
  })
  app.delete('/api/trash/:id', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    await taskStore.purgeTrash(req.authUser!.id, id)
    return { ok: true }
  })

  // ---- Backup (ChouYu compatible) ----
  app.post('/api/backup/export', { preHandler: requireAuth }, async req => {
    const settings = (req.body as TaskUISettings) ?? { preferences: '{}', layoutOrder: '{}', selection: 'today' }
    return taskStore.exportBackup(req.authUser!.id, settings)
  })
  app.post('/api/backup/restore', { preHandler: requireAuth }, async req => {
    const settings = await taskStore.restoreBackup(req.authUser!.id, req.body)
    await broadcastRemindersChanged(req.authUser!.id)
    broadcastTasksChanged(req.authUser!.id)
    return { settings }
  })

  // ---- User Cloud Settings ----
  app.get('/api/settings', { preHandler: requireAuth }, async req => {
    return reminderStore.getUserSettings(req.authUser!.id)
  })
  app.put('/api/settings', { preHandler: requireAuth }, async req => {
    return reminderStore.updateUserSettings(req.authUser!.id, req.body as Record<string, unknown>)
  })

  // ---- Persistent Reminders ----
  app.get('/api/reminders', { preHandler: requireAuth }, async req => {
    const [reminders, activeCount] = await Promise.all([
      reminderStore.listActive(req.authUser!.id),
      reminderStore.listPendingAlertCount(req.authUser!.id)
    ])
    return { reminders, activeCount }
  })

  app.get('/api/reminders/history', { preHandler: requireAuth }, async req => {
    const q = req.query as { limit?: string }
    const limit = q.limit ? Number(q.limit) : 60
    const reminders = await reminderStore.listHistory(req.authUser!.id, Number.isFinite(limit) ? limit : 60)
    return { reminders }
  })

  app.post('/api/reminders/ack-all', { preHandler: requireAuth }, async req => {
    const count = await reminderStore.ackAll(req.authUser!.id)
    await broadcastRemindersChanged(req.authUser!.id)
    return { count }
  })

  app.post('/api/reminders/:id/act', { preHandler: requireAuth }, async req => {
    const { id } = req.params as { id: string }
    const input = req.body as PersistentReminderActionInput
    const updated = await reminderStore.act(req.authUser!.id, id, input)
    if (input.action === 'done') {
      try {
        if (updated.checklistItemId) {
          await taskStore.setChecklistItemDone(req.authUser!.id, updated.taskId, updated.checklistItemId, true)
        } else {
          await taskStore.complete(req.authUser!.id, updated.taskId)
        }
        broadcastTasksChanged(req.authUser!.id)
      } catch {
        // Task may have been already completed or removed
      }
    }
    await broadcastRemindersChanged(req.authUser!.id)
    return updated
  })

  // ---- Push Devices ----
  app.post('/api/devices/register', { preHandler: requireAuth }, async req => {
    await reminderStore.registerDevice(req.authUser!.id, req.body as PushDeviceRegistration)
    return { ok: true }
  })
  app.post('/api/devices/unregister', { preHandler: requireAuth }, async req => {
    const { token } = req.body as { token: string }
    await reminderStore.unregisterDevice(req.authUser!.id, token)
    return { ok: true }
  })

  // ---- Official Website (/) & Web SPA (/app) Static Hosting ----
  const siteDistDir = options.siteDistDir
    ? resolve(options.siteDistDir)
    : process.env.SITE_DIST_DIR
    ? resolve(process.env.SITE_DIST_DIR)
    : resolve(process.cwd(), 'packages/website/dist')
  const webDistDir = options.webDistDir
    ? resolve(options.webDistDir)
    : process.env.WEB_DIST_DIR
    ? resolve(process.env.WEB_DIST_DIR)
    : resolve(process.cwd(), 'packages/desktop/dist-web')

  const hasSite = existsSync(siteDistDir)
  const hasWeb = existsSync(webDistDir)

  if (hasSite) {
    await app.register(fastifyStatic, {
      root: siteDistDir,
      prefix: '/'
    })
    app.get('/', (req, reply) => {
      reply.header('Cache-Control', 'no-store')
      reply.header('Vary', 'Cookie')
      const signedInUser = auth.verifySessionCookie(req.cookies?.[auth.cookieName])
      if (signedInUser && hasWeb) {
        return reply.redirect('/app')
      }
      return reply.sendFile('index.html', siteDistDir, { cacheControl: false })
    })
    app.get('/about', (_req, reply) => reply.sendFile('index.html', siteDistDir))
    app.get('/about/', (_req, reply) => reply.sendFile('index.html', siteDistDir))
  }
  if (hasWeb) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/app/',
      decorateReply: !hasSite
    })
    app.get('/app', (_req, reply) => reply.sendFile('index.html', webDistDir))
    if (!hasSite) {
      app.get('/', (_req, reply) => reply.redirect('/app/'))
    }
  }
  if (hasSite || hasWeb) {
    const looksLikeAsset = (pathname: string) => /\.[a-z0-9]{1,8}$/i.test(pathname)
    app.setNotFoundHandler((req, reply) => {
      const pathname = req.url.split('?')[0]
      if (
        pathname.startsWith('/api/') ||
        pathname.startsWith('/auth/') ||
        pathname.startsWith('/legal/') ||
        pathname.startsWith('/ws') ||
        pathname === '/healthz'
      ) {
        reply.code(404).send({ error: 'Not Found' })
        return
      }
      if (hasWeb && (pathname === '/app' || pathname.startsWith('/app/'))) {
        if (looksLikeAsset(pathname)) {
          reply.code(404).send({ error: 'Not Found' })
          return
        }
        return reply.sendFile('index.html', webDistDir)
      }
      if (hasSite && !looksLikeAsset(pathname)) {
        return reply.sendFile('index.html', siteDistDir, { cacheControl: false })
      }
      reply.code(404).send({ error: 'Not Found' })
    })
  }

  const scheduler = options.enableScheduler !== false
    ? startServerScheduler({
      taskStore,
      reminderStore,
      hub,
      push,
      redis: options.redis,
      redisPrefix: config.redisPrefix
    })
    : null

  return { app, taskStore, reminderStore, auth, hub, scheduler }
}
