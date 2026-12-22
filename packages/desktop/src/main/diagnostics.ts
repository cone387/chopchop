export type DiagnosticLevel = 'INFO' | 'WARN' | 'ERROR'

export interface DiagnosticEntry {
  at: string
  level: DiagnosticLevel
  message: string
}

const MAX_ENTRIES = 300

/** Scrubs sensitive tokens, auth codes, tickets and emails/passwords in URLs before writing diagnostic logs. */
export function redactDiagnosticText(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\bcc_[A-Za-z0-9_-]{12,}\b/g, 'cc_[REDACTED]')
    .replace(/([?&](?:token|ticket|code|state|desktop_state|access_token)=)[^&\s"'<>]+/gi, '$1[REDACTED]')
    .replace(/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, '$1[REDACTED]:[REDACTED]@')
}

export class DiagnosticsLog {
  private readonly entries: DiagnosticEntry[] = []

  record(level: DiagnosticLevel, message: string): void {
    const clean = redactDiagnosticText(String(message)).slice(0, 1000)
    this.entries.push({
      at: new Date().toISOString(),
      level,
      message: clean
    })
    if (this.entries.length > MAX_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_ENTRIES)
    }
  }

  info(message: string): void {
    this.record('INFO', message)
  }

  warn(message: string): void {
    this.record('WARN', message)
  }

  error(message: string): void {
    this.record('ERROR', message)
  }

  getEntries(): DiagnosticEntry[] {
    return [...this.entries]
  }

  formatReport(meta: Record<string, unknown>, extra?: Record<string, unknown>): string {
    const safeMeta = redactDiagnosticText(JSON.stringify(meta, null, 2))
    const safeExtra = extra ? redactDiagnosticText(JSON.stringify(extra, null, 2)) : null
    const lines = [
      '=== ChopChop Desktop Diagnostics Report ===',
      `Generated At: ${new Date().toISOString()}`,
      '',
      '--- Environment ---',
      safeMeta,
      ...(safeExtra ? ['', '--- Renderer State ---', safeExtra] : []),
      '',
      `--- Recent Events (${this.entries.length}) ---`,
      ...this.entries.map(e => `[${e.at}] [${e.level}] ${e.message}`),
      ''
    ]
    return lines.join('\n')
  }
}
