/** Minimal browser-ish globals for renderer unit tests running under Node. */
export class MemoryStorage {
  private map = new Map<string, string>()
  /** When set, setItem throws like a full localStorage would. */
  quotaExceeded = false
  get length() { return this.map.size }
  clear() { this.map.clear() }
  getItem(key: string) { return this.map.has(key) ? this.map.get(key)! : null }
  key(i: number) { return [...this.map.keys()][i] ?? null }
  removeItem(key: string) { this.map.delete(key) }
  setItem(key: string, value: string) {
    if (this.quotaExceeded) throw new Error('QuotaExceededError')
    this.map.set(key, String(value))
  }
}

export function installBrowserGlobals(): MemoryStorage {
  const storage = new MemoryStorage()
  const g = globalThis as unknown as Record<string, unknown>
  g.localStorage = storage
  if (!g.window) {
    const listeners = new Map<string, Set<() => void>>()
    g.window = {
      addEventListener: (type: string, fn: () => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set())
        listeners.get(type)!.add(fn)
      },
      removeEventListener: (type: string, fn: () => void) => listeners.get(type)?.delete(fn),
      dispatch: (type: string) => listeners.get(type)?.forEach(fn => fn()),
      localStorage: storage
    }
  } else {
    (g.window as Record<string, unknown>).localStorage = storage
  }
  return storage
}
