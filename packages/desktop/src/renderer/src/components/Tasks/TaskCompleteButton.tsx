import type { CSSProperties } from 'react'

interface TaskCompleteButtonProps {
  done: boolean
  completing?: boolean
  reopening?: boolean
  disabled?: boolean
  title?: string
  ariaLabel: string
  onClick(): void
}

const BURST_PARTICLES: { tx: string; ty: string; color: string; delay: string; size: string }[] = [
  { tx: '0px', ty: '-16px', color: 'var(--brand-mint)', delay: '20ms', size: '4px' },
  { tx: '14px', ty: '-8px', color: 'var(--brand-azure)', delay: '40ms', size: '3.5px' },
  { tx: '14px', ty: '8px', color: 'var(--brand-coral)', delay: '30ms', size: '4px' },
  { tx: '0px', ty: '16px', color: 'var(--brand-mint)', delay: '50ms', size: '3.5px' },
  { tx: '-14px', ty: '8px', color: 'var(--brand-azure)', delay: '35ms', size: '4px' },
  { tx: '-14px', ty: '-8px', color: 'var(--brand-coral)', delay: '25ms', size: '3.5px' }
]

/** Priority-ring completion button with animated SVG checkmark, ripple, and brand-color burst particles. */
export default function TaskCompleteButton({
  done,
  completing = false,
  reopening = false,
  disabled = false,
  title,
  ariaLabel,
  onClick
}: TaskCompleteButtonProps) {
  const checked = (done && !reopening) || completing
  return (
    <button
      type="button"
      className="tasks-complete"
      disabled={disabled || completing || reopening}
      data-done={checked || undefined}
      data-completing={completing || undefined}
      data-reopening={reopening || undefined}
      title={title}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      <span className="tasks-complete-circle" aria-hidden="true">
        <svg className="tasks-complete-check" viewBox="0 0 12 12" fill="none">
          <path d="M2.6 6.2L5.0 8.6L9.5 3.6" />
        </svg>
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
