const COMPLETION_SOUND_KEY = 'chopchop:completion-sound:v1'

export function isCompletionSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(COMPLETION_SOUND_KEY)
    return raw === null ? true : raw !== 'false'
  } catch {
    return true
  }
}

export function setCompletionSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(COMPLETION_SOUND_KEY, enabled ? 'true' : 'false')
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function getAudioContext(): AudioContext | null {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    return AudioCtx ? new AudioCtx() : null
  } catch {
    return null
  }
}

function playNotes(
  notes: { freq: number; start: number; dur: number; gain: number; type?: OscillatorType }[],
  closeAfterMs: number
): void {
  const ctx = getAudioContext()
  if (!ctx) return
  try {
    const now = ctx.currentTime
    for (const n of notes) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = n.type ?? 'sine'
      osc.frequency.setValueAtTime(n.freq, now + n.start)
      gain.gain.setValueAtTime(0.0001, now + n.start)
      gain.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + n.start)
      osc.stop(now + n.start + n.dur + 0.02)
    }
    setTimeout(() => { void ctx.close().catch(() => {}) }, closeAfterMs)
  } catch {
    void ctx.close().catch(() => {})
  }
}

/** Plays a gentle, restrained dual-tone chime via Web Audio API. */
export function playGentleReminderChime(): void {
  playNotes([
    { freq: 659.25, start: 0, dur: 0.16, gain: 0.08 },     // E5
    { freq: 880.0, start: 0.13, dur: 0.28, gain: 0.07 }    // A5
  ], 600)
}

/** Crisp, uplifting two-note chime when completing a task. */
export function playTaskCompleteSound(force = false): void {
  if (!force && !isCompletionSoundEnabled()) return
  playNotes([
    { freq: 783.99, start: 0, dur: 0.11, gain: 0.055, type: 'triangle' },    // G5
    { freq: 1046.5, start: 0.075, dur: 0.22, gain: 0.06, type: 'sine' }      // C6
  ], 450)
}

/** Soft, subtle descending cue when reopening a completed task. */
export function playTaskReopenSound(): void {
  if (!isCompletionSoundEnabled()) return
  playNotes([
    { freq: 659.25, start: 0, dur: 0.09, gain: 0.04, type: 'sine' },         // E5
    { freq: 523.25, start: 0.065, dur: 0.14, gain: 0.038, type: 'sine' }     // C5
  ], 350)
}

/** Restrained, low muted cue when abandoning or cancelling a task. */
export function playTaskCloseSound(): void {
  if (!isCompletionSoundEnabled()) return
  playNotes([
    { freq: 440.0, start: 0, dur: 0.08, gain: 0.032, type: 'sine' },         // A4
    { freq: 349.23, start: 0.055, dur: 0.12, gain: 0.028, type: 'sine' }     // F4
  ], 300)
}

/** Ultra-light tactile tick for checklist items, with a warm resolution when all items finish. */
export function playChecklistTickSound(allDone = false): void {
  if (!isCompletionSoundEnabled()) return
  if (allDone) {
    playNotes([
      { freq: 783.99, start: 0, dur: 0.09, gain: 0.045, type: 'sine' },      // G5
      { freq: 987.77, start: 0.06, dur: 0.11, gain: 0.045, type: 'sine' },   // B5
      { freq: 1174.66, start: 0.12, dur: 0.20, gain: 0.05, type: 'sine' }    // D6
    ], 450)
  } else {
    playNotes([
      { freq: 880.0, start: 0, dur: 0.075, gain: 0.038, type: 'triangle' }   // A5
    ], 200)
  }
}

/** Warm, gentle major arpeggio when clearing all tasks for Today. */
export function playTodayClearedSound(): void {
  if (!isCompletionSoundEnabled()) return
  playNotes([
    { freq: 523.25, start: 0, dur: 0.16, gain: 0.05, type: 'sine' },         // C5
    { freq: 659.25, start: 0.08, dur: 0.18, gain: 0.05, type: 'sine' },      // E5
    { freq: 783.99, start: 0.16, dur: 0.20, gain: 0.055, type: 'sine' },     // G5
    { freq: 1046.5, start: 0.25, dur: 0.36, gain: 0.06, type: 'sine' }       // C6
  ], 800)
}
