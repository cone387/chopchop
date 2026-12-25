import { useMemo, useState } from 'react'
import { detectVisitorOs, SITE_LINKS } from '../config/releases'
import workspaceListImg from '../assets/screenshots/workspace-list.png'
import workspaceDarkImg from '../assets/screenshots/workspace-dark.png'
import reminderDrawerImg from '../assets/screenshots/reminder-drawer.png'
import boardViewImg from '../assets/screenshots/board-view.png'
import { ArrowRightIcon, CheckIcon, DownloadIcon } from './Icons'

interface HeroSectionProps {
  theme: 'light' | 'dark'
}

type HeroShotId = 'workspace' | 'reminder' | 'board' | 'dark'

export default function HeroSection({ theme }: HeroSectionProps) {
  const os = useMemo(() => detectVisitorOs(), [])
  const [selectedShot, setSelectedShot] = useState<HeroShotId | null>(null)

  const secondaryCtaLabel =
    os === 'macos'
      ? '下载 macOS 版'
      : os === 'windows'
      ? '下载 Windows 版'
      : '下载桌面端'

  const activeShot: HeroShotId = selectedShot ?? (theme === 'dark' ? 'dark' : 'workspace')

  const shots: Record<HeroShotId, { label: string; src: string; alt: string; caption: string }> = {
    workspace: {
      label: '今日列表',
      src: workspaceListImg,
      alt: 'ChopChop 今日待办真实界面截图（浅色模式）',
      caption: '今日视图 · 实际界面（示例内容）· 点击查看大图'
    },
    reminder: {
      label: '提醒中心',
      src: reminderDrawerImg,
      alt: 'ChopChop 持续提醒抽屉真实界面截图',
      caption: '持续提醒抽屉 · 实际界面（示例内容）· 点击查看大图'
    },
    board: {
      label: '多列看板',
      src: boardViewImg,
      alt: 'ChopChop 看板视图真实界面截图',
      caption: '多列看板视图 · 实际界面（示例内容）· 点击查看大图'
    },
    dark: {
      label: '深色模式',
      src: workspaceDarkImg,
      alt: 'ChopChop 深色模式真实界面截图',
      caption: '深色外观 · 实际界面（示例内容）· 点击查看大图'
    }
  }

  const current = shots[activeShot]

  return (
    <>
      <section id="top" className="hero-section">
        <div className="hero-backdrop" aria-hidden="true" />
        <div className="site-container">
          <div className="hero-copy">
            <div className="hero-eyebrow">
              <span className="hero-eyebrow-dot" aria-hidden="true" />
              <span>Desktop · Web · iOS · Android 全端同步</span>
            </div>

            <h1 className="hero-title">
              待办不止记下来，
              <br />
              更要追着你<span className="hero-title-accent">麻溜搞定</span>
            </h1>

            <p className="hero-subtitle">
              <strong>一个接一个，麻溜搞定。</strong>
              ChopChop 专为「提醒响一次就忘」打造——一句话自然语言秒建任务，到点按间隔多端持续提醒，任一端处理即全端同步静默。
            </p>

            <div className="hero-actions">
              <a href={SITE_LINKS.app} className="btn btn-primary btn-lg">
                <span>进入网页版（免登录试用）</span>
                <ArrowRightIcon size={17} />
              </a>
              <a href="#download" className="btn btn-secondary btn-lg">
                <DownloadIcon size={17} />
                <span>{secondaryCtaLabel}</span>
              </a>
            </div>

            <ul className="hero-trust-strip" aria-label="核心保障">
              <li>
                <CheckIcon size={14} className="hero-trust-icon" />
                <span>零门槛本地试用，无需先注册</span>
              </li>
              <li>
                <CheckIcon size={14} className="hero-trust-icon" />
                <span>断网离线照常读写，联网自动同步</span>
              </li>
              <li>
                <CheckIcon size={14} className="hero-trust-icon" />
                <span>无广告无追踪，JSON 数据随时导出</span>
              </li>
            </ul>
          </div>

          {/* Real Product Screenshot Showcase */}
          <figure className="hero-stage">
            <div className="hero-shot-switcher" role="tablist" aria-label="切换产品实机界面">
              {(Object.keys(shots) as HeroShotId[]).map(id => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={activeShot === id}
                  className={`hero-shot-tab${activeShot === id ? ' is-active' : ''}`}
                  onClick={() => setSelectedShot(id)}
                >
                  {shots[id].label}
                </button>
              ))}
            </div>

            <a
              href={current.src}
              target="_blank"
              rel="noopener noreferrer"
              className="hero-shot-frame"
              aria-label={`在新标签查看高清原图：${current.alt}`}
            >
              <img
                src={current.src}
                width={1920}
                height={1200}
                alt={current.alt}
                className="hero-shot-img"
              />
            </a>

            <figcaption className="hero-stage-caption">{current.caption}</figcaption>
          </figure>
        </div>
      </section>

      <section className="trust-strip-band" aria-label="能力速览">
        <div className="site-container trust-strip-inner">
          <span>Windows / macOS</span>
          <span aria-hidden="true">·</span>
          <span>Web 网页版</span>
          <span aria-hidden="true">·</span>
          <span>iOS / Android</span>
          <span aria-hidden="true">·</span>
          <span>多端持续提醒</span>
          <span aria-hidden="true">·</span>
          <span>自然语言快记</span>
          <span aria-hidden="true">·</span>
          <span>离线优先</span>
          <span aria-hidden="true">·</span>
          <span>深浅多主题</span>
        </div>
      </section>
    </>
  )
}
