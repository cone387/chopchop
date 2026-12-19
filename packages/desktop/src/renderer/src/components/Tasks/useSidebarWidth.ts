import { useState, type PointerEvent as ReactPointerEvent } from 'react'

const SIDEBAR_WIDTH_KEY = 'chopchop:sidebar-width:v1'
export const SIDEBAR_MIN_WIDTH = 180
export const SIDEBAR_MAX_WIDTH = 420
export const SIDEBAR_DEFAULT_WIDTH = 224

const clampWidth = (value: number) => Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, Math.round(value)))

function readSavedWidth(): number {
  try {
    const saved = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY))
    return Number.isFinite(saved) && saved >= SIDEBAR_MIN_WIDTH && saved <= SIDEBAR_MAX_WIDTH ? saved : SIDEBAR_DEFAULT_WIDTH
  } catch {
    return SIDEBAR_DEFAULT_WIDTH
  }
}

function saveWidth(value: number) {
  try { localStorage.setItem(SIDEBAR_WIDTH_KEY, String(value)) } catch { /* width is a cosmetic preference */ }
}

/** Drag-to-resize sidebar width, persisted locally. */
export default function useSidebarWidth() {
  const [sidebarWidth, setSidebarWidth] = useState<number>(readSavedWidth)
  const [resizingSidebar, setResizingSidebar] = useState(false)

  const startSidebarResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (window.innerWidth <= 640) return
    event.preventDefault()
    const target = event.currentTarget
    const startX = event.clientX
    const startW = sidebarWidth
    target.setPointerCapture(event.pointerId)
    setResizingSidebar(true)
    const onMove = (e: PointerEvent) => {
      setSidebarWidth(clampWidth(startW + (e.clientX - startX)))
    }
    const onUp = (e: PointerEvent) => {
      target.releasePointerCapture(e.pointerId)
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onUp)
      target.removeEventListener('pointercancel', onUp)
      setResizingSidebar(false)
      saveWidth(clampWidth(startW + (e.clientX - startX)))
    }
    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onUp)
    target.addEventListener('pointercancel', onUp)
  }

  const resetSidebarWidth = () => {
    setSidebarWidth(SIDEBAR_DEFAULT_WIDTH)
    saveWidth(SIDEBAR_DEFAULT_WIDTH)
  }

  return { sidebarWidth, resizingSidebar, startSidebarResize, resetSidebarWidth }
}
