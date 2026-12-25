import { BellIcon, CheckIcon, RepeatIcon, ShieldIcon, SparkleIcon, WifiOffIcon } from './Icons'

export default function FeatureBento() {
  return (
    <section id="features" className="section-block section-block--tinted">
      <div className="site-container">
        <div className="section-head">
          <div className="section-kicker">
            <span className="section-kicker-slash">//</span>
            <span>核心产品力</span>
          </div>
          <h2 className="section-title">轻量顺手，但不妥协任何一个关键细节</h2>
          <p className="section-desc">
            从打开软件的第 1 秒到断网出差、多端切换与长期数据归档，ChopChop 把个人待办中最容易踩坑的环节全部打磨到位。
          </p>
        </div>

        <div className="bento-grid">
          {/* Card 1: Wide — Persistent Reminder + Local Fallback */}
          <article className="bento-card bento-card--wide">
            <div className="bento-card-top">
              <span className="bento-icon bento-icon--brand">
                <BellIcon size={18} />
              </span>
              <span className="bento-tag">核心差异化</span>
            </div>
            <h3>追着你办完的持续提醒，断网也不漏报</h3>
            <p>
              不再因为开会没看屏幕、随手划掉一条系统通知就彻底错过。任务到点按自定义间隔持续提醒；桌面端关掉窗口自动驻留托盘；即便断网或处于本地试用模式，本机兜底引擎照常准时响铃。
            </p>
            <div className="bento-visual-timeline" aria-hidden="true">
              <div className="bento-tl-step">
                <span className="bento-tl-time tabular">14:00</span>
                <span className="bento-tl-dot" />
                <span className="bento-tl-text">首次到点提醒</span>
              </div>
              <div className="bento-tl-line" />
              <div className="bento-tl-step">
                <span className="bento-tl-time tabular">14:05</span>
                <span className="bento-tl-dot is-pulse" />
                <span className="bento-tl-text">第 2 次持续跟进</span>
              </div>
              <div className="bento-tl-line" />
              <div className="bento-tl-step is-done">
                <span className="bento-tl-time tabular">14:07</span>
                <span className="bento-tl-dot is-done">
                  <CheckIcon size={10} />
                </span>
                <span className="bento-tl-text">任一端处理 → 全端静默</span>
              </div>
            </div>
          </article>

          {/* Card 2: Offline-first */}
          <article className="bento-card">
            <div className="bento-card-top">
              <span className="bento-icon bento-icon--azure">
                <WifiOffIcon size={18} />
              </span>
              <span className="bento-tag">离线优先</span>
            </div>
            <h3>高铁飞机上照常干活</h3>
            <p>
              断网时新建、勾选、修改全部即时响应并写入本地队列；重新联网自动按序回放同步，如遇多端冲突支持可视化逐条处理，绝不静默丢改动。
            </p>
            <div className="bento-mini-pills" aria-hidden="true">
              <span className="mini-pill mini-pill--amber">离线队列 · 3 项待同步</span>
              <span className="mini-pill mini-pill--mint">恢复联网 · 自动回放 ✓</span>
            </div>
          </article>

          {/* Card 3: Zero-friction Trial */}
          <article className="bento-card">
            <div className="bento-card-top">
              <span className="bento-icon bento-icon--mint">
                <SparkleIcon size={18} />
              </span>
              <span className="bento-tag">零门槛上手</span>
            </div>
            <h3>免注册本地试用，想上云再一键导入</h3>
            <p>
              不用一上来就被弹窗逼着填手机号或注册账号。打开网页或客户端直接进入「本地试用」，日后登录账号时一键把本地任务与清单无损合并到云端。
            </p>
            <div className="bento-mini-flow" aria-hidden="true">
              <span>免登录即用</span>
              <i>→</i>
              <span>本地数据沉淀</span>
              <i>→</i>
              <span className="is-accent">一键无损迁移上云</span>
            </div>
          </article>

          {/* Card 4: Views, Shortcuts & Themes */}
          <article className="bento-card">
            <div className="bento-card-top">
              <span className="bento-icon bento-icon--violet">
                <RepeatIcon size={18} />
              </span>
              <span className="bento-tag">高自由度工作台</span>
            </div>
            <h3>列表与看板双视图，全键盘高频操控</h3>
            <p>
              同一个清单随时在列表与看板间切换，支持自定义视图、自定义字段、全局快捷键随时唤起快记（Alt+N / Alt+C / ⌘K），以及明暗外观与 6 套精选主题配色。
            </p>
            <div className="bento-swatches" aria-hidden="true">
              <span style={{ background: '#d6282f' }} title="ChopChop 红" />
              <span style={{ background: '#0a74da' }} title="经典蓝" />
              <span style={{ background: '#6c5ce7' }} title="暮色紫" />
              <span style={{ background: '#d6336c' }} title="莓果粉" />
              <span style={{ background: '#15803d' }} title="森屿绿" />
              <span style={{ background: '#c2410c' }} title="琥珀橙" />
              <kbd>⌘K</kbd>
              <kbd>Alt+N</kbd>
            </div>
          </article>

          {/* Card 5: Wide — Privacy & Data Ownership */}
          <article className="bento-card bento-card--wide">
            <div className="bento-card-top">
              <span className="bento-icon bento-icon--mint">
                <ShieldIcon size={18} />
              </span>
              <span className="bento-tag">隐私与自主权</span>
            </div>
            <h3>你的待办只属于你：无广告、无追踪、随时完整带走</h3>
            <p>
              不接入任何第三方广告与跨应用追踪 SDK；桌面端登录凭证由系统钥匙串（Windows DPAPI / macOS Keychain）加密守护；内置标准 JSON 一键全量导出与恢复（恢复前自动安全备份），也可随时在应用内永久注销账号并清空全部云端数据。
            </p>
            <div className="bento-trust-grid" aria-hidden="true">
              <div>
                <strong>0 广告 / 0 追踪</strong>
                <span>纯粹个人效率工具</span>
              </div>
              <div>
                <strong>JSON 全量备份</strong>
                <span>随时导出、无锁定</span>
              </div>
              <div>
                <strong>一键永久注销</strong>
                <span>彻底清空云端数据</span>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  )
}
