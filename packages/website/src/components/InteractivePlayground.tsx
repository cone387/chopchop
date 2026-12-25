import { useMemo, useState } from 'react'
import { parseTaskLocally, repeatDescription, type TaskParseProjectHint } from '@chopchop/shared'
import { SITE_LINKS } from '../config/releases'
import { ArrowRightIcon, BellIcon, ClockIcon, RepeatIcon, SparkleIcon } from './Icons'

const DEMO_PROJECTS: TaskParseProjectHint[] = [
  { id: 'work', name: '工作推进' },
  { id: 'life', name: '生活日常' },
  { id: 'study', name: '学习打卡' }
]

const NLP_PRESETS = [
  '明天下午3点开产品评审 高优 提前15分钟提醒 #工作推进',
  '每个法定工作日早上9点喝水 提醒我 #生活日常',
  '每月最后一天17点提交报销单 高优 #工作推进',
  '每年农历八月十五给家里寄月饼 #生活日常',
  '30分钟后关火 紧急 提醒我'
] as const

function formatDateTime(ts: number): string {
  const d = new Date(ts)
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return `${d.getMonth() + 1}月${d.getDate()}日 ${weekdays[d.getDay()]} ${hm}`
}

export default function InteractivePlayground() {
  const [nlpText, setNlpText] = useState<string>(NLP_PRESETS[0])
  const parsed = useMemo(
    () => parseTaskLocally({ text: nlpText, projects: DEMO_PROJECTS }),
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

  return (
    <section id="playground" className="section-block section-block--tinted">
      <div className="site-container">
        <div className="section-head section-head--center">
          <div className="section-kicker">
            <span className="section-kicker-slash">//</span>
            <span>在线试玩解析引擎</span>
          </div>
          <h2 className="section-title">随便输一句大白话，看看拆得有多准</h2>
          <p className="section-desc">
            直接运行 ChopChop 真实本地解析引擎，离线毫秒出结果。
          </p>
        </div>

        <div className="studio-card studio-card--compact">
          <div className="studio-card-head">
            <div className="studio-badge">
              <SparkleIcon size={14} />
              <span>实时运行 @chopchop/shared 解析引擎</span>
            </div>
            <a href={SITE_LINKS.app} className="btn btn-secondary btn-sm">
              <span>去网页版直接建任务</span>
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
              placeholder="例如：下周三晚上8点交周报 高优 提前半小时提醒 #工作推进"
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
            {nlpText.trim() ? (
              <div className="nlp-parsed-grid">
                <div className="nlp-parsed-title-box">
                  <span className="nlp-field-name">识别标题</span>
                  <strong className="nlp-parsed-title">{parsed.title}</strong>
                  <span className="nlp-latency-pill">本地零延迟 · 断网可用</span>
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
      </div>
    </section>
  )
}
