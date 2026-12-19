import { describe, expect, it } from 'vitest'
import { defaultConfig, normalizeServerUrl, parseStoredConfig, sanitizeConfigPatch } from './config'

const current = defaultConfig('win32')

describe('normalizeServerUrl', () => {
  it('accepts http(s) and strips trailing slashes', () => {
    expect(normalizeServerUrl(' https://todo.example.com/ ')).toBe('https://todo.example.com')
    expect(normalizeServerUrl('http://192.168.1.5:3410')).toBe('http://192.168.1.5:3410')
    expect(normalizeServerUrl('https://example.com/chop/')).toBe('https://example.com/chop')
  })

  it('rejects dangerous or malformed values', () => {
    expect(normalizeServerUrl('javascript:alert(1)')).toBeNull()
    expect(normalizeServerUrl('file:///etc/passwd')).toBeNull()
    expect(normalizeServerUrl('https://user:pw@example.com')).toBeNull()
    expect(normalizeServerUrl('not a url')).toBeNull()
    expect(normalizeServerUrl(42)).toBeNull()
    expect(normalizeServerUrl('')).toBeNull()
  })
})

describe('sanitizeConfigPatch', () => {
  it('drops unknown keys and wrong types', () => {
    const out = sanitizeConfigPatch({ evil: 1, theme: 'neon', soundEnabled: 'yes', closeToTray: false, windowBounds: { width: 1, height: 1 } }, current)
    expect(out).toEqual({ closeToTray: false })
  })

  it('ignores invalid server urls', () => {
    expect(sanitizeConfigPatch({ serverUrl: 'javascript:alert(1)' }, current)).toEqual({})
  })

  it('clears the device token when the server changes', () => {
    const withToken = { ...current, deviceToken: 'cc_abc' }
    expect(sanitizeConfigPatch({ serverUrl: 'https://other.example.com' }, withToken)).toEqual({
      serverUrl: 'https://other.example.com',
      deviceToken: null
    })
  })

  it('keeps an explicitly provided token', () => {
    expect(sanitizeConfigPatch({ deviceToken: 'cc_new' }, current)).toEqual({ deviceToken: 'cc_new' })
    expect(sanitizeConfigPatch({ deviceToken: null }, current)).toEqual({ deviceToken: null })
    expect(sanitizeConfigPatch({ deviceToken: 123 }, current)).toEqual({})
  })

  it('validates snooze range and shortcuts', () => {
    expect(sanitizeConfigPatch({ defaultSnoozeMinutes: 0 }, current)).toEqual({})
    expect(sanitizeConfigPatch({ defaultSnoozeMinutes: 30.4 }, current)).toEqual({ defaultSnoozeMinutes: 30 })
    expect(sanitizeConfigPatch({ shortcuts: { newTask: 'Ctrl+Shift+K' } }, current)).toEqual({
      shortcuts: { toggleWindow: current.shortcuts.toggleWindow, newTask: 'Ctrl+Shift+K' }
    })
    expect(sanitizeConfigPatch({ shortcuts: { newTask: '<script>' } }, current).shortcuts?.newTask).toBe(current.shortcuts.newTask)
  })
})

describe('parseStoredConfig', () => {
  it('falls back to defaults for garbage', () => {
    expect(parseStoredConfig({ serverUrl: 'ftp://x', theme: 3, palette: 'nope', defaultSnoozeMinutes: -5 }, 'win32')).toEqual(current)
  })

  it('reads valid values', () => {
    const cfg = parseStoredConfig({
      serverUrl: 'https://todo.example.com/',
      deviceToken: 'cc_x',
      theme: 'dark',
      palette: 'purple',
      soundEnabled: true,
      windowBounds: { width: 900, height: 700, x: 10, y: 20, maximized: true }
    }, 'darwin')
    expect(current.palette).toBe('red')
    expect(cfg.serverUrl).toBe('https://todo.example.com')
    expect(cfg.deviceToken).toBe('cc_x')
    expect(cfg.theme).toBe('dark')
    expect(cfg.palette).toBe('purple')
    expect(cfg.soundEnabled).toBe(true)
    expect(cfg.shortcuts.toggleWindow).toBe('CommandOrControl+Shift+T')
    expect(cfg.windowBounds).toEqual({ width: 900, height: 700, x: 10, y: 20, maximized: true })
  })
})
