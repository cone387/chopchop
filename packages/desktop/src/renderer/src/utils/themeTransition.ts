export interface TransitionOrigin {
  x: number
  y: number
}

interface ViewTransitionLike {
  ready: Promise<void>
  finished: Promise<void>
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void) => ViewTransitionLike
}

/** Extract viewport coordinates from a mouse or keyboard-triggered click event. */
export function getEventTransitionOrigin(event?: {
  clientX?: number
  clientY?: number
  currentTarget?: EventTarget | null
}): TransitionOrigin | undefined {
  if (!event) return undefined
  if (typeof event.clientX === 'number' && typeof event.clientY === 'number' && (event.clientX > 0 || event.clientY > 0)) {
    return { x: event.clientX, y: event.clientY }
  }
  const el = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  if (el) {
    const rect = el.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  }
  return undefined
}

/**
 * Applies a theme/palette DOM mutation with a circular clip-path View Transition
 * expanding smoothly from the clicked coordinate. Falls back silently when
 * unsupported or when prefers-reduced-motion is enabled.
 */
export function runThemeViewTransition(applyDomChange: () => void, origin?: TransitionOrigin): void {
  const doc = document as DocumentWithViewTransition
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (!doc.startViewTransition || reducedMotion) {
    applyDomChange()
    return
  }

  const x = origin?.x ?? window.innerWidth / 2
  const y = origin?.y ?? window.innerHeight / 2
  const endRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  )

  document.documentElement.classList.add('cc-theme-transitioning')
  try {
    const transition = doc.startViewTransition(() => {
      applyDomChange()
    })
    void transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`
            ]
          },
          {
            duration: 460,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)'
          }
        )
      })
      .catch(() => {})
    void transition.finished.finally(() => {
      document.documentElement.classList.remove('cc-theme-transitioning')
    })
  } catch {
    document.documentElement.classList.remove('cc-theme-transitioning')
    applyDomChange()
  }
}
