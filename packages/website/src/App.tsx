import { useEffect, useState } from 'react'
import SiteHeader from './components/SiteHeader'
import HeroSection from './components/HeroSection'
import PromoFilmSection from './components/PromoFilmSection'
import InteractivePlayground from './components/InteractivePlayground'
import FeatureBento from './components/FeatureBento'
import RecurrenceShowcase from './components/RecurrenceShowcase'
import DownloadSection from './components/DownloadSection'
import FaqSection from './components/FaqSection'
import SiteFooter from './components/SiteFooter'

const THEME_STORAGE_KEY = 'chopchop:site-theme:v1'

function resolveInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark'
  }
  return 'light'
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(resolveInitialTheme)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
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
        <HeroSection />
        <PromoFilmSection />
        <InteractivePlayground />
        <FeatureBento />
        <RecurrenceShowcase />
        <DownloadSection />
        <FaqSection />
      </main>
      <SiteFooter />
    </div>
  )
}
