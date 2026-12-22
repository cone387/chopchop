import { describe, expect, it } from 'vitest'
import { DiagnosticsLog, redactDiagnosticText } from './diagnostics'

describe('diagnostics redaction and logging', () => {
  it('scrubs bearer tokens, device tokens, auth query params and url credentials', () => {
    const raw = [
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.secret',
      'token=cc_abcdef1234567890_secret',
      'GET /callback?code=abc123&state=xyz789&ticket=tk_999',
      'https://alice:s3cr3t@example.com/api'
    ].join('\n')

    const clean = redactDiagnosticText(raw)
    expect(clean).not.toContain('eyJhbGciOiJIUzI1NiJ9')
    expect(clean).not.toContain('abcdef1234567890')
    expect(clean).not.toContain('abc123')
    expect(clean).not.toContain('xyz789')
    expect(clean).not.toContain('tk_999')
    expect(clean).not.toContain('s3cr3t')
    expect(clean).toContain('Bearer [REDACTED]')
    expect(clean).toContain('cc_[REDACTED]')
    expect(clean).toContain('code=[REDACTED]')
    expect(clean).toContain('https://[REDACTED]:[REDACTED]@example.com/api')
  })

  it('caps rolling entries and formats redacted reports', () => {
    const log = new DiagnosticsLog()
    for (let i = 0; i < 350; i++) {
      log.info(`event ${i} cc_1234567890123456`)
    }
    expect(log.getEntries()).toHaveLength(300)
    const report = log.formatReport({ version: '0.1.0', token: 'cc_1234567890123456' })
    expect(report).toContain('ChopChop Desktop Diagnostics Report')
    expect(report).not.toContain('1234567890123456')
  })
})
