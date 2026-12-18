export interface ServerConfig {
  port: number
  host: string
  appOrigin: string
  databaseUrl: string
  redisUrl: string | null
  redisPrefix: string
  oidcIssuer: string | null
  oidcClientId: string | null
  oidcClientSecret: string | null
  oidcRedirectUri: string | null
  sessionSecret: string
  expoPushAccessToken: string | null
  defaultReminderIntervalMinutes: number
  devAuthBypass: boolean
  devUserId: string
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const port = Number(env.PORT || 3410)
  const defaultReminderIntervalMinutes = Math.max(
    1,
    Math.min(1440, Number(env.REMINDER_DEFAULT_INTERVAL_MINUTES || 5) || 5)
  )
  return {
    port: Number.isFinite(port) && port > 0 ? port : 3410,
    host: env.HOST || '0.0.0.0',
    appOrigin: (env.APP_ORIGIN || 'https://chop.cone387.top').replace(/\/+$/, ''),
    databaseUrl: env.DATABASE_URL || 'postgresql://chopchop:chopchop@100.75.14.59:5432/chopchop',
    redisUrl: env.REDIS_URL?.trim() || null,
    redisPrefix: env.REDIS_PREFIX || 'chopchop:',
    oidcIssuer: env.OIDC_ISSUER?.trim() || null,
    oidcClientId: env.OIDC_CLIENT_ID?.trim() || null,
    oidcClientSecret: env.OIDC_CLIENT_SECRET?.trim() || null,
    oidcRedirectUri: env.OIDC_REDIRECT_URI?.trim() || null,
    sessionSecret: env.SESSION_SECRET || 'dev-insecure-session-secret-change-me',
    expoPushAccessToken: env.EXPO_PUSH_ACCESS_TOKEN?.trim() || null,
    defaultReminderIntervalMinutes,
    devAuthBypass: env.DEV_AUTH_BYPASS === 'true',
    devUserId: env.DEV_USER_ID?.trim() || 'dev-user'
  }
}
