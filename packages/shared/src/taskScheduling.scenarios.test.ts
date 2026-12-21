/**
 * 重复规则场景矩阵（纯计算层）。
 *
 * 约定：
 * - 时区由根 vitest.config.mts 固定为 Asia/Shanghai；DST 场景在用例内临时切换时区。
 * - walk() 模拟服务端“按计划”序列：锚点固定为首期，completedAt = 当前期截止时间，occurrence = 当前期序号。
 * - `it.fails('[已知缺陷] …')` 记录尚未修复的问题：缺陷存在时用例为绿；修复后会变红，届时改成普通 it。
 */
import { describe, expect, it } from 'vitest'
import {
  EBBINGHAUS_OFFSETS,
  isLegalHoliday,
  isLegalWorkday,
  isStatutoryHoliday,
  lunarDateAt,
  nextTaskOccurrence,
  parseImportedRepeatRule,
  repeatDescription,
  repeatRuleFor,
  validateRepeatRule,
  type TaskRecurrence,
  type TaskRepeatRule
} from './taskScheduling'
import { nextRecurrenceDueAt } from './tasks'

const at = (y: number, m: number, d: number, h = 9, mi = 0) => new Date(y, m - 1, d, h, mi, 0, 0).getTime()
const fmt = (t: number | null) => {
  if (t == null) return 'END'
  const d = new Date(t)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
const day = (s: string) => s.slice(0, 10)
const rule = (r: Partial<TaskRepeatRule> & Pick<TaskRepeatRule, 'frequency'>): TaskRepeatRule => ({ interval: 1, basis: 'scheduled', ...r })

/** Server-style scheduled series: returns formatted dates, 'END' once the series stops. */
function walk(start: number, recurrence: TaskRecurrence, r: TaskRepeatRule | null, n: number): string[] {
  const out = [fmt(start)]
  let due = start
  for (let i = 1; i < n; i++) {
    const next = nextTaskOccurrence(due, recurrence, r, start, due, i)
    out.push(fmt(next))
    if (next == null) break
    due = next
  }
  return out
}
const days = (start: number, recurrence: TaskRecurrence, r: TaskRepeatRule | null, n: number) => walk(start, recurrence, r, n).map(s => (s === 'END' ? s : day(s)))

/** Next occurrence for a completion-based rule completed at `completedAt`. */
const afterCompletion = (due: number, r: TaskRepeatRule, completedAt: number, occurrence = 1) =>
  fmt(nextTaskOccurrence(due, 'custom', r, due, completedAt, occurrence))

function withTimeZone<T>(zone: string, fn: () => T): T {
  const previous = process.env.TZ
  process.env.TZ = zone
  try { return fn() } finally {
    if (previous === undefined) delete process.env.TZ
    else process.env.TZ = previous
  }
}

// ---------------------------------------------------------------------------------------------------------------
describe('预设重复（recurrence 预设值）', () => {
  it('不重复：返回 null，规则为 null', () => {
    expect(nextTaskOccurrence(at(2026, 12, 21), 'none')).toBeNull()
    expect(repeatRuleFor('none')).toBeNull()
  })
  it('每天', () => {
    expect(walk(at(2026, 12, 30, 18), 'daily', null, 4)).toEqual(['2026-12-30 18:00', '2026-12-31 18:00', '2027-01-01 18:00', '2027-01-02 18:00'])
  })
  it('每周：沿用首期的星期', () => {
    expect(days(at(2026, 12, 23), 'weekly', null, 3)).toEqual(['2026-12-23', '2026-12-30', '2027-01-06'])
  })
  it('每月：沿用首期的日期，短月取月末后回到原日期', () => {
    expect(days(at(2027, 1, 31), 'monthly', null, 5)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31'])
  })
  it('每年：2/29 在平年取 2/28，闰年回到 2/29', () => {
    expect(days(at(2028, 2, 29), 'yearly', null, 5)).toEqual(['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29'])
  })
  it('工作日（周一至周五）', () => {
    expect(days(at(2026, 12, 24), 'weekdays', null, 4)).toEqual(['2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29'])
  })
  it('周末', () => {
    expect(days(at(2026, 12, 26), 'weekends', null, 4)).toEqual(['2026-12-26', '2026-12-27', '2027-01-02', '2027-01-03'])
  })
  it('法定工作日：跳过元旦、春节、国庆假期，包含调休上班日', () => {
    expect(days(at(2026, 12, 31), 'legalWorkdays', null, 2)).toEqual(['2026-12-31', '2027-01-04'])
    expect(days(at(2026, 9, 30), 'legalWorkdays', null, 2)).toEqual(['2026-09-30', '2026-10-08'])
    // 2027-02-14 是周日调休上班
    expect(days(at(2027, 2, 4), 'legalWorkdays', null, 2)).toEqual(['2027-02-04', '2027-02-14'])
  })
  it('法定节假日：只落在休息日', () => {
    const seq = walk(at(2027, 2, 5), 'legalHolidays', null, 12).map(s => new Date(s.replace(' ', 'T')))
    for (const d of seq) expect(isLegalHoliday(d)).toBe(true)
  })
  it('农历每月：沿用首期的农历日', () => {
    const seq = walk(at(2026, 12, 9), 'lunarMonthly', null, 6)
    expect(seq).not.toContain('END')
    const lunarDays = seq.map(s => lunarDateAt(new Date(s.replace(' ', 'T')).getTime()).day)
    expect(new Set(lunarDays)).toEqual(new Set([lunarDateAt(at(2026, 12, 9)).day]))
  })
  it('农历每年：春节', () => {
    expect(days(at(2026, 2, 17), 'lunarYearly', null, 3)).toEqual(['2026-02-17', '2027-02-06', '2028-01-26'])
  })
  it('艾宾浩斯：首期 + 1/2/4/7/15/30 天，共 7 期', () => {
    expect(EBBINGHAUS_OFFSETS).toEqual([1, 2, 4, 7, 15, 30])
    expect(walk(at(2027, 1, 1, 20, 30), 'ebbinghaus', null, 9)).toEqual([
      '2027-01-01 20:30', '2027-01-02 20:30', '2027-01-03 20:30', '2027-01-05 20:30',
      '2027-01-08 20:30', '2027-01-16 20:30', '2027-01-31 20:30', 'END'
    ])
  })
  it('预设会忽略传入的自定义规则（结束条件、间隔只对 custom 生效）', () => {
    const ignored = rule({ frequency: 'daily', interval: 5, count: 1 })
    expect(repeatRuleFor('daily', ignored)).toEqual({ frequency: 'daily', interval: 1, basis: 'scheduled' })
    expect(days(at(2027, 1, 1), 'daily', ignored, 3)).toEqual(['2027-01-01', '2027-01-02', '2027-01-03'])
  })
})

// ---------------------------------------------------------------------------------------------------------------
describe('自定义 · 按分钟 / 按小时', () => {
  it('每 30 分钟（按计划严格模式）', () => {
    expect(walk(at(2026, 12, 21, 9, 0), 'custom', rule({ frequency: 'minutely', interval: 30 }), 4)).toEqual([
      '2026-12-21 09:00', '2026-12-21 09:30', '2026-12-21 10:00', '2026-12-21 10:30'
    ])
  })
  it('每小时（跨天）', () => {
    expect(walk(at(2026, 12, 21, 22, 30), 'custom', rule({ frequency: 'hourly', interval: 1 }), 4)).toEqual([
      '2026-12-21 22:30', '2026-12-21 23:30', '2026-12-22 00:30', '2026-12-22 01:30'
    ])
  })
  it('每 2 小时 + 跳过双休日：周五晚跳到周一凌晨', () => {
    const next = nextTaskOccurrence(at(2026, 12, 25, 23, 0), 'custom', rule({ frequency: 'hourly', interval: 2, skipWeekends: true }))
    expect(fmt(next)).toBe('2026-12-28 01:00')
  })
  it('完成后 30 分钟 / 完成后 2 小时：从实际完成时刻起算', () => {
    expect(afterCompletion(at(2026, 12, 21, 9, 0), rule({ frequency: 'minutely', interval: 30, basis: 'completed' }), at(2026, 12, 21, 10, 20))).toBe('2026-12-21 10:50')
    expect(afterCompletion(at(2026, 12, 21, 9, 0), rule({ frequency: 'hourly', interval: 2, basis: 'completed' }), at(2026, 12, 21, 10, 15))).toBe('2026-12-21 12:15')
  })
})

describe('自定义 · 按天', () => {
  it('每 N 天，跨月跨年', () => {
    expect(days(at(2026, 12, 28), 'custom', rule({ frequency: 'daily', interval: 3 }), 4)).toEqual(['2026-12-28', '2026-12-31', '2027-01-03', '2027-01-06'])
  })
  it('每 2 天 + 跳过双休日：落在周末的那期直接跳过（不顺延）', () => {
    expect(days(at(2026, 12, 25), 'custom', rule({ frequency: 'daily', interval: 2, skipWeekends: true }), 4)).toEqual(['2026-12-25', '2026-12-29', '2026-12-31', '2027-01-04'])
  })
  it('每天 + 跳过双休日', () => {
    expect(days(at(2026, 12, 25), 'custom', rule({ frequency: 'daily', skipWeekends: true }), 3)).toEqual(['2026-12-25', '2026-12-28', '2026-12-29'])
  })
  it('每天 + 仅跳过法定节假日（周末照常）', () => {
    expect(days(at(2026, 9, 30), 'custom', rule({ frequency: 'daily', skipHolidays: true }), 2)).toEqual(['2026-09-30', '2026-10-08'])
    expect(days(at(2026, 12, 25), 'custom', rule({ frequency: 'daily', skipHolidays: true }), 2)).toEqual(['2026-12-25', '2026-12-26'])
  })
  it('每天 + 跳过双休日和节假日 = 法定工作日', () => {
    const custom = rule({ frequency: 'daily', skipWeekends: true, skipHolidays: true })
    expect(days(at(2027, 2, 4), 'custom', custom, 6)).toEqual(days(at(2027, 2, 4), 'legalWorkdays', null, 6))
  })
})

describe('自定义 · 按周', () => {
  it('每周一三五', () => {
    expect(days(at(2026, 12, 21), 'custom', rule({ frequency: 'weekly', weekdays: [1, 3, 5] }), 5)).toEqual(['2026-12-21', '2026-12-23', '2026-12-25', '2026-12-28', '2026-12-30'])
  })
  it('首期不在所选星期内（周二创建，选周一、周五）', () => {
    expect(days(at(2026, 12, 22), 'custom', rule({ frequency: 'weekly', weekdays: [1, 5] }), 4)).toEqual(['2026-12-22', '2026-12-25', '2026-12-28', '2027-01-01'])
  })
  it('每两周周一，跨年保持间隔对齐', () => {
    expect(days(at(2026, 12, 21), 'custom', rule({ frequency: 'weekly', interval: 2, weekdays: [1] }), 4)).toEqual(['2026-12-21', '2027-01-04', '2027-01-18', '2027-02-01'])
  })
  it('每两周周日：周日属于以周一开始的那一周', () => {
    expect(days(at(2026, 12, 27), 'custom', rule({ frequency: 'weekly', interval: 2, weekdays: [0] }), 3)).toEqual(['2026-12-27', '2027-01-10', '2027-01-24'])
  })
  it('每三周周三', () => {
    expect(days(at(2026, 12, 23), 'custom', rule({ frequency: 'weekly', interval: 3, weekdays: [3] }), 3)).toEqual(['2026-12-23', '2027-01-13', '2027-02-03'])
  })
  it('每周一 + 跳过节假日：国庆期间的周一被跳过', () => {
    expect(isStatutoryHoliday(new Date(2026, 9, 5))).toBe(true)
    expect(days(at(2026, 9, 28), 'custom', rule({ frequency: 'weekly', weekdays: [1], skipHolidays: true }), 2)).toEqual(['2026-09-28', '2026-10-12'])
  })
})

describe('自定义 · 按月', () => {
  it('每 2 个月 15 号', () => {
    expect(days(at(2027, 1, 15), 'custom', rule({ frequency: 'monthly', interval: 2 }), 3)).toEqual(['2027-01-15', '2027-03-15', '2027-05-15'])
  })
  it('每 3 个月 31 号（季度末附近）', () => {
    expect(days(at(2027, 1, 31), 'custom', rule({ frequency: 'monthly', interval: 3 }), 4)).toEqual(['2027-01-31', '2027-04-30', '2027-07-31', '2027-10-31'])
  })
  it('每月 1、15 号', () => {
    expect(days(at(2027, 1, 1), 'custom', rule({ frequency: 'monthly', monthDays: [1, 15] }), 4)).toEqual(['2027-01-01', '2027-01-15', '2027-02-01', '2027-02-15'])
  })
  it('每月 30 号 + 月末：2 月两者重合只出一期', () => {
    expect(days(at(2027, 1, 30), 'custom', rule({ frequency: 'monthly', monthDays: [30, -1] }), 5)).toEqual(['2027-01-30', '2027-01-31', '2027-02-28', '2027-03-30', '2027-03-31'])
  })
  it('每月最后一天', () => {
    expect(days(at(2028, 1, 31), 'custom', rule({ frequency: 'monthly', monthDays: [-1] }), 3)).toEqual(['2028-01-31', '2028-02-29', '2028-03-31'])
  })
  it('每月第一个周一 / 第二个周二 / 最后一个周五', () => {
    expect(days(at(2027, 1, 4), 'custom', rule({ frequency: 'monthly', monthlyMode: 'weekday', nthWeekday: { ordinal: 1, weekday: 1 } }), 3)).toEqual(['2027-01-04', '2027-02-01', '2027-03-01'])
    expect(days(at(2027, 1, 12), 'custom', rule({ frequency: 'monthly', monthlyMode: 'weekday', nthWeekday: { ordinal: 2, weekday: 2 } }), 3)).toEqual(['2027-01-12', '2027-02-09', '2027-03-09'])
    expect(days(at(2027, 1, 29), 'custom', rule({ frequency: 'monthly', monthlyMode: 'weekday', nthWeekday: { ordinal: -1, weekday: 5 } }), 3)).toEqual(['2027-01-29', '2027-02-26', '2027-03-26'])
  })
  it('每月第 5 个周五：没有第 5 个周五的月份跳过', () => {
    expect(days(at(2027, 1, 29), 'custom', rule({ frequency: 'monthly', monthlyMode: 'weekday', nthWeekday: { ordinal: 5, weekday: 5 } }), 3)).toEqual(['2027-01-29', '2027-04-30', '2027-07-30'])
  })
  it('每月第一个 / 最后一个法定工作日', () => {
    const first = walk(at(2027, 1, 4), 'custom', rule({ frequency: 'monthly', monthlyMode: 'workday', monthWorkday: 'first' }), 12)
    const last = walk(at(2027, 1, 31), 'custom', rule({ frequency: 'monthly', monthlyMode: 'workday', monthWorkday: 'last' }), 12)
    for (const [seq, which] of [[first, 'first'], [last, 'last']] as const) {
      for (const s of seq) {
        const d = new Date(s.replace(' ', 'T'))
        expect(isLegalWorkday(d)).toBe(true)
        // 同月内在它之前（first）/之后（last）不应再有法定工作日
        const probe = new Date(d)
        for (;;) {
          probe.setDate(probe.getDate() + (which === 'first' ? -1 : 1))
          if (probe.getMonth() !== d.getMonth()) break
          expect(isLegalWorkday(probe)).toBe(false)
        }
      }
    }
  })
  it('每月 15 号 + 跳过双休日：默认跳过整期', () => {
    expect(days(at(2027, 4, 15), 'custom', rule({ frequency: 'monthly', skipWeekends: true }), 2)).toEqual(['2027-04-15', '2027-06-15'])
  })
  it('每月 15 号 + 遇双休日顺延（skipPolicy=postpone）：周六顺延到周一，下月回到 15 号', () => {
    // 2027-05-15 是周六 → 顺延到 2027-05-17（周一），6 月回到 15 号
    expect(days(at(2027, 4, 15), 'custom', rule({ frequency: 'monthly', skipWeekends: true, skipPolicy: 'postpone' }), 3)).toEqual(['2027-04-15', '2027-05-17', '2027-06-15'])
  })
  it('每月 1 号 + 遇法定节假日与双休日顺延：国庆顺延到节后首个工作日', () => {
    expect(days(at(2026, 9, 1), 'custom', rule({ frequency: 'monthly', skipWeekends: true, skipHolidays: true, skipPolicy: 'postpone' }), 3)).toEqual(['2026-09-01', '2026-10-08', '2026-11-02'])
  })
})

describe('自定义 · 按年', () => {
  it('每 2 年', () => {
    expect(days(at(2026, 3, 12), 'custom', rule({ frequency: 'yearly', interval: 2 }), 3)).toEqual(['2026-03-12', '2028-03-12', '2030-03-12'])
  })
  it('每年 6 月最后一天', () => {
    expect(days(at(2027, 6, 30), 'custom', rule({ frequency: 'yearly', yearlyMonth: 6, monthDays: [-1] }), 3)).toEqual(['2027-06-30', '2028-06-30', '2029-06-30'])
  })
  it('每年 11 月第 4 个周四', () => {
    expect(days(at(2026, 11, 26), 'custom', rule({ frequency: 'yearly', yearlyMode: 'weekday', yearlyMonth: 11, nthWeekday: { ordinal: 4, weekday: 4 } }), 3)).toEqual(['2026-11-26', '2027-11-25', '2028-11-23'])
  })
  it('每年 5 月最后一个周一', () => {
    expect(days(at(2027, 5, 31), 'custom', rule({ frequency: 'yearly', yearlyMode: 'weekday', yearlyMonth: 5, nthWeekday: { ordinal: -1, weekday: 1 } }), 3)).toEqual(['2027-05-31', '2028-05-29', '2029-05-28'])
  })
})

describe('自定义 · 农历', () => {
  it('农历每年八月十五（中秋）', () => {
    expect(days(at(2026, 9, 25), 'custom', rule({ frequency: 'lunarYearly', lunarMonth: 8, lunarDay: 15 }), 3)).toEqual(['2026-09-25', '2027-09-15', '2028-10-03'])
  })
  it('农历每年腊月三十：小月回落到当月最后一天（除夕）', () => {
    expect(days(at(2026, 2, 16), 'custom', rule({ frequency: 'lunarYearly', lunarMonth: 12, lunarDay: 30 }), 2)).toEqual(['2026-02-16', '2027-02-05'])
  })
  it('农历闰月生日：无闰月的年份落在正月份', () => {
    expect(days(at(2025, 8, 3), 'custom', rule({ frequency: 'lunarYearly', lunarMonth: -6, lunarDay: 10 }), 3)).toEqual(['2025-08-03', '2026-07-23', '2027-07-13'])
  })
  it('农历每月三十：29 天的月份取最后一天', () => {
    const seq = walk(at(2027, 1, 7), 'custom', rule({ frequency: 'lunarMonthly', lunarDay: 30 }), 13)
    expect(seq).not.toContain('END')
    for (const s of seq.slice(1)) expect([29, 30]).toContain(lunarDateAt(new Date(s.replace(' ', 'T')).getTime()).day)
  })
  it('农历每 2 个月初一', () => {
    const seq = walk(at(2026, 12, 9), 'custom', rule({ frequency: 'lunarMonthly', interval: 2, lunarDay: 1 }), 4)
    const months = seq.map(s => lunarDateAt(new Date(s.replace(' ', 'T')).getTime()))
    for (const m of months) expect(m.day).toBe(1)
    expect(new Date(seq[2].replace(' ', 'T')).getTime() - new Date(seq[1].replace(' ', 'T')).getTime()).toBeGreaterThan(55 * 86400_000)
  })
  it('农历每月：长期运行（锚点 5 年前）仍能正常计算下一次', () => {
    const anchor = at(2021, 12, 4) // 农历十一月初一
    const due = at(2026, 12, 9) // 五年后的初一
    const next = nextTaskOccurrence(due, 'lunarMonthly', null, anchor, due, 61)
    expect(next).not.toBeNull()
    expect(lunarDateAt(next!).day).toBe(1)
  })
  it('农历每月多选日期（初一和十五）', () => {
    const seq = walk(at(2026, 12, 9), 'custom', rule({ frequency: 'lunarMonthly', lunarDays: [1, 15] }), 5)
    expect(seq).not.toContain('END')
    const ldays = seq.map(s => lunarDateAt(new Date(s.replace(' ', 'T')).getTime()).day)
    expect(ldays).toEqual([1, 15, 1, 15, 1])
  })
})

describe('自定义 · 自选日期', () => {
  it('按日期排序去重，过去的日期跳过，用完即结束', () => {
    const r = validateRepeatRule({ frequency: 'dates', interval: 1, basis: 'scheduled', selectedDates: ['2027-03-01', '2026-12-01', '2027-01-05', '2027-01-05'] })!
    expect(r.selectedDates).toEqual(['2026-12-01', '2027-01-05', '2027-03-01'])
    expect(walk(at(2026, 12, 21, 7, 30), 'custom', r, 5)).toEqual(['2026-12-21 07:30', '2027-01-05 07:30', '2027-03-01 07:30', 'END'])
  })
})

// ---------------------------------------------------------------------------------------------------------------
describe('结束条件', () => {
  it('共 N 次：包含首期', () => {
    expect(days(at(2027, 1, 1), 'custom', rule({ frequency: 'daily', count: 3 }), 6)).toEqual(['2027-01-01', '2027-01-02', '2027-01-03', 'END'])
    expect(days(at(2027, 1, 1), 'custom', rule({ frequency: 'weekly', count: 1 }), 3)).toEqual(['2027-01-01', 'END'])
  })
  it('截止日期：恰好等于某期时包含该期', () => {
    expect(days(at(2027, 1, 1), 'custom', rule({ frequency: 'daily', until: at(2027, 1, 3) }), 6)).toEqual(['2027-01-01', '2027-01-02', '2027-01-03', 'END'])
  })
  it('截止日期早于下一期：立即结束', () => {
    expect(days(at(2027, 1, 1), 'custom', rule({ frequency: 'monthly', until: at(2027, 1, 20) }), 3)).toEqual(['2027-01-01', 'END'])
  })
  it('完成后重复也遵守次数', () => {
    const r = rule({ frequency: 'daily', basis: 'completed', count: 2 })
    expect(afterCompletion(at(2027, 1, 1), r, at(2027, 1, 1, 10), 1)).toBe('2027-01-02 09:00')
    expect(afterCompletion(at(2027, 1, 2), r, at(2027, 1, 2, 10), 2)).toBe('END')
  })
})

// ---------------------------------------------------------------------------------------------------------------
describe('按计划（严格模式）', () => {
  it('下一期与完成时间无关：完成得晚只影响“不早于”，不改变日程', () => {
    // nextRecurrenceDueAt 的 notBefore 用于“跳到某时间点之后的第一期”
    expect(fmt(nextRecurrenceDueAt(at(2026, 12, 21, 9), 'daily', at(2026, 12, 21, 9), at(2026, 12, 25, 10)))).toBe('2026-12-26 09:00')
    expect(fmt(nextRecurrenceDueAt(at(2026, 12, 21, 9), 'weekly', at(2026, 12, 21, 9), at(2027, 1, 6, 10)))).toBe('2027-01-11 09:00')
  })
  it('锚点保留原日期：从 2 月的 28 号继续仍回到 31 号', () => {
    expect(fmt(nextTaskOccurrence(at(2027, 2, 28), 'monthly', null, at(2027, 1, 31)))).toBe('2027-03-31 09:00')
  })
})

describe('完成后（相对模式）：日期从完成当天起算，保留原时刻', () => {
  const due = at(2026, 12, 21, 18)
  it('按天 / 周 / 月 / 年', () => {
    expect(afterCompletion(due, rule({ frequency: 'daily', interval: 2, basis: 'completed' }), at(2026, 12, 23, 21, 37))).toBe('2026-12-25 18:00')
    expect(afterCompletion(due, rule({ frequency: 'weekly', basis: 'completed' }), at(2026, 12, 23, 8))).toBe('2026-12-30 18:00')
    expect(afterCompletion(due, rule({ frequency: 'monthly', basis: 'completed' }), at(2026, 12, 23, 8))).toBe('2027-01-23 18:00')
    expect(afterCompletion(due, rule({ frequency: 'yearly', basis: 'completed' }), at(2026, 12, 23, 8))).toBe('2027-12-23 18:00')
  })
  it('提前完成：从完成当天起算，可以早于原定下一期', () => {
    expect(afterCompletion(at(2026, 12, 25, 18), rule({ frequency: 'daily', basis: 'completed' }), at(2026, 12, 21, 15))).toBe('2026-12-22 18:00')
  })
  it('跨过午夜才完成：从完成当天起算', () => {
    expect(afterCompletion(due, rule({ frequency: 'daily', basis: 'completed' }), at(2026, 12, 22, 1))).toBe('2026-12-23 18:00')
  })
  it('月末完成：下个月没有该日期则取月末', () => {
    expect(afterCompletion(due, rule({ frequency: 'monthly', basis: 'completed' }), at(2027, 1, 31, 8))).toBe('2027-02-28 18:00')
    expect(afterCompletion(due, rule({ frequency: 'yearly', basis: 'completed' }), at(2028, 2, 29, 8))).toBe('2029-02-28 18:00')
  })
  it('跳过双休日：落在周末时顺延到下一个工作日', () => {
    expect(afterCompletion(due, rule({ frequency: 'daily', basis: 'completed', skipWeekends: true }), at(2026, 12, 25, 19))).toBe('2026-12-28 18:00')
  })
  it('每 2 周', () => {
    expect(afterCompletion(due, rule({ frequency: 'weekly', interval: 2, basis: 'completed' }), at(2026, 12, 22, 9))).toBe('2027-01-05 18:00')
  })
})

describe('夏令时（America/New_York）：保持墙上时间', () => {
  it('每天 09:00 跨越 3 月夏令时开始与 11 月结束', () => {
    withTimeZone('America/New_York', () => {
      expect(days(at(2027, 3, 13), 'daily', null, 3)).toEqual(['2027-03-13', '2027-03-14', '2027-03-15'])
      expect(walk(at(2027, 3, 13), 'daily', null, 3).every(s => s.endsWith('09:00'))).toBe(true)
      expect(walk(at(2027, 11, 6), 'weekly', null, 2)).toEqual(['2027-11-06 09:00', '2027-11-13 09:00'])
    })
  })
})

// ---------------------------------------------------------------------------------------------------------------
describe('不变量（对规则目录逐条走长序列）', () => {
  const catalog: [string, TaskRecurrence, TaskRepeatRule | null, number][] = [
    ['每天', 'daily', null, at(2026, 12, 21, 18)],
    ['每周', 'weekly', null, at(2026, 12, 21, 18)],
    ['每月31号', 'monthly', null, at(2027, 1, 31, 18)],
    ['每年2/29', 'yearly', null, at(2028, 2, 29, 18)],
    ['工作日', 'weekdays', null, at(2026, 12, 21, 8, 30)],
    ['周末', 'weekends', null, at(2026, 12, 26, 10)],
    ['法定工作日', 'legalWorkdays', null, at(2026, 12, 21, 9)],
    ['法定节假日', 'legalHolidays', null, at(2026, 12, 26, 9)],
    ['农历每年', 'lunarYearly', null, at(2026, 2, 17, 9)],
    ['每3天', 'custom', rule({ frequency: 'daily', interval: 3 }), at(2026, 12, 21, 7)],
    ['每天跳过周末+节假日', 'custom', rule({ frequency: 'daily', skipWeekends: true, skipHolidays: true }), at(2026, 12, 21, 9)],
    ['每两周一三', 'custom', rule({ frequency: 'weekly', interval: 2, weekdays: [1, 3] }), at(2026, 12, 21, 9)],
    ['每周日', 'custom', rule({ frequency: 'weekly', weekdays: [0] }), at(2026, 12, 27, 21)],
    ['每月1/15/月末', 'custom', rule({ frequency: 'monthly', monthDays: [1, 15, -1] }), at(2027, 1, 1, 9)],
    ['每月最后周五', 'custom', rule({ frequency: 'monthly', monthlyMode: 'weekday', nthWeekday: { ordinal: -1, weekday: 5 } }), at(2027, 1, 29, 16)],
    ['每月第5个周六', 'custom', rule({ frequency: 'monthly', monthlyMode: 'weekday', nthWeekday: { ordinal: 5, weekday: 6 } }), at(2027, 1, 30, 9)],
    ['每月首个工作日', 'custom', rule({ frequency: 'monthly', monthlyMode: 'workday', monthWorkday: 'first' }), at(2027, 1, 4, 9)],
    ['每月末个工作日', 'custom', rule({ frequency: 'monthly', monthlyMode: 'workday', monthWorkday: 'last' }), at(2027, 1, 31, 9)],
    ['每2月15号跳过周末', 'custom', rule({ frequency: 'monthly', interval: 2, skipWeekends: true }), at(2027, 1, 15, 9)],
    ['每年11月第4个周四', 'custom', rule({ frequency: 'yearly', yearlyMode: 'weekday', yearlyMonth: 11, nthWeekday: { ordinal: 4, weekday: 4 } }), at(2026, 11, 26, 9)],
    ['农历每年腊月三十', 'custom', rule({ frequency: 'lunarYearly', lunarMonth: 12, lunarDay: 30 }), at(2026, 2, 16, 20)],
    ['农历每月十五', 'custom', rule({ frequency: 'lunarMonthly', lunarDay: 15 }), at(2027, 1, 22, 19)]
  ]
  it.each(catalog)('%s：严格递增、时刻不变、不提前结束', (name, recurrence, r, start) => {
    const steps = name.includes('每年') || name.includes('农历每年') ? 15 : 60
    const clock = new Date(start).toTimeString().slice(0, 5)
    let due = start
    for (let i = 1; i < steps; i++) {
      const next = nextTaskOccurrence(due, recurrence, r, start, due, i)
      expect(next, `${name} 第 ${i + 1} 期提前结束`).not.toBeNull()
      expect(next!).toBeGreaterThan(due)
      expect(new Date(next!).toTimeString().slice(0, 5)).toBe(clock)
      due = next!
    }
  })
  it('“共 N 次”与“截止日期”在所有频率上都生效', () => {
    const frequencies: TaskRepeatRule['frequency'][] = ['daily', 'weekly', 'monthly', 'yearly', 'lunarMonthly', 'lunarYearly']
    for (const frequency of frequencies) {
      const counted = walk(at(2027, 1, 10), 'custom', rule({ frequency, count: 4 }), 10)
      expect(counted.length, frequency).toBe(5)
      expect(counted.at(-1)).toBe('END')
      const until = at(2030, 1, 1)
      for (const s of walk(at(2027, 1, 10), 'custom', rule({ frequency, until }), 40).filter(s => s !== 'END')) {
        expect(new Date(s.replace(' ', 'T')).getTime()).toBeLessThanOrEqual(until)
      }
    }
  })
})

// ---------------------------------------------------------------------------------------------------------------
describe('规则校验', () => {
  const invalid: [string, unknown][] = [
    ['未知频率', { frequency: 'decade', interval: 1, basis: 'scheduled' }],
    ['间隔为 0', { frequency: 'daily', interval: 0, basis: 'scheduled' }],
    ['间隔超过 365', { frequency: 'daily', interval: 366, basis: 'scheduled' }],
    ['间隔非整数', { frequency: 'daily', interval: 1.5, basis: 'scheduled' }],
    ['未知基准', { frequency: 'daily', interval: 1, basis: 'whenever' }],
    ['同时设置次数和截止日期', { frequency: 'daily', interval: 1, basis: 'scheduled', count: 2, until: at(2027, 1, 1) }],
    ['次数为 0', { frequency: 'daily', interval: 1, basis: 'scheduled', count: 0 }],
    ['截止日期非法', { frequency: 'daily', interval: 1, basis: 'scheduled', until: Number.NaN }],
    ['星期用于按月', { frequency: 'monthly', interval: 1, basis: 'scheduled', weekdays: [1] }],
    ['星期为空', { frequency: 'weekly', interval: 1, basis: 'scheduled', weekdays: [] }],
    ['星期越界', { frequency: 'weekly', interval: 1, basis: 'scheduled', weekdays: [7] }],
    ['完成后 + 指定星期', { frequency: 'weekly', interval: 1, basis: 'completed', weekdays: [1] }],
    ['日期越界', { frequency: 'monthly', interval: 1, basis: 'scheduled', monthDays: [32] }],
    ['日期用于按周', { frequency: 'weekly', interval: 1, basis: 'scheduled', monthDays: [1] }],
    ['第 6 个周几', { frequency: 'monthly', interval: 1, basis: 'scheduled', monthlyMode: 'weekday', nthWeekday: { ordinal: 6, weekday: 1 } }],
    ['每年月份越界', { frequency: 'yearly', interval: 1, basis: 'scheduled', yearlyMonth: 13 }],
    ['工作日模式用于按年', { frequency: 'yearly', interval: 1, basis: 'scheduled', monthWorkday: 'first' }],
    ['农历 + 完成后', { frequency: 'lunarYearly', interval: 1, basis: 'completed' }],
    ['农历月份为 0', { frequency: 'lunarYearly', interval: 1, basis: 'scheduled', lunarMonth: 0, lunarDay: 1 }],
    ['农历日 31', { frequency: 'lunarMonthly', interval: 1, basis: 'scheduled', lunarDay: 31 }],
    ['农历日期用于公历', { frequency: 'monthly', interval: 1, basis: 'scheduled', lunarDay: 1 }],
    ['自选日期为空', { frequency: 'dates', interval: 1, basis: 'scheduled', selectedDates: [] }],
    ['自选日期格式错误', { frequency: 'dates', interval: 1, basis: 'scheduled', selectedDates: ['2027/01/01'] }],
    ['自选日期 + 完成后', { frequency: 'dates', interval: 1, basis: 'completed', selectedDates: ['2027-01-01'] }]
  ]
  it.each(invalid)('拒绝：%s', (_name, input) => {
    expect(() => validateRepeatRule(input)).toThrow()
  })
  it('自定义重复必须带规则', () => {
    expect(() => repeatRuleFor('custom', null)).toThrow('自定义')
    expect(() => repeatRuleFor('fortnightly' as TaskRecurrence)).toThrow()
  })
  it('规范化：星期/日期去重排序，丢弃无关字段', () => {
    expect(validateRepeatRule({ frequency: 'weekly', interval: 1, basis: 'scheduled', weekdays: [5, 1, 5, 3], junk: 1 })).toEqual({ frequency: 'weekly', interval: 1, basis: 'scheduled', weekdays: [1, 3, 5] })
    expect(validateRepeatRule({ frequency: 'monthly', interval: 1, basis: 'scheduled', monthDays: [15, -1, 1, 15] })!.monthDays).toEqual([-1, 1, 15])
    expect(validateRepeatRule({ frequency: 'daily', interval: 1, basis: 'scheduled', skipWeekends: false })).toEqual({ frequency: 'daily', interval: 1, basis: 'scheduled' })
    expect(validateRepeatRule(null)).toBeNull()
  })
})

describe('规则描述文案', () => {
  const cases: [TaskRecurrence, TaskRepeatRule | null, string][] = [
    ['none', null, '不重复'],
    ['daily', null, '每天'],
    ['weekly', null, '每周'],
    ['legalWorkdays', null, '法定工作日'],
    ['legalHolidays', null, '法定节假日'],
    ['weekends', null, '每周末'],
    ['ebbinghaus', null, '艾宾浩斯记忆法（1/2/4/7/15/30天）'],
    ['custom', rule({ frequency: 'daily', interval: 3 }), '每3天'],
    ['custom', rule({ frequency: 'weekly', interval: 2, weekdays: [1, 3] }), '每2周（周一、三）'],
    ['custom', rule({ frequency: 'monthly', monthDays: [1, -1] }), '每月（1日、月末）'],
    ['custom', rule({ frequency: 'monthly', monthlyMode: 'weekday', nthWeekday: { ordinal: -1, weekday: 5 } }), '每月（最后一个周五）'],
    ['custom', rule({ frequency: 'monthly', monthlyMode: 'workday', monthWorkday: 'last' }), '每月（最后一个工作日）'],
    ['custom', rule({ frequency: 'yearly', yearlyMode: 'weekday', yearlyMonth: 11, nthWeekday: { ordinal: 4, weekday: 4 } }), '每年（11月第4个周四）'],
    ['custom', rule({ frequency: 'lunarYearly', lunarMonth: 8, lunarDay: 15 }), '每农历年（8月15日）'],
    ['custom', rule({ frequency: 'lunarYearly', lunarMonth: -6, lunarDay: 10 }), '每农历年（闰6月10日）'],
    ['custom', rule({ frequency: 'daily', interval: 2, basis: 'completed' }), '完成后2天'],
    ['custom', rule({ frequency: 'daily', skipWeekends: true, skipHolidays: true }), '每天 · 跳过法定节假日、跳过双休日'],
    ['custom', rule({ frequency: 'daily', count: 5 }), '每天 · 共 5 次'],
    ['custom', rule({ frequency: 'minutely', interval: 30 }), '每30分钟'],
    ['custom', rule({ frequency: 'hourly', interval: 1 }), '每小时'],
    ['custom', rule({ frequency: 'minutely', interval: 30, basis: 'completed' }), '完成后30分钟'],
    ['custom', rule({ frequency: 'daily', skipWeekends: true, skipPolicy: 'postpone' }), '每天 · 遇双休日顺延'],
    ['custom', rule({ frequency: 'lunarMonthly', lunarDay: 15 }), '每农历月（十五）'],
    ['custom', rule({ frequency: 'lunarMonthly', lunarDays: [1, 15] }), '每农历月（初一、十五）'],
    ['custom', rule({ frequency: 'dates', selectedDates: ['2027-01-01', '2027-02-01'] }), '自选 2 个日期']
  ]
  it.each(cases)('%s %j → %s', (recurrence, r, text) => {
    expect(repeatDescription(recurrence, r)).toBe(text)
  })
})

describe('导入滴答清单规则（parseImportedRepeatRule）', () => {
  it('支持的子集', () => {
    expect(parseImportedRepeatRule('RRULE:FREQ=DAILY;INTERVAL=2')).toEqual({ frequency: 'daily', interval: 2, basis: 'scheduled' })
    expect(parseImportedRepeatRule('RRULE:FREQ=MONTHLY;BYMONTHDAY=1,15')).toEqual({ frequency: 'monthly', interval: 1, basis: 'scheduled', monthDays: [1, 15] })
    expect(parseImportedRepeatRule('LUNAR:FREQ=YEARLY;BYMONTH=8;BYMONTHDAY=15')).toEqual({ frequency: 'lunarYearly', interval: 1, basis: 'scheduled', lunarMonth: 8, lunarDay: 15 })
  })
  it('不支持的规则原样放弃（返回 null）', () => {
    expect(parseImportedRepeatRule('RRULE:FREQ=WEEKLY;BYDAY=MO')).toBeNull()
    expect(parseImportedRepeatRule('RRULE:FREQ=HOURLY')).toBeNull()
    expect(parseImportedRepeatRule('LUNAR:FREQ=MONTHLY;BYMONTHDAY=1')).toBeNull()
    expect(parseImportedRepeatRule('garbage')).toBeNull()
  })
})
