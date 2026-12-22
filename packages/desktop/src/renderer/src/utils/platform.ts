/** Detect macOS/iOS for platform-native shortcut key labels. */
export const IS_MAC =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)

export const MOD_KEY_LABEL = IS_MAC ? '⌘' : 'Ctrl'

export function formatShortcut(key: string): string {
  return IS_MAC ? `⌘${key}` : `Ctrl+${key}`
}
