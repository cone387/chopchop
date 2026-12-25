import { useEffect, useRef, useState } from 'react'
import { SITE_LINKS } from '../config/releases'
import { ChopChopIcon } from './ChopChopMark'
import { MoonIcon, SunIcon } from './Icons'

interface SiteHeaderProps {
  theme: 'light' | 'dark'
  onToggleTheme: () => void
}

export const NAV_SECTIONS = [
  { id: 'demo', label: '视频' },
  { id: 'screens', label: '界面' },
  { id: 'playground', label: '体验' },
  { id: 'recurrence', label: '重复' },
  { id: 'download', label: '下载' },
  { id: 'faq', label: 'FAQ' }
] as const

export type NavSectionId = (typeof NAV_SECTIONS)[number]['id']

export function resolveActiveSectionId(
  entries: { id: NavSectionId; top: number; bottom: number }[],
  viewportHeight: number
): NavSectionId | null {
  if (entries.length === 0) return null
  const probeY = Math.min(200, Math.max(120, Math.round(viewportHeight * 0.25)))
  const first = entries[0]
  const last = entries[entries.length - 1]
  if (first.top < 0 && last.bottom <= viewportHeight + 24) {
    return last.id
  }
  let current: NavSectionId | null = null
  for (const entry of entries) {
    if (entry.top <= probeY) {
      current = entry.id
    } else {
      break
    }
  }
  return current
}

export default function SiteHeader({ theme, onToggleTheme }: SiteHeaderProps) {
  const [activeSection, setActiveSection] = useState<NavSectionId | null>(() => {
    if (typeof window === 'undefined') return null
    const hash = window.location.hash.replace(/^#/, '')
    return NAV_SECTIONS.some(item => item.id === hash) ? (hash as NavSectionId) : null
  })
  const clickLockUntilRef = useRef(0)

  useEffect(() => {
    let rafId = 0
    let scheduled = false

    const syncActiveSection = () => {
      scheduled = false
      rafId = 0
      if (Date.now() < clickLockUntilRef.current) return
      const entries = NAV_SECTIONS
        .map(item => {
          const el = document.getElementById(item.id)
          if (!el) return null
          const rect = el.getBoundingClientRect()
          return { id: item.id, top: rect.top, bottom: rect.bottom }
        })
        .filter((entry): entry is { id: NavSectionId; top: number; bottom: number } => entry !== null)
      setActiveSection(resolveActiveSectionId(entries, window.innerHeight || 800))
    }

    const onScrollOrResize = () => {
      if (scheduled) return
      scheduled = true
      if (typeof window.requestAnimationFrame === 'function') {
        rafId = window.requestAnimationFrame(syncActiveSection)
      } else {
        syncActiveSection()
      }
    }

    const onHashChange = () => {
      const hash = window.location.hash.replace(/^#/, '')
      if (NAV_SECTIONS.some(item => item.id === hash)) {
        setActiveSection(hash as NavSectionId)
      }
    }

    syncActiveSection()
    window.addEventListener('scroll', onScrollOrResize, { passive: true })
    document.addEventListener('scroll', onScrollOrResize, { passive: true, capture: true })
    window.addEventListener('resize', onScrollOrResize, { passive: true })
    window.addEventListener('hashchange', onHashChange)
    return () => {
      if (rafId && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId)
      }
      window.removeEventListener('scroll', onScrollOrResize)
      document.removeEventListener('scroll', onScrollOrResize, true)
      window.removeEventListener('resize', onScrollOrResize)
      window.removeEventListener('hashchange', onHashChange)
    }
  }, [])

  const handleNavClick = (id: NavSectionId) => {
    setActiveSection(id)
    clickLockUntilRef.current = Date.now() + 650
  }

  return (
    <>
      <a href="#landing-main" className="site-skip">
        跳到主要内容
      </a>
      <header className="site-header">
        <nav aria-label="产品导航" className="site-container site-header-inner">
          <a href="#top" className="site-brand" aria-label="ChopChop 首页">
            <ChopChopIcon size={32} />
            <span className="site-brand-name">ChopChop</span>
          </a>

          <div className="site-nav">
            {NAV_SECTIONS.map(({ id, label }) => {
              const active = activeSection === id
              return (
                <a
                  key={id}
                  href={`#${id}`}
                  aria-current={active ? 'location' : undefined}
                  data-active={active ? 'true' : 'false'}
                  onClick={() => handleNavClick(id)}
                  className={`site-nav-link${active ? ' is-active' : ''}`}
                >
                  {label}
                </a>
              )
            })}
          </div>

          <div className="site-header-actions">
            <button
              type="button"
              className="site-theme-btn"
              onClick={onToggleTheme}
              title={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
              aria-label={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
            >
              {theme === 'dark' ? <SunIcon size={17} /> : <MoonIcon size={17} />}
            </button>
            <a href={SITE_LINKS.app} className="site-nav-cta">
              进入 ChopChop
            </a>
          </div>
        </nav>
      </header>
    </>
  )
}
