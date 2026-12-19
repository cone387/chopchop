import { describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'
import type { ServerConfig } from '../config.js'
import { AuthService } from './oidc.js'

function service() {
  return new AuthService({ sessionSecret: 'x'.repeat(64) } as unknown as ServerConfig, {} as Pool)
}

describe('WebSocket tickets', () => {
  const user = { id: 'u1', name: 'User' }

  it('can be used exactly once', () => {
    const auth = service()
    const ticket = auth.issueWsTicket(user)
    expect(auth.consumeWsTicket(ticket)).toEqual(user)
    expect(auth.consumeWsTicket(ticket)).toBeNull()
  })

  it('expires after a minute', () => {
    vi.useFakeTimers()
    const auth = service()
    const ticket = auth.issueWsTicket(user)
    vi.advanceTimersByTime(61_000)
    expect(auth.consumeWsTicket(ticket)).toBeNull()
    vi.useRealTimers()
  })

  it('rejects unknown tickets', () => {
    expect(service().consumeWsTicket('nope')).toBeNull()
    expect(service().consumeWsTicket('')).toBeNull()
  })

  it('does not accept device tokens from the query string on normal HTTP requests', async () => {
    const auth = service()
    const verify = vi.spyOn(auth, 'verifyDeviceToken').mockResolvedValue(user)
    const req = { headers: {}, query: { token: 'cc_leaked' }, cookies: {} }
    expect(await auth.authenticateRequest(req as never)).toBeNull()
    expect(verify).not.toHaveBeenCalled()
    // ...but the WebSocket handshake still supports it for older clients
    expect(await auth.authenticateWebSocket(req as never)).toEqual(user)
  })
})
