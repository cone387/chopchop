export interface TrayFlasherOptions {
  showNormal: () => void
  showActive?: () => void
  showBlank: () => void
  intervalMs?: number
}

/** Alternates between active and blank display callbacks on a timer; stop() always restores normal. */
export class TrayFlasher {
  private timer: ReturnType<typeof setInterval> | null = null
  private blank = false

  constructor(private readonly options: TrayFlasherOptions) {}

  get running(): boolean {
    return this.timer !== null
  }

  private renderActive(): void {
    if (this.options.showActive) this.options.showActive()
    else this.options.showNormal()
  }

  start(): void {
    if (this.timer) {
      if (!this.blank) this.renderActive()
      return
    }
    this.blank = false
    this.renderActive()
    this.timer = setInterval(() => {
      this.blank = !this.blank
      if (this.blank) this.options.showBlank()
      else this.renderActive()
    }, this.options.intervalMs ?? 600)
  }

  refresh(): void {
    if (!this.timer) return
    if (!this.blank) this.renderActive()
  }

  stop(): void {
    if (!this.timer) return
    clearInterval(this.timer)
    this.timer = null
    this.blank = false
    this.options.showNormal()
  }

  dispose(): void {
    this.stop()
  }
}
