import { ChevronDownIcon } from './Icons'

const FAQ_ITEMS = [
  {
    q: '不注册账号也能用吗？本地试用数据以后能同步到别的设备吗？',
    a: '可以。点击「免费试用」进入应用后，直接选择「先本地试用（免登录）」即可使用完整待办、自然语言快记与本机持续提醒。等你日后注册或登录云端账号时，ChopChop 会提示将你在本地创建的任务与清单一键无损合并到云端，不会覆盖已有数据。'
  },
  {
    q: '「持续提醒」具体怎么工作？会不会一直吵个不停？',
    a: '任务到点后会按你设定的间隔（如每 5 分钟、15 分钟或 30 分钟）温和跟进，直到你在任意一台设备上点「完成」「延后」或「知道了」。只要一端处理，其余所有设备会立即通过实时连接同步静默，绝不重复轰炸。'
  },
  {
    q: '电脑关掉窗口或者在后台忙别的事时，提醒还能收到吗？',
    a: '桌面端默认开启「关闭窗口时驻留系统托盘」，合掉主窗口后 ChopChop 仍在托盘安静待命，到点正常弹出系统通知并闪烁托盘徽标；按全局快捷键（默认 Alt+C / Alt+N）随时呼出或速记。'
  },
  {
    q: '断网或在高铁/飞机上编辑的任务会丢失吗？',
    a: '不会。ChopChop 采用离线优先设计：断网时照常查看、新建、勾选和编辑，改动自动记入本地离线队列；联网后自动按顺序回放同步。如果同一条任务在多端产生了修改冲突，会有可视化对话让你决定保留哪一份，绝不静默丢数据。'
  },
  {
    q: '我的任务隐私安全吗？如果以后不想用了，数据能全部带走和删干净吗？',
    a: '可以。ChopChop 不接入广告 SDK、不做跨应用追踪；桌面端凭证通过操作系统钥匙串（Windows DPAPI / macOS Keychain）加密保存。你可以在设置中随时一键导出标准 JSON 全量备份，也可以随时在应用内「永久注销账号并清空云端数据」。'
  },
  {
    q: '我是开发者/极客用户，支持自己部署服务器（Self-Host）吗？',
    a: '支持。除了直接连接官方云服务（gochopchop.com），桌面端在登录页「高级选项」中支持填入自建服务器地址，服务端提供完整的 Docker Compose 部署方案。'
  }
] as const

export default function FaqSection() {
  return (
    <section id="faq" className="section-block">
      <div className="site-container">
        <div className="section-head section-head--center">
          <div className="section-kicker">
            <span className="section-kicker-slash">//</span>
            <span>常见问题</span>
          </div>
          <h2 className="section-title">你可能关心的问题</h2>
        </div>

        <div className="faq-list">
          {FAQ_ITEMS.map((item, idx) => (
            <details key={item.q} className="faq-item" open={idx === 0}>
              <summary className="faq-summary">
                <span>{item.q}</span>
                <ChevronDownIcon size={18} className="faq-chevron" />
              </summary>
              <div className="faq-answer">
                <p>{item.a}</p>
              </div>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}
