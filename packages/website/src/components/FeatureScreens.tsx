import reminderDrawerImg from '../assets/screenshots/reminder-drawer.png'
import quickAddNlpImg from '../assets/screenshots/quick-add-nlp.png'
import boardViewImg from '../assets/screenshots/board-view.png'
import settingsDataImg from '../assets/screenshots/settings-data.png'

interface ScreenHighlight {
  id: string
  tag: string
  title: string
  desc: string
  src: string
  alt: string
}

const SCREEN_HIGHLIGHTS: ScreenHighlight[] = [
  {
    id: 'reminder',
    tag: '持续提醒',
    title: '追着你办完，一端处理全端静默',
    desc: '按自定义间隔持续提醒；任意一端点击完成、延后或知道了，其余设备立刻同步静默，关窗仍驻留托盘。',
    src: reminderDrawerImg,
    alt: 'ChopChop 提醒中心持续提醒抽屉真实截图'
  },
  {
    id: 'nlp',
    tag: '自然语言快记',
    title: '一句话自动拆出时间、提醒与清单',
    desc: '顶部输入框直接打大白话，本地毫秒级识别截止时间、提前提醒、高优先级与 #清单，断网同样可用。',
    src: quickAddNlpImg,
    alt: 'ChopChop 顶部自然语言快记实时识别预览真实截图'
  },
  {
    id: 'board',
    tag: '列表 / 看板',
    title: '双视图自由切换，配合 Ctrl+K 秒搜',
    desc: '同一份待办随时切换列表与多列看板，支持自定义视图、字段与 6 套配色主题，轻快不杂乱。',
    src: boardViewImg,
    alt: 'ChopChop 多列看板视图真实截图'
  },
  {
    id: 'data',
    tag: '离线与数据自主',
    title: '免注册本地试用，JSON 随时完整带走',
    desc: '断网照常读写并自动排队同步；无广告无跨应用追踪，支持一键导出/恢复 JSON 备份与应用内永久注销。',
    src: settingsDataImg,
    alt: 'ChopChop 设置页数据与备份真实截图'
  }
]

export default function FeatureScreens() {
  return (
    <section id="screens" className="section-block">
      <div className="site-container">
        <div className="section-head section-head--center">
          <div className="section-kicker">
            <span className="section-kicker-slash">//</span>
            <span>核心界面一览</span>
          </div>
          <h2 className="section-title">直接看 ChopChop 真实界面</h2>
          <p className="section-desc">
            全部为当前版本实际运行截图（示例内容），点击任意画面即可新标签查看高清原图。
          </p>
        </div>

        <div className="screens-grid">
          {SCREEN_HIGHLIGHTS.map(item => (
            <figure key={item.id} className="screen-card">
              <a
                href={item.src}
                target="_blank"
                rel="noopener noreferrer"
                className="screen-shot-link"
                aria-label={`查看高清原图：${item.alt}`}
              >
                <img
                  src={item.src}
                  width={1920}
                  height={1200}
                  loading="lazy"
                  alt={item.alt}
                  className="screen-shot-img"
                />
              </a>
              <figcaption className="screen-card-body">
                <div className="screen-card-meta">
                  <span className="screen-tag">{item.tag}</span>
                  <span className="screen-hint">实际界面 · 示例内容</span>
                </div>
                <h3>{item.title}</h3>
                <p>{item.desc}</p>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  )
}
