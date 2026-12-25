import type { CSSProperties } from 'react'
import { isTaskClosedStatus, type TaskStatus } from '@chopchop/shared'

interface TaskCompleteButtonProps {
  done: boolean
  status?: TaskStatus
  completing?: boolean
  closingStatus?: 'abandoned' | 'cancelled'
  reopening?: boolean
  disabled?: boolean
  title?: string
  ariaLabel: string
  onClick(): void
}

const BURST_PARTICLES: { tx: string; ty: string; color: string; delay: string; size: string }[] = [
  { tx: '0px', ty: '-16px', color: 'var(--tasks-completed)', delay: '20ms', size: '4px' },
  { tx: '14px', ty: '-8px', color: 'var(--accent)', delay: '40ms', size: '3.5px' },
  { tx: '14px', ty: '8px', color: 'var(--brand-coral)', delay: '30ms', size: '4px' },
  { tx: '0px', ty: '16px', color: 'var(--tasks-completed)', delay: '50ms', size: '3.5px' },
  { tx: '-14px', ty: '8px', color: 'var(--accent)', delay: '35ms', size: '4px' },
  { tx: '-14px', ty: '-8px', color: 'var(--brand-coral)', delay: '25ms', size: '3.5px' }
]

/** Priority-ring status button with animated SVG checkmark (done), cross (abandoned), dash (cancelled), or active indicator. */
export default function TaskCompleteButton({
  done,
  status,
  completing = false,
  closingStatus,
  reopening = false,
  disabled = false,
  title,
  ariaLabel,
  onClick
}: TaskCompleteButtonProps) {
  const effectiveStatus: TaskStatus = completing
    ? 'done'
    : closingStatus
      ? closingStatus
      : reopening
        ? 'open'
        : (status ?? (done ? 'done' : 'open'))
  const checked = (isTaskClosedStatus(effectiveStatus) && !reopening) || completing || Boolean(closingStatus)
  const reopeningFrom = reopening ? (status ?? (done ? 'done' : undefined)) : undefined
  return (
    <button
      type="button"
      className="tasks-complete"
      disabled={disabled || completing || Boolean(closingStatus) || reopening}
      data-done={checked || undefined}
      data-status={effectiveStatus}
      data-completing={completing || undefined}
      data-closing={closingStatus || undefined}
      data-reopening={reopening || undefined}
      data-reopening-from={reopeningFrom}
      title={title}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      <span className="tasks-complete-circle" aria-hidden="true">
        {effectiveStatus === 'abandoned' ? (
          <svg className="tasks-complete-check tasks-complete-glyph" viewBox="0 0 12 12" fill="none">
            <path d="M3.2 3.2L8.8 8.8M8.8 3.2L3.2 8.8" />
          </svg>
        ) : effectiveStatus === 'cancelled' ? (
          <svg className="tasks-complete-check tasks-complete-glyph" viewBox="0 0 12 12" fill="none">
            <path d="M2.8 6H9.2" />
          </svg>
        ) : (
          <svg className="tasks-complete-check" viewBox="0 0 12 12" fill="none">
            <path d="M2.6 6.2L5.0 8.6L9.5 3.6" />
          </svg>
        )}
      </span>
      {completing && (
        <span className="tasks-complete-burst" aria-hidden="true">
          <span className="tasks-complete-ring" />
          {BURST_PARTICLES.map((particle, index) => (
            <span
              key={index}
              className="tasks-complete-dot"
              style={{
                '--tx': particle.tx,
                '--ty': particle.ty,
                '--dot-color': particle.color,
                '--dot-delay': particle.delay,
                '--dot-size': particle.size
              } as CSSProperties}
            />
          ))}
        </span>
      )}
      {reopening && (
        <span className="tasks-complete-burst" aria-hidden="true">
          <span className="tasks-reopen-ring" />
        </span>
      )}
    </button>
  )
}
