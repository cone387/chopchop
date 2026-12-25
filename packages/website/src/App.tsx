import { useEffect, useState } from 'react'
import SiteHeader from './components/SiteHeader'
import HeroSection from './components/HeroSection'
import PromoFilmSection from './components/PromoFilmSection'
import FeatureScreens from './components/FeatureScreens'
import InteractivePlayground from './components/InteractivePlayground'
import RecurrenceShowcase from './components/RecurrenceShowcase'
import DownloadSection from './components/DownloadSection'
import FaqSection from './components/FaqSection'
import SiteFooter from './components/SiteFooter'

const THEME_STORAGE_KEY = 'chopchop:site-theme:v1'
export const LANDING_PAGE_TITLE = 'ChopChop — 跨端个人待办与持续提醒助手 | 一个接一个，麻溜搞定'

function resolveInitialTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light'
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // ignore storage errors
  }
  if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark'
  }
  return 'light'
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(resolveInitialTheme)

  useEffect(() => {
    const previousTitle = document.title
    document.title = LANDING_PAGE_TITLE
    return () => {
      document.title = previousTitle
    }
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    document.documentElement.style.colorScheme = theme
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0f1013' : '#faf9f7')
  }, [theme])

  const handleToggleTheme = () => {
    setTheme(prev => {
      const next = prev === 'dark' ? 'light' : 'dark'
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next)
      } catch {
        // ignore
      }
      return next
    })
  }

  return (
    <div className="site-shell">
      <SiteHeader theme={theme} onToggleTheme={handleToggleTheme} />
      <main id="landing-main">
        <HeroSection theme={theme} />
        <PromoFilmSection />
        <FeatureScreens />
        <InteractivePlayground />
        <RecurrenceShowcase />
        <DownloadSection />
        <FaqSection />
      </main>
      <SiteFooter />
    </div>
  )
}
