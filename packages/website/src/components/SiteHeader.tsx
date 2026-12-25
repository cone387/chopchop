import { useEffect, useRef, useState } from 'react'
import { SITE_LINKS } from '../config/releases'
import { ChopChopIcon } from './ChopChopMark'
import { MoonIcon, SunIcon } from './Icons'

interface SiteHeaderProps {
  theme: 'light' | 'dark'
  onToggleTheme: () => void
}

const NAV_SECTIONS = [
  { id: 'demo', label: '视频' },
  { id: 'playground', label: '体验' },
  { id: 'features', label: '特色' },
  { id: 'recurrence', label: '重复' },
  { id: 'download', label: '下载' },
  { id: 'faq', label: 'FAQ' }
] as const

type NavSectionId = (typeof NAV_SECTIONS)[number]['id']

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

    const resolveActiveSection = (): NavSectionId | null => {
      const elements = NAV_SECTIONS
        .map(item => ({ id: item.id, el: document.getElementById(item.id) }))
        .filter((entry): entry is { id: NavSectionId; el: HTMLElement } => entry.el !== null)

      if (elements.length === 0) return null

      const viewportH = window.innerHeight || 800
      const probeY = Math.min(200, Math.max(120, Math.round(viewportH * 0.25)))
      const firstRect = elements[0].el.getBoundingClientRect()
      const lastRect = elements[elements.length - 1].el.getBoundingClientRect()
      if (firstRect.top < 0 && lastRect.bottom <= viewportH + 24) {
        return elements[elements.length - 1].id
      }

      let current: NavSectionId | null = null
      for (const { id, el } of elements) {
        if (el.getBoundingClientRect().top <= probeY) {
          current = id
        } else {
          break
        }
      }
      return current
    }

    const syncActiveSection = () => {
      scheduled = false
      rafId = 0
      if (Date.now() < clickLockUntilRef.current) return
      setActiveSection(resolveActiveSection())
    }

    const onScrollOrResize = () => {
      if (scheduled) return
      scheduled = true
      rafId = window.requestAnimationFrame(syncActiveSection)
    }

    const onHashChange = () => {
      const hash = window.location.hash.replace(/^#/, '')
      if (NAV_SECTIONS.some(item => item.id === hash)) {
        setActiveSection(hash as NavSectionId)
      }
    }

    syncActiveSection()
    window.addEventListener('scroll', onScrollOrResize, { passive: true })
    window.addEventListener('resize', onScrollOrResize, { passive: true })
    window.addEventListener('hashchange', onHashChange)
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      window.removeEventListener('scroll', onScrollOrResize)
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
