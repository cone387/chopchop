import { useEffect, type RefObject } from 'react'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not(:disabled)',
  'input:not(:disabled):not([type="hidden"])',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  'summary:not([aria-disabled="true"])',
  '[tabindex]:not([tabindex="-1"]):not(:disabled)'
].join(', ')

function isElementFocusable(el: HTMLElement, root: HTMLElement): boolean {
  if (el.closest('[hidden], [aria-hidden="true"]')) return false
  let node: HTMLElement | null = el
  while (node && node !== root) {
    const parentDetails: HTMLDetailsElement | null = node.parentElement?.closest('details') ?? null
    if (parentDetails && !parentDetails.open) {
      const directSummary: Element | null = parentDetails.querySelector(':scope > summary')
      if (node !== directSummary && !directSummary?.contains(el)) return false
    }
    node = node.parentElement
  }
  return true
}

export function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(el => isElementFocusable(el, root))
}

/**
 * Traps Tab / Shift+Tab focus within an aria-modal container and restores
 * focus to the previously active element when deactivated or unmounted.
 */
export function useModalFocusTrap(containerRef: RefObject<HTMLElement | null>, active = true): void {
  useEffect(() => {
    if (!active) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null

    const raf = requestAnimationFrame(() => {
      const root = containerRef.current
      if (!root) return
      if (root.contains(document.activeElement)) return
      const controls = getFocusableElements(root)
      controls[0]?.focus()
    })

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.defaultPrevented) return
      const root = containerRef.current
      if (!root) return
      // Yield if a native top-layer <dialog> is open above this container.
      const topDialog = document.querySelector('dialog:modal')
      if (topDialog && !root.contains(topDialog)) return

      const controls = getFocusableElements(root)
      if (controls.length === 0) {
        event.preventDefault()
        return
      }
      const first = controls[0]
      const last = controls[controls.length - 1]
      const current = document.activeElement instanceof HTMLElement ? document.activeElement : null

      if (event.shiftKey) {
        if (!current || !root.contains(current) || current === first) {
          event.preventDefault()
          last.focus()
        }
      } else if (!current || !root.contains(current) || current === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('keydown', onKeyDown)
      if (previous?.isConnected) {
        try { previous.focus({ preventScroll: true }) } catch { /* ignore */ }
      }
    }
  }, [containerRef, active])
}
