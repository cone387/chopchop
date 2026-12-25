import { SITE_LINKS } from '../config/releases'
import { ChopChopIcon } from './ChopChopMark'
import { ArrowRightIcon, DownloadIcon } from './Icons'

export default function SiteFooter() {
  return (
    <>
      <section className="cta-banner-section">
        <div className="site-container">
          <div className="cta-banner">
            <div className="cta-banner-slash" aria-hidden="true">//</div>
            <div className="cta-banner-copy">
              <h2>别让重要的事，止步于「响过一次」。</h2>
              <p>免登录打开网页版即可开始体验，或者下载桌面端常驻托盘，一个接一个麻溜搞定。</p>
            </div>
            <div className="cta-banner-actions">
              <a href={SITE_LINKS.app} className="btn btn-primary btn-lg">
                <span>免费开始使用</span>
                <ArrowRightIcon size={17} />
              </a>
              <a href="#download" className="btn btn-secondary btn-lg">
                <DownloadIcon size={17} />
                <span>下载桌面端</span>
              </a>
            </div>
          </div>
        </div>
      </section>

      <footer className="site-footer">
        <div className="site-container site-footer-inner">
          <div className="site-footer-brand">
            <div className="site-footer-logo-row">
              <ChopChopIcon size={24} />
              <strong>ChopChop</strong>
            </div>
            <p>一个接一个，麻溜搞定。跨端个人待办与持续提醒助手。</p>
          </div>

          <div className="site-footer-links">
            <div className="site-footer-col">
              <h4>产品</h4>
              <a href={SITE_LINKS.app}>网页版应用</a>
              <a href="#screens">实机界面一览</a>
              <a href="#recurrence">重复调度引擎</a>
              <a href="#download">客户端下载</a>
            </div>
            <div className="site-footer-col">
              <h4>资源与合规</h4>
              <a href={SITE_LINKS.windowsDownload} download>
                Windows 直装包
              </a>
              <a href={SITE_LINKS.macosDownload} download>
                macOS 通用版
              </a>
              <a href={SITE_LINKS.privacy}>隐私政策</a>
              <a href={SITE_LINKS.terms}>服务条款</a>
              <a href={`mailto:${SITE_LINKS.supportEmail}`}>联系支持</a>
            </div>
          </div>
        </div>

        <div className="site-container site-footer-bottom">
          <span>© 2026 ChopChop · gochopchop.com</span>
          <span>支持邮箱：{SITE_LINKS.supportEmail}</span>
        </div>
      </footer>
    </>
  )
}
