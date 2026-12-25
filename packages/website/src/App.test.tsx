import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import App from './App'
import { resolveActiveSectionId } from './components/SiteHeader'
import { SITE_LINKS } from './config/releases'

describe('ChopChop official landing page guardrails', () => {
  const html = renderToStaticMarkup(<App />)

  it('renders semantic landmarks and skip-to-content link', () => {
    expect(html).toContain('href="#landing-main"')
    expect(html).toContain('<header')
    expect(html).toContain('<nav aria-label="产品导航"')
    expect(html).toContain('<main id="landing-main"')
    expect(html).toContain('<figure')
    expect(html).toContain('<figcaption')
    expect(html).toContain('<footer')
  })

  it('renders real product screenshots with explicit dimensions and lazy loading below the fold', () => {
    expect(html).toContain('workspace-list.png')
    expect(html).toContain('reminder-drawer.png')
    expect(html).toContain('quick-add-nlp.png')
    expect(html).toContain('board-view.png')
    expect(html).toContain('settings-data.png')
    expect(html).toContain('recurrence-panel.png')
    expect(html).toContain('width="1920"')
    expect(html).toContain('height="1200"')
    expect(html).toContain('loading="lazy"')
    expect(html).toContain('实际界面')
  })

  it('keeps promo film zero-block on first paint with preload="none", poster, and play button', () => {
    expect(html).toContain('src="/media/promo-16x9.mp4"')
    expect(html).toContain('poster="/media/promo-poster.jpg"')
    expect(html).toContain('preload="none"')
    expect(html).toContain('播放宣传片 · 00:30')
  })

  it('exposes accurate app, release, and legal compliance links without exaggerated claims', () => {
    expect(html).toContain(`href="${SITE_LINKS.app}"`)
    expect(html).toContain(`href="${SITE_LINKS.windowsDownload}"`)
    expect(html).toContain(`href="${SITE_LINKS.macosDownload}"`)
    expect(html).toContain(`href="${SITE_LINKS.privacy}"`)
    expect(html).toContain(`href="${SITE_LINKS.terms}"`)
    expect(html).not.toContain('github.com/cone387/chopchop')
    expect(html).not.toContain('永久免费')
  })

  it('computes Scroll Spy active section accurately including bottom-of-page fallback', () => {
    const mockEntries = [
      { id: 'demo' as const, top: -600, bottom: -100 },
      { id: 'screens' as const, top: -50, bottom: 520 },
      { id: 'playground' as const, top: 560, bottom: 1000 },
      { id: 'recurrence' as const, top: 1040, bottom: 1500 },
      { id: 'download' as const, top: 1540, bottom: 2000 },
      { id: 'faq' as const, top: 2040, bottom: 2450 }
    ]
    expect(resolveActiveSectionId(mockEntries, 900)).toBe('screens')

    const nearBottom = [
      { id: 'demo' as const, top: -2200, bottom: -1700 },
      { id: 'screens' as const, top: -1600, bottom: -1100 },
      { id: 'playground' as const, top: -1000, bottom: -600 },
      { id: 'recurrence' as const, top: -550, bottom: -100 },
      { id: 'download' as const, top: -50, bottom: 450 },
      { id: 'faq' as const, top: 480, bottom: 860 }
    ]
    expect(resolveActiveSectionId(nearBottom, 900)).toBe('faq')
  })
})
