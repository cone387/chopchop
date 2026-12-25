import { useMemo, useState } from 'react'
import {
  formatLunarDay,
  isLegalWorkday,
  lunarDateAt,
  nextTaskOccurrence,
  repeatDescription,
  type TaskRecurrence,
  type TaskRepeatRule
} from '@chopchop/shared'
import recurrencePanelImg from '../assets/screenshots/recurrence-panel.png'
import { RepeatIcon } from './Icons'

interface RecurrenceScenario {
  id: string
  label: string
  recurrence: TaskRecurrence
  rule: TaskRepeatRule | null
}

const SCENARIOS: RecurrenceScenario[] = [
  { id: 'legal-workdays', label: '法定工作日', recurrence: 'legalWorkdays', rule: null },
  {
    id: 'lunar',
    label: '农历初一十五',
    recurrence: 'custom',
    rule: { frequency: 'lunarMonthly', interval: 1, basis: 'scheduled', lunarDays: [1, 15] }
  },
  { id: 'ebbinghaus', label: '艾宾浩斯复习', recurrence: 'ebbinghaus', rule: null },
  {
    id: 'month-workday',
    label: '月末最后工作日',
    recurrence: 'custom',
    rule: { frequency: 'monthly', interval: 1, basis: 'scheduled', monthlyMode: 'workday', monthWorkday: 'last' }
  },
  {
    id: 'postpone-15',
    label: '遇节假日顺延',
    recurrence: 'custom',
    rule: {
      frequency: 'monthly',
      interval: 1,
      basis: 'scheduled',
      monthDays: [15],
      skipWeekends: true,
      skipHolidays: true,
      skipPolicy: 'postpone'
    }
  }
]

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function computeUpcomingDates(scenario: RecurrenceScenario, count = 4): number[] {
  const now = new Date()
  const anchor = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 0, 0, 0).getTime()
  const dates: number[] = []
  let cursor = anchor - 60_000

  for (let i = 1; i <= count; i++) {
    const next = nextTaskOccurrence(cursor, scenario.recurrence, scenario.rule, anchor, cursor, i)
    if (next == null) break
    dates.push(next)
    cursor = next
  }
  return dates
}

export default function RecurrenceShowcase() {
  const [activeId, setActiveId] = useState<string>(SCENARIOS[0].id)
  const scenario = SCENARIOS.find(s => s.id === activeId) ?? SCENARIOS[0]

  const upcoming = useMemo(() => computeUpcomingDates(scenario, 4), [scenario])
  const ruleText = useMemo(
    () => repeatDescription(scenario.recurrence, scenario.rule),
    [scenario]
  )

  return (
    <section id="recurrence" className="section-block">
      <div className="site-container">
        <div className="section-head section-head--center">
          <div className="section-kicker">
            <span className="section-kicker-slash">//</span>
            <span>中国日历重复引擎</span>
          </div>
          <h2 className="section-title">法定调休、农历、艾宾浩斯，原生内置</h2>
          <p className="section-desc">
            左侧是 ChopChop 真实「自定义重复」界面，右侧可切换规则实时查看未来触发日期。
          </p>
        </div>

        <div className="recurrence-visual-grid">
          {/* Left: Real Recurrence Panel Screenshot */}
          <figure className="recurrence-shot-card">
            <a
              href={recurrencePanelImg}
              target="_blank"
              rel="noopener noreferrer"
              className="recurrence-shot-link"
              aria-label="查看高清原图：ChopChop 自定义重复规则设置界面"
            >
              <img
                src={recurrencePanelImg}
                width={1920}
                height={1200}
                loading="lazy"
                alt="ChopChop 自定义重复规则面板真实界面截图（含法定工作日、农历、艾宾浩斯与习惯模式）"
                className="recurrence-shot-img"
              />
            </a>
            <figcaption className="recurrence-shot-caption">
              自定义重复设置面板 · 实际界面（示例内容）· 点击查看大图
            </figcaption>
          </figure>

          {/* Right: Compact Live Date Calculator */}
          <div className="recurrence-calc-card">
            <div className="recurrence-chip-row" role="tablist" aria-label="重复任务场景">
              {SCENARIOS.map(item => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={item.id === scenario.id}
                  className={`recurrence-chip${item.id === scenario.id ? ' is-active' : ''}`}
                  onClick={() => setActiveId(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="recurrence-rule-bar">
              <span className="recurrence-rule-pill">
                <RepeatIcon size={13} />
                <span>{ruleText}</span>
              </span>
              <span className="recurrence-live-tag">Engine Live</span>
            </div>

            <ol className="recurrence-date-list" role="tabpanel">
              {upcoming.map((ts, idx) => {
                const d = new Date(ts)
                const wd = d.getDay()
                const lunar = lunarDateAt(ts)
                const isWeekendMakeup = (wd === 0 || wd === 6) && isLegalWorkday(d)
                return (
                  <li key={ts} className="recurrence-date-item">
                    <span className="recurrence-step-index tabular">0{idx + 1}</span>
                    <div className="recurrence-date-main">
                      <strong className="tabular">
                        {d.getFullYear()} 年 {d.getMonth() + 1} 月 {d.getDate()} 日
                      </strong>
                      <span>
                        {WEEKDAYS[wd]} · 农历 {lunar.month < 0 ? '闰' : ''}
                        {Math.abs(lunar.month)} 月 {formatLunarDay(lunar.day)}
                      </span>
                    </div>
                    <span className={`recurrence-date-badge${isWeekendMakeup ? ' is-warn' : ''}`}>
                      {scenario.id === 'ebbinghaus'
                        ? `第 ${idx + 1} 轮复习`
                        : isWeekendMakeup
                        ? '调休工作日'
                        : '09:00 触发'}
                    </span>
                  </li>
                )
              })}
            </ol>
          </div>
        </div>
      </div>
    </section>
  )
}
