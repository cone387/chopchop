export interface ServerConfig {
  port: number
  host: string
  appOrigin: string
  corsOrigins: string[]
  supportEmail: string
  databaseUrl: string
  redisUrl: string | null
  redisPrefix: string
  oidcIssuer: string | null
  oidcClientId: string | null
  oidcClientSecret: string | null
  oidcRedirectUri: string | null
  authentikApiToken: string | null
  authentikApiBaseUrl: string | null
  authentikAppGroup: string
  sessionSecret: string
  expoPushAccessToken: string | null
  defaultReminderIntervalMinutes: number
  aiApiKey: string | null
  aiBaseUrl: string
  aiModel: string
  aiTimeoutMs: number
  rateLimitPerMinute: number
  aiParsePerMinute: number
  aiParsePerDay: number
  devAuthBypass: boolean
  devUserId: string
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const port = Number(env.PORT || 3410)
  const defaultReminderIntervalMinutes = Math.max(
    1,
    Math.min(1440, Number(env.REMINDER_DEFAULT_INTERVAL_MINUTES || 5) || 5)
  )
  const aiTimeoutMs = Math.max(2000, Math.min(30000, Number(env.AI_TIMEOUT_MS || 8000) || 8000))
  const appOrigin = (env.APP_ORIGIN || 'https://gochopchop.com').replace(/\/+$/, '')
  const extraOrigins = (env.CORS_ORIGINS || '')
    .split(',')
    .map(s => s.trim().replace(/\/+$/, ''))
    .filter(Boolean)
  const corsOrigins = [...new Set([appOrigin, ...extraOrigins])]
  const rateLimitPerMinute = Math.max(0, Number(env.RATE_LIMIT_PER_MINUTE ?? 300) || 0)
  const aiParsePerMinute = Math.max(0, Number(env.AI_PARSE_PER_MINUTE ?? 30) || 0)
  const aiParsePerDay = Math.max(0, Number(env.AI_PARSE_PER_DAY ?? 200) || 0)
  return {
    port: Number.isFinite(port) && port > 0 ? port : 3410,
    host: env.HOST || '0.0.0.0',
    appOrigin,
    corsOrigins,
    supportEmail: env.SUPPORT_EMAIL?.trim() || 'support@gochopchop.com',
    databaseUrl: env.DATABASE_URL || 'postgresql://chopchop:chopchop@100.75.14.59:5432/chopchop',
    redisUrl: env.REDIS_URL?.trim() || null,
    redisPrefix: env.REDIS_PREFIX || 'chopchop:',
    oidcIssuer: env.OIDC_ISSUER?.trim() || null,
    oidcClientId: env.OIDC_CLIENT_ID?.trim() || null,
    oidcClientSecret: env.OIDC_CLIENT_SECRET?.trim() || null,
    oidcRedirectUri: env.OIDC_REDIRECT_URI?.trim() || null,
    authentikApiToken: env.AUTHENTIK_API_TOKEN?.trim() || null,
    authentikApiBaseUrl: env.AUTHENTIK_API_BASE_URL?.trim().replace(/\/+$/, '') || null,
    authentikAppGroup: env.AUTHENTIK_APP_GROUP?.trim() || 'chopchop-users',
    sessionSecret: env.SESSION_SECRET || 'dev-insecure-session-secret-change-me',
    expoPushAccessToken: env.EXPO_PUSH_ACCESS_TOKEN?.trim() || null,
    defaultReminderIntervalMinutes,
    aiApiKey: env.AI_API_KEY?.trim() || null,
    aiBaseUrl: (env.AI_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    aiModel: env.AI_MODEL?.trim() || 'gpt-4o-mini',
    aiTimeoutMs,
    rateLimitPerMinute,
    aiParsePerMinute,
    aiParsePerDay,
    devAuthBypass: env.DEV_AUTH_BYPASS === 'true',
    devUserId: env.DEV_USER_ID?.trim() || 'dev-user'
  }
}
