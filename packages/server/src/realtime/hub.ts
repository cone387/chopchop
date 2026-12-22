import type { ServerWsEvent } from '@chopchop/shared'

export interface WsSocketLike {
  readonly OPEN: number
  readonly readyState: number
  send(data: string): void
  close?(code?: number, reason?: string): void
}

export class RealtimeHub {
  private readonly socketsByUser = new Map<string, Set<WsSocketLike>>()

  add(userId: string, socket: WsSocketLike): () => void {
    let set = this.socketsByUser.get(userId)
    if (!set) {
      set = new Set()
      this.socketsByUser.set(userId, set)
    }
    set.add(socket)
    return () => {
      const current = this.socketsByUser.get(userId)
      if (!current) return
      current.delete(socket)
      if (current.size === 0) this.socketsByUser.delete(userId)
    }
  }

  broadcast(userId: string, event: ServerWsEvent): void {
    const set = this.socketsByUser.get(userId)
    if (!set || set.size === 0) return
    const payload = JSON.stringify(event)
    for (const ws of set) {
      if (ws.readyState === ws.OPEN) {
        try {
          ws.send(payload)
        } catch {
          // Ignore individual socket send errors
        }
      }
    }
  }

  disconnectUser(userId: string, code = 4401, reason = 'Account deleted'): void {
    const set = this.socketsByUser.get(userId)
    if (!set) return
    this.socketsByUser.delete(userId)
    for (const ws of set) {
      try {
        ws.close?.(code, reason)
      } catch {
        // Ignore close errors
      }
    }
  }

  connectionCount(userId?: string): number {
    if (userId) return this.socketsByUser.get(userId)?.size ?? 0
    let total = 0
    for (const set of this.socketsByUser.values()) total += set.size
    return total
  }
}
