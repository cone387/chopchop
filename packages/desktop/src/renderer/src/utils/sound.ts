/** Plays a gentle, restrained dual-tone chime via Web Audio API. */
export function playGentleReminderChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime

    const notes = [
      { freq: 659.25, start: 0, dur: 0.16, gain: 0.08 },     // E5
      { freq: 880.0, start: 0.13, dur: 0.28, gain: 0.07 }    // A5
    ]

    for (const n of notes) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(n.freq, now + n.start)
      gain.gain.setValueAtTime(0.0001, now + n.start)
      gain.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + n.start)
      osc.stop(now + n.start + n.dur + 0.02)
    }

    setTimeout(() => { void ctx.close().catch(() => {}) }, 600)
  } catch {
    // Ignore audio context restrictions
  }
}
