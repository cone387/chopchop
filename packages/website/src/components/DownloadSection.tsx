import { useMemo } from 'react'
import { detectVisitorOs, PLATFORM_RELEASES, type PlatformId } from '../config/releases'
import {
  AndroidIcon,
  AppleIcon,
  ArrowRightIcon,
  CheckIcon,
  DownloadIcon,
  ExternalLinkIcon,
  GlobeIcon,
  WindowsIcon
} from './Icons'

function PlatformIcon({ id }: { id: PlatformId }) {
  switch (id) {
    case 'web':
      return <GlobeIcon size={22} />
    case 'windows':
      return <WindowsIcon size={20} />
    case 'macos':
      return <AppleIcon size={22} />
    case 'ios':
      return <AppleIcon size={22} />
    case 'android':
      return <AndroidIcon size={22} />
  }
}

export default function DownloadSection() {
  const visitorOs = useMemo(() => detectVisitorOs(), [])

  return (
    <section id="download" className="section-block section-block--tinted">
      <div className="site-container">
        <div className="section-head section-head--center">
          <div className="section-kicker">
            <span className="section-kicker-slash">//</span>
            <span>全平台覆盖</span>
          </div>
          <h2 className="section-title">现在就能用，挑你最顺手的那一端</h2>
          <p className="section-desc">
            网页版打开即用、免注册本地试用；Windows 与 macOS 桌面端已提供官网直装包并内置自动更新，各大应用商店与移动端即将陆续上架。
          </p>
        </div>

        <div className="download-grid">
          {PLATFORM_RELEASES.map(item => {
            const isRecommended =
              (visitorOs === 'windows' && item.id === 'windows') ||
              (visitorOs === 'macos' && item.id === 'macos') ||
              ((visitorOs === 'mobile' || visitorOs === 'other') && item.id === 'web')
            const isLive = item.status === 'live'

            return (
              <article
                key={item.id}
                className={`download-card${isRecommended ? ' is-recommended' : ''}${!isLive ? ' is-soon' : ''}`}
              >
                <div className="download-card-head">
                  <span className={`download-platform-icon${isLive ? ' is-live' : ''}`}>
                    <PlatformIcon id={item.id} />
                  </span>
                  <div className="download-badges">
                    {isRecommended && <span className="dl-pill dl-pill--rec">适合当前设备</span>}
                    <span className={`dl-pill ${isLive ? 'dl-pill--live' : 'dl-pill--soon'}`}>
                      {item.badge}
                    </span>
                  </div>
                </div>

                <h3>{item.name}</h3>
                <p className="download-tagline">{item.tagline}</p>

                <ul className="download-highlights">
                  {item.highlights.map(text => (
                    <li key={text}>
                      <CheckIcon size={13} className="dl-check-icon" />
                      <span>{text}</span>
                    </li>
                  ))}
                </ul>

                <div className="download-card-footer">
                  {isLive && item.primaryCta.href ? (
                    <a
                      href={item.primaryCta.href}
                      className={`btn ${item.id === 'web' || isRecommended ? 'btn-primary' : 'btn-secondary'}`}
                      target={item.primaryCta.external ? '_blank' : undefined}
                      rel={item.primaryCta.external ? 'noopener noreferrer' : undefined}
                      download={item.id === 'windows' || item.id === 'macos' ? '' : undefined}
                    >
                      {item.id === 'windows' || item.id === 'macos' || item.primaryCta.external ? <DownloadIcon size={16} /> : <ArrowRightIcon size={16} />}
                      <span>{item.primaryCta.label}</span>
                      {item.primaryCta.external && <ExternalLinkIcon size={13} />}
                    </a>
                  ) : (
                    <button type="button" className="btn btn-disabled" disabled>
                      {item.primaryCta.label}
                    </button>
                  )}

                  <div className="download-meta-row">
                    <span>{item.primaryCta.meta}</span>
                    {item.store && (
                      item.store.status === 'live' && item.store.href ? (
                        <a
                          href={item.store.href}
                          className="download-store-link"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {item.store.label}
                        </a>
                      ) : (
                        <span className="download-store-soon">{item.store.label}</span>
                      )
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      </div>
    </section>
  )
}
