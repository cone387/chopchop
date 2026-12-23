/**
 * Pure (electron-free) helpers for the desktop config file so they can be unit tested.
 */

export type PaletteMode = 'default' | 'red' | 'blue' | 'green' | 'orange' | 'pink' | 'purple'

export interface WindowBounds {
  width: number
  height: number
  x?: number
  y?: number
  maximized?: boolean
}

export interface DesktopShortcuts {
  toggleWindow: string
  newTask: string
}

export interface DesktopConfig {
  serverUrl: string
  deviceToken: string | null
  theme: 'light' | 'dark' | 'system'
  palette: PaletteMode
  notificationsEnabled: boolean
  trayFlashEnabled: boolean
  soundEnabled: boolean
  closeToTray: boolean
  launchAtLogin: boolean
  quickAddEnabled: boolean
  flattenDefaultGroup: boolean
  defaultSnoozeMinutes: number
  shortcuts: DesktopShortcuts
  windowBounds?: WindowBounds
}

export const OFFICIAL_SERVER_URL = 'https://chop.cone387.top'

const PALETTES: readonly PaletteMode[] = ['default', 'red', 'blue', 'green', 'orange', 'pink', 'purple']
const THEMES: readonly DesktopConfig['theme'][] = ['light', 'dark', 'system']
const BOOLEAN_KEYS = [
  'notificationsEnabled',
  'trayFlashEnabled',
  'soundEnabled',
  'closeToTray',
  'launchAtLogin',
  'quickAddEnabled',
  'flattenDefaultGroup'
] as const

export function defaultShortcuts(platform: string): DesktopShortcuts {
  return {
    toggleWindow: platform === 'win32' ? 'Alt+C' : 'CommandOrControl+Shift+T',
    newTask: platform === 'win32' ? 'Alt+N' : 'CommandOrControl+Shift+N'
  }
}

export function defaultConfig(platform: string): DesktopConfig {
  return {
    serverUrl: OFFICIAL_SERVER_URL,
    deviceToken: null,
    theme: 'system',
    palette: 'red',
    notificationsEnabled: true,
    trayFlashEnabled: true,
    soundEnabled: false,
    closeToTray: true,
    launchAtLogin: false,
    quickAddEnabled: true,
    flattenDefaultGroup: true,
    defaultSnoozeMinutes: 15,
    shortcuts: defaultShortcuts(platform)
  }
}

/** Returns a normalized http(s) origin+path without trailing slash, or null if the value is not a safe server URL. */
export function normalizeServerUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 2048) return null
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password) return null
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '')
}

