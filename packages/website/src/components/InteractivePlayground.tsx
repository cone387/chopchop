import { useEffect, useMemo, useState } from 'react'
import { parseTaskLocally, repeatDescription, type TaskParseProjectHint } from '@chopchop/shared'
import { SITE_LINKS } from '../config/releases'
import { ArrowRightIcon, BellIcon, CheckIcon, ClockIcon, DesktopIcon, GlobeIcon, PhoneIcon, RepeatIcon, SparkleIcon } from './Icons'

const DEMO_PROJECTS: TaskParseProjectHint[] = [
  { id: 'work', name: '工作' },
  { id: 'life', name: '生活' },
  { id: 'study', name: '学习' }
]

const NLP_PRESETS = [
  '明天下午3点开产品评审 高优 提前15分钟提醒 #工作',
  '每个法定工作日早上9点喝水 提醒我 #生活',
  '每月最后一天17点提交报销单 高优 #工作',
  '每年农历八月十五给家里寄月饼 #生活',
  '30分钟后关火 紧急 提醒我',
  '每隔3天晚上8点背雅思词汇 #学习'
] as const

function formatDateTime(ts: number): string {
  const d = new Date(ts)
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const month = d.getMonth() + 1
  const day = d.getDate()
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return `${month}月${day}日 ${weekdays[d.getDay()]} ${hm}`
}

type SyncOutcome =
  | { kind: 'active' }
  | { kind: 'done'; actor: string }
  | { kind: 'snoozed'; actor: string; minutes: number }
  | { kind: 'acked'; actor: string }

