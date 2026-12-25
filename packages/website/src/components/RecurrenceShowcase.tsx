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
import { RepeatIcon } from './Icons'

interface RecurrenceScenario {
  id: string
  label: string
  tag: string
  title: string
  description: string
  recurrence: TaskRecurrence
  rule: TaskRepeatRule | null
  anchorMonthDay?: { month: number; day: number }
}

const SCENARIOS: RecurrenceScenario[] = [
  {
    id: 'legal-workdays',
    label: '法定工作日',
    tag: '含调休补班',
    title: '自动跟着国务院放假与调休安排走',
    description:
      '告别「国庆放假还在响」「周六调休补班却没提醒」的尴尬。内置中国法定节假日日历，工作打卡、晨会、每日站会全自动精准命中真实工作日。',
    recurrence: 'legalWorkdays',
    rule: null
  },
  {
    id: 'lunar',
    label: '农历循环',
    tag: '初一十五 / 生日',
    title: '支持农历每月与每年循环，自动适配闰月与大小月',
    description:
      '家里长辈的农历生日、传统节日、农历初一十五习惯都能原生设定，无需每年手动查万年历换算公历日期。',
    recurrence: 'custom',
    rule: { frequency: 'lunarMonthly', interval: 1, basis: 'scheduled', lunarDays: [1, 15] }
  },
  {
    id: 'ebbinghaus',
    label: '艾宾浩斯复习',
    tag: '1/2/4/7/15/30天',
    title: '内置科学记忆曲线，背词备考自动排期',
    description:
      '新建一条学习记录后，自动按第 1、2、4、7、15、30 天依次推进复习节点，省去自己翻日历算复习日的麻烦。',
    recurrence: 'ebbinghaus',
    rule: null
  },
  {
    id: 'month-workday',
    label: '月末最后工作日',
    tag: '报销 / 发薪 / 盘点',
    title: '遇周末与法定节假日自动避让或顺延',
    description:
      '适合月度报销、信用卡还款、水电抄表与房租结算——可指定「每月第一个/最后一个工作日」，或遇节假日自动顺延至下一个工作日。',
    recurrence: 'custom',
    rule: { frequency: 'monthly', interval: 1, basis: 'scheduled', monthlyMode: 'workday', monthWorkday: 'last' }
  },
  {
    id: 'postpone-15',
    label: '遇节假日顺延',
    tag: '账单与薪资日',
    title: '固定每月 15 日，撞上假期自动顺延不落空',
    description:
      '当固定日期恰好落在周末或法定节假日时，可自由选择「跳过本次」或「顺延到下一个工作日」，既不打扰休息日，也不会错过办理窗口。',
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
        <div className="section-head">
          <div className="section-kicker">
            <span className="section-kicker-slash">//</span>
            <span>硬核重复调度引擎</span>
          </div>
          <h2 className="section-title">真正懂中国日历与真实生活的重复任务</h2>
          <p className="section-desc">
            不只是简单的「每天 / 每周」。点击下方任意场景，实时查看 ChopChop 调度引擎基于今天自动推算出的未来日程。
          </p>
        </div>

        <div className="recurrence-shell">
          <div className="recurrence-tabs" role="tablist" aria-label="重复任务场景">
            {SCENARIOS.map(item => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={item.id === scenario.id}
                className={`recurrence-tab${item.id === scenario.id ? ' is-active' : ''}`}
                onClick={() => setActiveId(item.id)}
              >
                <strong>{item.label}</strong>
                <span>{item.tag}</span>
              </button>
            ))}
          </div>

          <div className="recurrence-stage" role="tabpanel">
            <div className="recurrence-explain">
              <div className="recurrence-rule-pill">
                <RepeatIcon size={13} />
                <span>规则：{ruleText}</span>
              </div>
              <h3>{scenario.title}</h3>
              <p>{scenario.description}</p>
              <div className="recurrence-extra-note">
                同时支持：按完成日顺推、习惯打卡过期自动归档（不堆积满屏红字逾期）、每 N 分钟/小时高频提醒、自选多日期循环。
              </div>
            </div>

            <div className="recurrence-preview-box">
              <div className="recurrence-preview-head">
                <span>实时推算 · 接下来 4 次触发日期</span>
                <span className="recurrence-live-tag">Engine Live</span>
              </div>
              <ol className="recurrence-date-list">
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
      </div>
    </section>
  )
}