const ACCELERATOR_RE = /^[A-Za-z0-9+\-=[\];',./`\\ ]{1,64}$/

function normalizeShortcut(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const trimmed = value.trim()
  // Empty string = shortcut disabled by the user.
  if (trimmed === '') return ''
  return ACCELERATOR_RE.test(trimmed) ? trimmed : fallback
}

function normalizeBounds(value: unknown): WindowBounds | undefined {
  if (!value || typeof value !== 'object') return undefined
  const b = value as Record<string, unknown>
  if (typeof b.width !== 'number' || typeof b.height !== 'number' || !Number.isFinite(b.width) || !Number.isFinite(b.height)) return undefined
  return {
    width: b.width,
    height: b.height,
    ...(typeof b.x === 'number' && Number.isFinite(b.x) ? { x: b.x } : {}),
    ...(typeof b.y === 'number' && Number.isFinite(b.y) ? { y: b.y } : {}),
    ...(typeof b.maximized === 'boolean' ? { maximized: b.maximized } : {})
  }
}

/** Parse a config object read from disk, falling back to defaults for anything malformed. */
export function parseStoredConfig(parsed: Record<string, unknown>, platform: string): DesktopConfig {
  const defaults = defaultConfig(platform)
  const shortcuts = (parsed.shortcuts && typeof parsed.shortcuts === 'object' ? parsed.shortcuts : {}) as Record<string, unknown>
  const snooze = parsed.defaultSnoozeMinutes
  const bounds = normalizeBounds(parsed.windowBounds)
  const config: DesktopConfig = {
    serverUrl: normalizeServerUrl(parsed.serverUrl) ?? defaults.serverUrl,
    deviceToken: typeof parsed.deviceToken === 'string' && parsed.deviceToken.trim() ? parsed.deviceToken : null,
    theme: THEMES.includes(parsed.theme as DesktopConfig['theme']) ? (parsed.theme as DesktopConfig['theme']) : defaults.theme,
    palette: PALETTES.includes(parsed.palette as PaletteMode) ? (parsed.palette as PaletteMode) : defaults.palette,
    notificationsEnabled: defaults.notificationsEnabled,
    trayFlashEnabled: defaults.trayFlashEnabled,
    soundEnabled: defaults.soundEnabled,
    closeToTray: defaults.closeToTray,
    launchAtLogin: defaults.launchAtLogin,
    quickAddEnabled: defaults.quickAddEnabled,
    flattenDefaultGroup: defaults.flattenDefaultGroup,
    defaultSnoozeMinutes: typeof snooze === 'number' && Number.isFinite(snooze) && snooze >= 1 && snooze <= 24 * 60 ? Math.round(snooze) : defaults.defaultSnoozeMinutes,
    shortcuts: {
      toggleWindow: normalizeShortcut(shortcuts.toggleWindow, defaults.shortcuts.toggleWindow),
      newTask: normalizeShortcut(shortcuts.newTask, defaults.shortcuts.newTask)
    },
    ...(bounds ? { windowBounds: bounds } : {})
  }
  for (const key of BOOLEAN_KEYS) {
    if (typeof parsed[key] === 'boolean') config[key] = parsed[key] as boolean
  }
  return config
}

/**
 * Validates a config patch coming from the (untrusted) renderer process.
 * Unknown keys and values of the wrong type are dropped. `windowBounds` is main-process only.
 */
export function sanitizeConfigPatch(patch: unknown, current: DesktopConfig): Partial<DesktopConfig> {
  if (!patch || typeof patch !== 'object') return {}
  const p = patch as Record<string, unknown>
  const out: Partial<DesktopConfig> = {}
  if ('serverUrl' in p) {
    const url = normalizeServerUrl(p.serverUrl)
    if (url) out.serverUrl = url
  }
  if ('deviceToken' in p) {
    if (p.deviceToken === null) out.deviceToken = null
    else if (typeof p.deviceToken === 'string' && p.deviceToken.trim() && p.deviceToken.length <= 512) out.deviceToken = p.deviceToken.trim()
  }
  if (THEMES.includes(p.theme as DesktopConfig['theme'])) out.theme = p.theme as DesktopConfig['theme']
  if (PALETTES.includes(p.palette as PaletteMode)) out.palette = p.palette as PaletteMode
  for (const key of BOOLEAN_KEYS) {
    if (typeof p[key] === 'boolean') out[key] = p[key] as boolean
  }
  if (typeof p.defaultSnoozeMinutes === 'number' && Number.isFinite(p.defaultSnoozeMinutes) && p.defaultSnoozeMinutes >= 1 && p.defaultSnoozeMinutes <= 24 * 60) {
    out.defaultSnoozeMinutes = Math.round(p.defaultSnoozeMinutes)
  }
  if (p.shortcuts && typeof p.shortcuts === 'object') {
    const s = p.shortcuts as Record<string, unknown>
    out.shortcuts = {
      toggleWindow: 'toggleWindow' in s ? normalizeShortcut(s.toggleWindow, current.shortcuts.toggleWindow) : current.shortcuts.toggleWindow,
      newTask: 'newTask' in s ? normalizeShortcut(s.newTask, current.shortcuts.newTask) : current.shortcuts.newTask
    }
  }
  // Changing server always invalidates the token issued by the previous server.
  if (out.serverUrl && out.serverUrl !== current.serverUrl && !('deviceToken' in out)) {
    out.deviceToken = null
  }
  return out
}