export default function InteractivePlayground() {
  // 1. Live Natural Language Quick-Add (powered by real @chopchop/shared engine)
  const [nlpText, setNlpText] = useState<string>(NLP_PRESETS[0])
  const parsed = useMemo(
    () =>
      parseTaskLocally({
        text: nlpText,
        projects: DEMO_PROJECTS
      }),
    [nlpText]
  )

  const repeatLabel = useMemo(() => {
    if (!parsed.recurrence || parsed.recurrence === 'none') return null
    try {
      const desc = repeatDescription(parsed.recurrence, parsed.repeatRule ?? null)
      return desc && desc !== '不重复' ? desc : null
    } catch {
      return null
    }
  }, [parsed.recurrence, parsed.repeatRule])

  const projectName = useMemo(() => {
    if (!parsed.projectId) return null
    return DEMO_PROJECTS.find(p => p.id === parsed.projectId)?.name ?? null
  }, [parsed.projectId])

  // 2. Multi-Device Persistent Reminder Simulator
  const [intervalMin, setIntervalMin] = useState<5 | 15 | 30>(5)
  const [ringCount, setRingCount] = useState(2)
  const [outcome, setOutcome] = useState<SyncOutcome>({ kind: 'active' })

  useEffect(() => {
    if (outcome.kind !== 'active') return
    const timer = window.setInterval(() => {
      setRingCount(prev => (prev >= 5 ? 1 : prev + 1))
    }, 3400)
    return () => window.clearInterval(timer)
  }, [outcome.kind])

  const actFromDevice = (actor: string, action: 'done' | 'snooze' | 'ack') => {
    if (action === 'done') setOutcome({ kind: 'done', actor })
    else if (action === 'snooze') setOutcome({ kind: 'snoozed', actor, minutes: intervalMin })
    else setOutcome({ kind: 'acked', actor })
  }

  const resetSyncDemo = () => {
    setRingCount(1)
    setOutcome({ kind: 'active' })
  }

  const devices = [
    {
      id: 'desktop',
      name: '桌面端（Win / macOS）',
      channel: '系统托盘弹窗 + 徽标闪烁',
      icon: <DesktopIcon size={17} />,
      actionLabel: '在电脑上标记完成',
      action: 'done' as const
    },
    {
      id: 'mobile',
      name: '移动端（iOS / Android）',
      channel: '时效性推送，穿透专注模式',
      icon: <PhoneIcon size={17} />,
      actionLabel: `在手机上延后 ${intervalMin} 分钟`,
      action: 'snooze' as const
    },
    {
      id: 'web',
      name: 'Web 网页端',
      channel: '右侧持续提醒抽屉 + 轻提示音',
      icon: <GlobeIcon size={17} />,
      actionLabel: '在网页端点击「知道了」',
      action: 'ack' as const
    }
  ]

  return (
    <section id="playground" className="section-block">
      <div className="site-container">
        <div className="section-head">
          <div className="section-kicker">
            <span className="section-kicker-slash">//</span>
            <span>亲手试一试</span>
          </div>
          <h2 className="section-title">不用想象，直接在官网试玩两个杀手级体验</h2>
          <p className="section-desc">
            下方自然语言快记直接运行 ChopChop 真实本地解析引擎；你输入的每一句日常口语，都会毫秒级拆解成结构化任务与提醒。
          </p>
        </div>

        <div className="playground-stack">
          {/* Card 1: Real Natural Language Engine */}
          <div className="studio-card">
            <div className="studio-card-head">
              <div>
                <div className="studio-badge">
                  <SparkleIcon size={14} />
                  <span>实时运行 ChopChop 本地解析引擎</span>
                </div>
                <h3>一句话自然语言快记</h3>
                <p>
                  像发微信一样打字，自动提取时间、提前提醒、优先级、清单标签与复杂重复规则；离线本地毫秒解析，在线还可叠加 AI 增强。
                </p>
              </div>
              <a href={SITE_LINKS.app} className="btn btn-secondary btn-sm">
                <span>去网页版完整体验</span>
                <ArrowRightIcon size={14} />
              </a>
            </div>

            <div className="nlp-input-shell">
              <span className="nlp-input-prefix" aria-hidden="true">//</span>
              <input
                type="text"
                className="nlp-input"
                value={nlpText}
                onChange={e => setNlpText(e.target.value)}
                placeholder="输入任意待办，例如：下周三晚上8点交周报 高优 提前半小时提醒 #工作"
                aria-label="自然语言任务解析输入框"
              />
              {nlpText && (
                <button
                  type="button"
                  className="nlp-clear-btn"
                  onClick={() => setNlpText('')}
                  aria-label="清空输入"
                >
                  清空
                </button>
              )}
            </div>

            <div className="nlp-presets" role="group" aria-label="快捷示例短语">
              {NLP_PRESETS.map(preset => (
                <button
                  key={preset}
                  type="button"
                  className={`nlp-preset-chip${nlpText === preset ? ' is-active' : ''}`}
                  onClick={() => setNlpText(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="nlp-result-panel" aria-live="polite">
              <div className="nlp-result-header">
                <span className="nlp-result-label">实时解析结果</span>
                <span className="nlp-latency-pill">本地零延迟 · 断网可用</span>
              </div>

              {nlpText.trim() ? (
                <div className="nlp-parsed-grid">
                  <div className="nlp-parsed-title-box">
                    <span className="nlp-field-name">识别标题</span>
                    <strong className="nlp-parsed-title">{parsed.title}</strong>
                  </div>

                  <div className="nlp-tokens-row">
                    {parsed.dueAt != null && (
                      <div className="nlp-token nlp-token--due">
                        <ClockIcon size={13} />
                        <span>截止：{formatDateTime(parsed.dueAt)}</span>
                      </div>
                    )}
                    {parsed.reminderTimes?.length ? (
                      <div className="nlp-token nlp-token--reminder">
                        <BellIcon size={13} />
                        <span>提醒：{formatDateTime(parsed.reminderTimes[0])}</span>
                      </div>
                    ) : null}
                    {parsed.priority === 'high' && (
                      <div className="nlp-token nlp-token--high">高优先级</div>
                    )}
                    {parsed.priority === 'low' && (
                      <div className="nlp-token nlp-token--low">低优先级</div>
                    )}
                    {repeatLabel && (
                      <div className="nlp-token nlp-token--repeat">
                        <RepeatIcon size={13} />
                        <span>{repeatLabel}</span>
                      </div>
                    )}
                    {projectName && (
                      <div className="nlp-token nlp-token--project">#{projectName}</div>
                    )}
                    {parsed.dueAt == null && !parsed.priority && !repeatLabel && !projectName && (
                      <div className="nlp-token nlp-token--muted">
                        试着加上时间（如「明晚8点」）、优先级（「高优」）或重复（「每个工作日」）
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="nlp-empty">输入一句话，或点击上方任意示例标签查看即时拆解效果。</div>
              )}
            </div>
          </div>

          {/* Card 2: Multi-Device Persistent Reminder Simulator */}
          <div className="studio-card">
            <div className="studio-card-head">
              <div>
                <div className="studio-badge studio-badge--red">
                  <BellIcon size={14} />
                  <span>一端处理，全端秒级同步静默</span>
                </div>
                <h3>多端统一持续提醒</h3>
                <p>
                  普通待办只响一次，滑掉就彻底忘了。ChopChop 按你设定的间隔温和而坚定地持续提醒；无论你在电脑、手机还是网页点一下处理，其余设备立刻安静。
                </p>
              </div>
              <div className="sync-interval-picker" role="group" aria-label="提醒间隔选择">
                <span>提醒间隔：</span>
                {([5, 15, 30] as const).map(min => (
                  <button
                    key={min}
                    type="button"
                    className={intervalMin === min ? 'is-active' : ''}
                    onClick={() => setIntervalMin(min)}
                  >
                    {min} 分钟
                  </button>
                ))}
              </div>
            </div>

            <div className={`sync-status-bar${outcome.kind === 'active' ? ' is-ringing' : ' is-silent'}`}>
              {outcome.kind === 'active' ? (
                <>
                  <span className="app-pulse-dot" />
                  <span className="tabular">
                    「下午 2 点提交报销审批」正在持续提醒中 — 第 {ringCount} 次（每 {intervalMin} 分钟），点击下方任意一台设备处理它：
                  </span>
                </>
              ) : (
                <>
                  <CheckIcon size={15} />
                  <span>
                    已在<strong>{outcome.actor}</strong>
                    {outcome.kind === 'done'
                      ? '标记完成'
                      : outcome.kind === 'snoozed'
                      ? `延后 ${outcome.minutes} 分钟`
                      : '确认「知道了」'}
                    — 所有设备已通过 WebSocket 实时同步静默。
                  </span>
                  <button type="button" className="sync-replay-link" onClick={resetSyncDemo}>
                    重新触发提醒
                  </button>
                </>
              )}
            </div>

            <div className="sync-devices-grid">
              {devices.map(device => {
                const isRinging = outcome.kind === 'active'
                return (
                  <div key={device.id} className={`sync-device-card${isRinging ? ' is-ringing' : ' is-quiet'}`}>
                    <div className="sync-device-top">
                      <span className="sync-device-icon">{device.icon}</span>
                      <div>
                        <strong>{device.name}</strong>
                        <span>{device.channel}</span>
                      </div>
                    </div>

                    <div className="sync-device-screen">
                      {isRinging ? (
                        <div className="sync-notif-bubble">
                          <div className="sync-notif-head">
                            <span className="sync-notif-dot" />
                            <span>ChopChop 持续提醒</span>
                            <em className="tabular">第 {ringCount} 次</em>
                          </div>
                          <div className="sync-notif-title">下午 2 点提交报销审批</div>
                          <div className="sync-notif-sub tabular">每 {intervalMin} 分钟重复提醒直至处理</div>
                        </div>
                      ) : (
                        <div className="sync-quiet-state">
                          <CheckIcon size={16} />
                          <span>
                            {outcome.kind === 'snoozed'
                              ? `已静默 · ${outcome.minutes} 分钟后再响`
                              : '已同步静默 · 托盘徽标已清除'}
                          </span>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      className={`btn btn-sm ${isRinging ? 'btn-secondary' : 'btn-disabled'}`}
                      disabled={!isRinging}
                      onClick={() => actFromDevice(device.name, device.action)}
                    >
                      {isRinging ? device.actionLabel : '已同步静默'}
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
