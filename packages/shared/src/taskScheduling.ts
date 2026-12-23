import { HolidayUtil, Lunar, LunarMonth, Solar } from 'lunar-typescript'

export type TaskRecurrence =
  | 'none'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'yearly'
  | 'weekdays'
  | 'weekends'
  | 'legalWorkdays'
  | 'legalHolidays'
  | 'lunarMonthly'
  | 'lunarYearly'
  | 'ebbinghaus'
  | 'custom'

export type RepeatFrequency =
  | 'minutely'
  | 'hourly'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'yearly'
  | 'lunarMonthly'
  | 'lunarYearly'
  | 'ebbinghaus'
  | 'dates'

export interface TaskRepeatRule {
  frequency: RepeatFrequency
  interval: number
  basis: 'scheduled' | 'completed'
  weekdays?: number[]
  monthDays?: number[]
  monthlyMode?: 'date' | 'weekday' | 'workday'
  yearlyMode?: 'date' | 'weekday'
  yearlyMonth?: number
  nthWeekday?: { ordinal: number; weekday: number }
  monthWorkday?: 'first' | 'last'
  lunarMonth?: number
  lunarDay?: number
  /** Multiple lunar days for lunarMonthly (e.g. [1, 15] for 初一、十五). */
  lunarDays?: number[]
  skipWeekends?: boolean
  skipHolidays?: boolean
  onlyHolidays?: boolean
  /** 'skip' (default) drops occurrences on skipped days; 'postpone' moves them to the next valid day. */
  skipPolicy?: 'skip' | 'postpone'
  /** 'overdue' (default) keeps missed occurrences overdue; 'expire' auto-marks past-day occurrences as missed (habit mode). */
  missPolicy?: 'overdue' | 'expire'
  selectedDates?: string[]
  until?: number
  count?: number
}

export interface TaskReminder { at: number; firedAt: number | null }

export const TASK_RECURRENCES: TaskRecurrence[] = [
  'none', 'daily', 'weekly', 'monthly', 'yearly',
  'weekdays', 'weekends', 'legalWorkdays', 'legalHolidays',
  'lunarMonthly', 'lunarYearly', 'ebbinghaus', 'custom'
]

/** Cumulative day offsets from the initial anchor date for the Ebbinghaus forgetting curve. */
export const EBBINGHAUS_OFFSETS = [1, 2, 4, 7, 15, 30] as const

const FREQUENCIES: RepeatFrequency[] = ['minutely', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'lunarMonthly', 'lunarYearly', 'ebbinghaus', 'dates']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const validTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Number.isFinite(new Date(value).getTime())
const integer = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max

export function isStatutoryHoliday(d: Date): boolean {
  const h = HolidayUtil.getHoliday(d.getFullYear(), d.getMonth() + 1, d.getDate())
  return h !== null && !h.isWork()
}

export function isLegalWorkday(d: Date): boolean {
  const h = HolidayUtil.getHoliday(d.getFullYear(), d.getMonth() + 1, d.getDate())
  if (h !== null) return h.isWork()
  const day = d.getDay()
  return day >= 1 && day <= 5
}

export function isLegalHoliday(d: Date): boolean {
  return !isLegalWorkday(d)
}

function isSkippedDate(d: Date, rule: TaskRepeatRule): boolean {
  if (rule.onlyHolidays) return !isLegalHoliday(d)
  if (rule.skipWeekends && rule.skipHolidays) return !isLegalWorkday(d)
  if (rule.skipHolidays && isStatutoryHoliday(d)) return true
  if (rule.skipWeekends && (d.getDay() === 0 || d.getDay() === 6)) return true
  return false
}

export function validateRepeatRule(input: unknown): TaskRepeatRule | null {
  if (input == null) return null
  const r = input as TaskRepeatRule
  const maxInterval = r.frequency === 'minutely' ? 1440 : r.frequency === 'hourly' ? 720 : 365
  if (!FREQUENCIES.includes(r.frequency) || !integer(r.interval, 1, maxInterval) || !['scheduled', 'completed'].includes(r.basis)) {
    throw new Error('重复规则无效。')
  }
  const result: TaskRepeatRule = { frequency: r.frequency, interval: r.interval, basis: r.basis }
  if (r.until !== undefined) { if (!validTime(r.until)) throw new Error('重复结束日期无效。'); result.until = r.until }
  if (r.count !== undefined) { if (!integer(r.count, 1, 10000)) throw new Error('重复次数须为 1–10000。'); result.count = r.count }
  if (r.until !== undefined && r.count !== undefined) throw new Error('请选择一种重复结束条件。')
  if (r.skipWeekends === true) result.skipWeekends = true
  if (r.skipHolidays === true) result.skipHolidays = true
  if (r.onlyHolidays === true) result.onlyHolidays = true
  if (r.skipPolicy !== undefined) {
    if (r.skipPolicy !== 'skip' && r.skipPolicy !== 'postpone') throw new Error('跳过策略无效。')
    if (r.skipPolicy === 'postpone') result.skipPolicy = 'postpone'
  }
  if (r.missPolicy !== undefined) {
    if (r.missPolicy !== 'overdue' && r.missPolicy !== 'expire') throw new Error('过期策略无效。')
    if (r.missPolicy === 'expire') result.missPolicy = 'expire'
  }

  if (r.frequency === 'dates') {
    if (r.basis !== 'scheduled') throw new Error('自选日期重复按固定日期计算。')
    if (!Array.isArray(r.selectedDates) || !r.selectedDates.length || r.selectedDates.length > 366 || r.selectedDates.some(s => typeof s !== 'string' || !DATE_RE.test(s))) {
      throw new Error('请至少选择一个有效日期。')
    }
    result.selectedDates = [...new Set(r.selectedDates)].sort()
    return result
  }

  if (r.frequency === 'ebbinghaus') {
    return result
  }

  if (r.weekdays !== undefined) {
    if (r.frequency !== 'weekly' || r.basis !== 'scheduled' || !Array.isArray(r.weekdays) || !r.weekdays.length || r.weekdays.length > 7 || r.weekdays.some(n => !integer(n, 0, 6))) {
      throw new Error('请选择有效的重复星期。')
    }
    result.weekdays = [...new Set(r.weekdays)].sort()
  }

  if (r.monthlyMode !== undefined) {
    if (r.frequency !== 'monthly' || r.basis !== 'scheduled' || !['date', 'weekday', 'workday'].includes(r.monthlyMode)) {
      throw new Error('每月重复方式无效。')
    }
    result.monthlyMode = r.monthlyMode
  }

  if (r.yearlyMode !== undefined) {
    if (r.frequency !== 'yearly' || r.basis !== 'scheduled' || !['date', 'weekday'].includes(r.yearlyMode)) {
      throw new Error('每年重复方式无效。')
    }
    result.yearlyMode = r.yearlyMode
  }

  if (r.yearlyMonth !== undefined) {
    if (r.frequency !== 'yearly' || r.basis !== 'scheduled' || !integer(r.yearlyMonth, 1, 12)) {
      throw new Error('每年重复月份无效。')
    }
    result.yearlyMonth = r.yearlyMonth
  }

  if (r.nthWeekday !== undefined) {
    const validOrdinal = r.nthWeekday && (integer(r.nthWeekday.ordinal, 1, 5) || r.nthWeekday.ordinal === -1)
    const validWeekday = r.nthWeekday && integer(r.nthWeekday.weekday, 0, 6)
    if (!validOrdinal || !validWeekday || r.basis !== 'scheduled' || (r.frequency !== 'monthly' && r.frequency !== 'yearly')) {
      throw new Error('按星期重复配置无效。')
    }
    result.nthWeekday = { ordinal: r.nthWeekday.ordinal, weekday: r.nthWeekday.weekday }
  }

  if (r.monthWorkday !== undefined) {
    if (r.frequency !== 'monthly' || r.basis !== 'scheduled' || (r.monthWorkday !== 'first' && r.monthWorkday !== 'last')) {
      throw new Error('每月工作日重复配置无效。')
    }
    result.monthWorkday = r.monthWorkday
  }

  if (r.monthDays !== undefined) {
    if ((r.frequency !== 'monthly' && r.frequency !== 'yearly') || r.basis !== 'scheduled' || !Array.isArray(r.monthDays) || !r.monthDays.length || r.monthDays.length > 32 || r.monthDays.some(n => n !== -1 && !integer(n, 1, 31))) {
      throw new Error('请选择有效的重复日期。')
    }
    result.monthDays = [...new Set(r.monthDays)].sort((a, b) => a - b)
  }

  if ((r.frequency === 'lunarYearly' || r.frequency === 'lunarMonthly') && r.basis !== 'scheduled') {
    throw new Error('农历重复按固定农历日期计算。')
  }
  if (r.lunarDays !== undefined) {
    if (r.frequency !== 'lunarMonthly' || r.basis !== 'scheduled' || !Array.isArray(r.lunarDays) || !r.lunarDays.length || r.lunarDays.length > 30 || r.lunarDays.some(n => !integer(n, 1, 30))) {
      throw new Error('农历日期无效。')
    }
    result.lunarDays = [...new Set(r.lunarDays)].sort((a, b) => a - b)
  }
  if (r.lunarMonth !== undefined || r.lunarDay !== undefined) {
    if (r.frequency === 'lunarYearly') {
      if (!integer(r.lunarMonth, -12, 12) || r.lunarMonth === 0 || !integer(r.lunarDay, 1, 30)) throw new Error('农历日期无效。')
      result.lunarMonth = r.lunarMonth
      result.lunarDay = r.lunarDay
    } else if (r.frequency === 'lunarMonthly') {
      if (!integer(r.lunarDay, 1, 30)) throw new Error('农历日期无效。')
      result.lunarDay = r.lunarDay
    } else {
      throw new Error('农历日期无效。')
    }
  }
  return result
}

export function isExpireOnMiss(recurrence: TaskRecurrence, rule?: TaskRepeatRule | null): boolean {
  return recurrence !== 'none' && rule?.missPolicy === 'expire'
}

export function repeatRuleFor(recurrence: TaskRecurrence, input?: TaskRepeatRule | null): TaskRepeatRule | null {
  if (recurrence === 'none') return null
  if (!TASK_RECURRENCES.includes(recurrence)) throw new Error('重复规则无效。')
  if (recurrence === 'custom') {
    const rule = validateRepeatRule(input)
    if (!rule) throw new Error('请设置自定义重复规则。')
    return rule
  }
  const missPolicy = input?.missPolicy === 'expire' ? ('expire' as const) : undefined
  const withPolicy = (base: TaskRepeatRule): TaskRepeatRule =>
    missPolicy ? { ...base, missPolicy } : base
  switch (recurrence) {
    case 'weekdays': return withPolicy({ frequency: 'weekly', interval: 1, basis: 'scheduled', weekdays: [1, 2, 3, 4, 5] })
    case 'weekends': return withPolicy({ frequency: 'weekly', interval: 1, basis: 'scheduled', weekdays: [0, 6] })
    case 'legalWorkdays': return withPolicy({ frequency: 'daily', interval: 1, basis: 'scheduled', skipWeekends: true, skipHolidays: true })
    case 'legalHolidays': return withPolicy({ frequency: 'daily', interval: 1, basis: 'scheduled', onlyHolidays: true })
    case 'lunarMonthly': return withPolicy({ frequency: 'lunarMonthly', interval: 1, basis: 'scheduled' })
    case 'lunarYearly': return withPolicy({ frequency: 'lunarYearly', interval: 1, basis: 'scheduled' })
    case 'ebbinghaus': return withPolicy({ frequency: 'ebbinghaus', interval: 1, basis: 'scheduled' })
    default: return withPolicy({ frequency: recurrence, interval: 1, basis: 'scheduled' })
  }
}

const dayNumber = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000
const withClock = (year: number, month: number, day: number, clock: Date) =>
  new Date(year, month, day, clock.getHours(), clock.getMinutes(), clock.getSeconds(), clock.getMilliseconds()).getTime()

function nthWeekdayOfMonth(year: number, monthIndex: number, ordinal: number, weekday: number): number | null {
  const lastDay = new Date(year, monthIndex + 1, 0).getDate()
  if (ordinal === -1) {
    for (let day = lastDay; day >= 1; day--) {
      if (new Date(year, monthIndex, day).getDay() === weekday) return day
    }
    return null
  }
  let seen = 0
  for (let day = 1; day <= lastDay; day++) {
    if (new Date(year, monthIndex, day).getDay() === weekday) {
      seen++
      if (seen === ordinal) return day
    }
  }
  return null
}

function workdayOfMonth(year: number, monthIndex: number, which: 'first' | 'last'): number {
  const lastDay = new Date(year, monthIndex + 1, 0).getDate()
  if (which === 'first') {
    for (let day = 1; day <= lastDay; day++) {
      if (isLegalWorkday(new Date(year, monthIndex, day))) return day
    }
    return 1
  }
  for (let day = lastDay; day >= 1; day--) {
    if (isLegalWorkday(new Date(year, monthIndex, day))) return day
  }
  return lastDay
}

function advancePastSkipped(candidate: Date, rule: TaskRepeatRule): Date {
  if (!rule.skipWeekends && !rule.skipHolidays && !rule.onlyHolidays) return candidate
  const d = new Date(candidate.getTime())
  for (let guard = 0; guard < 60; guard++) {
    if (!isSkippedDate(d, rule)) return d
    d.setDate(d.getDate() + 1)
  }
  return d
}

function resolveSkipped(candidate: Date, rule: TaskRepeatRule): Date | null {
  if (!isSkippedDate(candidate, rule)) return candidate
  return rule.skipPolicy === 'postpone' ? advancePastSkipped(candidate, rule) : null
}

export function isSubDayFrequency(frequency: RepeatFrequency): boolean {
  return frequency === 'minutely' || frequency === 'hourly'
}

/** Calendar arithmetic keeps wall-clock time across DST and keeps the original month-day anchor. */
export function nextTaskOccurrence(
  dueAt: number,
  recurrence: TaskRecurrence,
  input: TaskRepeatRule | null = null,
  anchorAt = dueAt,
  completedAt = dueAt,
  occurrence = 1
): number | null {
  const rule = repeatRuleFor(recurrence, input)
  if (!rule || !validTime(dueAt) || !validTime(anchorAt) || !validTime(completedAt) || (rule.count !== undefined && occurrence >= rule.count)) {
    return null
  }
  const completed = rule.basis === 'completed'
  const subDay = isSubDayFrequency(rule.frequency)
  // Completion-based repeats: sub-day rules add to the exact completion timestamp; day+ rules keep the original time of day.
  const anchorClock = new Date(anchorAt)
  const completedDate = new Date(completedAt)
  const base = completed
    ? (subDay
        ? new Date(completedAt)
        : new Date(withClock(completedDate.getFullYear(), completedDate.getMonth(), completedDate.getDate(), anchorClock)))
    : anchorClock
  const floor = completed ? completedAt : Math.max(dueAt, completedAt, anchorAt)
  const floorDate = new Date(floor)
  const accept = (at: number) => validTime(at) && at > floor && (rule.until === undefined || at <= rule.until)

  if (rule.frequency === 'dates') {
    const dates = rule.selectedDates ?? []
    for (const dateStr of dates) {
      const [y, m, d] = dateStr.split('-').map(Number)
      const at = withClock(y, m - 1, d, base)
      if (accept(at)) return at
    }
    return null
  }

  if (rule.frequency === 'ebbinghaus') {
    const idx = Math.max(0, occurrence - 1)
    if (idx >= EBBINGHAUS_OFFSETS.length) return null
    const d = new Date(base.getTime())
    d.setDate(d.getDate() + EBBINGHAUS_OFFSETS[idx])
    const at = d.getTime()
    return accept(at) ? at : null
  }

  let next: number | null = null
  if (subDay) {
    const stepMs = rule.interval * (rule.frequency === 'minutely' ? 60_000 : 3_600_000)
    if (completed) {
      const raw = new Date(base.getTime() + stepMs)
      const adjusted = advancePastSkipped(raw, rule)
      if (accept(adjusted.getTime())) next = adjusted.getTime()
    } else {
      let step = Math.max(1, Math.floor((floor - base.getTime()) / stepMs) + 1)
      for (let guard = 0; guard < 120; guard++) {
        const raw = new Date(base.getTime() + step * stepMs)
        if (isSkippedDate(raw, rule)) {
          if (rule.skipPolicy === 'postpone') {
            const moved = advancePastSkipped(raw, rule)
            if (accept(moved.getTime())) { next = moved.getTime(); break }
            step++
            continue
          }
          // Jump to the next calendar day's 00:00 so high-frequency rules don't iterate minute-by-minute over weekends/holidays.
          const nextDayStart = new Date(raw.getFullYear(), raw.getMonth(), raw.getDate() + 1).getTime()
          step = Math.max(step + 1, Math.ceil((nextDayStart - base.getTime()) / stepMs))
          continue
        }
        if (accept(raw.getTime())) { next = raw.getTime(); break }
        step++
      }
    }
  } else if (rule.frequency === 'daily') {
    if (completed) {
      const raw = new Date(base.getTime())
      raw.setDate(raw.getDate() + rule.interval)
      const adjusted = advancePastSkipped(raw, rule)
      if (accept(adjusted.getTime())) next = adjusted.getTime()
    } else {
      const step = Math.max(1, Math.floor((dayNumber(floorDate) - dayNumber(base)) / rule.interval))
      const maxChecks = (rule.skipWeekends || rule.skipHolidays || rule.onlyHolidays) ? 400 : 3
      for (let i = step; i <= step + maxChecks; i++) {
        const raw = new Date(base.getTime())
        raw.setDate(base.getDate() + i * rule.interval)
        const d = resolveSkipped(raw, rule)
        if (d && accept(d.getTime())) { next = d.getTime(); break }
      }
    }
  } else if (rule.frequency === 'weekly') {
    if (completed) {
      const raw = new Date(base.getTime())
      raw.setDate(raw.getDate() + rule.interval * 7)
      const adjusted = advancePastSkipped(raw, rule)
      if (accept(adjusted.getTime())) next = adjusted.getTime()
    } else {
      const days = rule.weekdays ?? [base.getDay()]
      const monday = dayNumber(base) - (base.getDay() + 6) % 7
      const span = rule.interval * 7 + (rule.skipHolidays ? 60 : 7)
      for (let i = 0; i <= span; i++) {
        const raw = new Date(floorDate.getTime())
        raw.setDate(raw.getDate() + i)
        raw.setHours(base.getHours(), base.getMinutes(), base.getSeconds(), base.getMilliseconds())
        const week = Math.floor((dayNumber(raw) - monday) / 7)
        if (week >= 0 && week % rule.interval === 0 && days.includes(raw.getDay())) {
          const d = resolveSkipped(raw, rule)
          if (d && accept(d.getTime())) { next = d.getTime(); break }
        }
      }
    }
  } else if (rule.frequency === 'monthly') {
    if (completed) {
      const d = new Date(base.getFullYear(), base.getMonth() + rule.interval, 1)
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
      const raw = new Date(withClock(d.getFullYear(), d.getMonth(), Math.min(base.getDate(), last), base))
      const adjusted = advancePastSkipped(raw, rule)
      if (accept(adjusted.getTime())) next = adjusted.getTime()
    } else {
      const unit = rule.interval
      const months = (floorDate.getFullYear() - base.getFullYear()) * 12 + floorDate.getMonth() - base.getMonth()
      const first = Math.max(0, Math.floor(months / unit))
      const maxSteps = (rule.monthlyMode === 'weekday' || rule.skipWeekends || rule.skipHolidays) ? 24 : 3
      for (let i = first; i <= first + maxSteps; i++) {
        const d = new Date(base.getFullYear(), base.getMonth() + i * unit, 1)
        const year = d.getFullYear(), monthIndex = d.getMonth()
        const last = new Date(year, monthIndex + 1, 0).getDate()
        let dates: number[]
        if (rule.monthlyMode === 'weekday' && rule.nthWeekday) {
          const day = nthWeekdayOfMonth(year, monthIndex, rule.nthWeekday.ordinal, rule.nthWeekday.weekday)
          dates = day === null ? [] : [day]
        } else if (rule.monthlyMode === 'workday') {
          dates = [workdayOfMonth(year, monthIndex, rule.monthWorkday ?? 'first')]
        } else {
          dates = [...new Set((rule.monthDays ?? [base.getDate()]).map(day => day === -1 ? last : Math.min(day, last)))].sort((a, b) => a - b)
        }
        for (const day of dates) {
          const raw = new Date(withClock(year, monthIndex, day, base))
          const candidate = rule.monthlyMode === 'workday' ? raw : resolveSkipped(raw, rule)
          if (candidate && accept(candidate.getTime())) { next = candidate.getTime(); break }
        }
        if (next !== null) break
      }
    }
  } else if (rule.frequency === 'yearly') {
    if (completed) {
      const d = new Date(base.getFullYear() + rule.interval, base.getMonth(), 1)
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
      const raw = new Date(withClock(d.getFullYear(), d.getMonth(), Math.min(base.getDate(), last), base))
      const adjusted = advancePastSkipped(raw, rule)
      if (accept(adjusted.getTime())) next = adjusted.getTime()
    } else {
      const targetMonth = (rule.yearlyMonth ?? (base.getMonth() + 1)) - 1
      const yearsDiff = floorDate.getFullYear() - base.getFullYear()
      const first = Math.max(0, Math.floor(yearsDiff / rule.interval))
      const maxSteps = (rule.yearlyMode === 'weekday' || rule.skipHolidays) ? 10 : 3
      for (let i = first; i <= first + maxSteps; i++) {
        const year = base.getFullYear() + i * rule.interval
        const last = new Date(year, targetMonth + 1, 0).getDate()
        let dates: number[]
        if (rule.yearlyMode === 'weekday' && rule.nthWeekday) {
          const day = nthWeekdayOfMonth(year, targetMonth, rule.nthWeekday.ordinal, rule.nthWeekday.weekday)
          dates = day === null ? [] : [day]
        } else {
          dates = [...new Set((rule.monthDays ?? [base.getDate()]).map(day => day === -1 ? last : Math.min(day, last)))].sort((a, b) => a - b)
        }
        for (const day of dates) {
          const raw = new Date(withClock(year, targetMonth, day, base))
          const candidate = resolveSkipped(raw, rule)
          if (candidate && accept(candidate.getTime())) { next = candidate.getTime(); break }
        }
        if (next !== null) break
      }
    }
  } else if (rule.frequency === 'lunarMonthly') {
    const baseLunar = Solar.fromDate(base).getLunar()
    const floorLunar = Solar.fromDate(floorDate).getLunar()
    const targetDays = rule.lunarDays?.length ? rule.lunarDays : [rule.lunarDay ?? baseLunar.getDay()]
    // Fast-path for interval=1: start near floorDate so multi-decade series stay O(1).
    let cursor = rule.interval === 1
      ? (LunarMonth.fromYm(floorLunar.getYear(), floorLunar.getMonth())?.next(-1) ?? LunarMonth.fromYm(baseLunar.getYear(), baseLunar.getMonth()))
      : LunarMonth.fromYm(baseLunar.getYear(), baseLunar.getMonth())
    const maxSteps = rule.interval === 1 ? 24 : 2400
    if (cursor) {
      for (let step = 0; step <= maxSteps; step++) {
        if (cursor.getYear() >= floorLunar.getYear() - 1 && (rule.interval === 1 || step % rule.interval === 0)) {
          const days = [...new Set(targetDays.map(d => Math.min(d, cursor!.getDayCount())))].sort((a, b) => a - b)
          for (const day of days) {
            const solar = Lunar.fromYmd(cursor.getYear(), cursor.getMonth(), day).getSolar()
            const raw = new Date(withClock(solar.getYear(), solar.getMonth() - 1, solar.getDay(), base))
            const candidate = resolveSkipped(raw, rule)
            if (candidate && accept(candidate.getTime())) { next = candidate.getTime(); break }
          }
          if (next !== null) break
        }
        cursor = cursor.next(1)
        if (!cursor) break
      }
    }
  } else {
    // lunarYearly
    const lunar = Solar.fromDate(base).getLunar()
    const lunarMonth = rule.lunarMonth ?? lunar.getMonth(), lunarDay = rule.lunarDay ?? lunar.getDay()
    const floorYear = Solar.fromDate(floorDate).getLunar().getYear()
    const first = Math.max(0, Math.floor((floorYear - lunar.getYear()) / rule.interval))
    for (let i = first; i <= first + 2; i++) {
      const year = lunar.getYear() + i * rule.interval
      // A leap-month birthday falls in the regular month in years without that leap month.
      const month = LunarMonth.fromYm(year, lunarMonth) ?? LunarMonth.fromYm(year, Math.abs(lunarMonth))
      if (!month) continue
      const solar = Lunar.fromYmd(year, month.getMonth(), Math.min(lunarDay, month.getDayCount())).getSolar()
      const raw = new Date(withClock(solar.getYear(), solar.getMonth() - 1, solar.getDay(), base))
      const candidate = resolveSkipped(raw, rule)
      if (candidate && accept(candidate.getTime())) { next = candidate.getTime(); break }
    }
  }
  return next
}

export function validateReminderTimes(input: unknown): number[] {
  if (!Array.isArray(input) || input.length > 5 || input.some(t => !validTime(t))) throw new Error('最多设置 5 个有效提醒时间。')
  return [...new Set(input.map(t => Math.round(t)))].sort((a, b) => a - b)
}
export function validateReminders(input: unknown): TaskReminder[] {
  if (!Array.isArray(input)) throw new Error('提醒数据无效。')
  validateReminderTimes(input.map(r => r?.at))
  if (input.some(r => r.firedAt !== null && !validTime(r.firedAt))) throw new Error('提醒发送记录无效。')
  if (new Set(input.map(r => r.at)).size !== input.length) throw new Error('提醒时间不能重复。')
  return input.map(r => ({ at: r.at, firedAt: r.firedAt }))
}

export function remindersFiredSummary(reminders: TaskReminder[]): number | null {
  return reminders.length && reminders.every(r => r.firedAt !== null) ? Math.max(...reminders.map(r => r.firedAt!)) : null
}

export function nextUnfiredReminderAt(
  reminders: TaskReminder[],
  checklist: { done: boolean; reminders?: TaskReminder[] }[] = []
): number | null {
  let earliest = Infinity
  for (const reminder of reminders) {
    if (reminder.firedAt === null && reminder.at < earliest) earliest = reminder.at
  }
  for (const item of checklist) {
    if (item.done || !item.reminders?.length) continue
    for (const reminder of item.reminders) {
      if (reminder.firedAt === null && reminder.at < earliest) earliest = reminder.at
    }
  }
  return Number.isFinite(earliest) ? earliest : null
}

const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六']
/** "月末" (-1) is stored first after numeric sorting but reads naturally last. */
const monthDaysLabel = (monthDays: number[]) =>
  [...monthDays].sort((a, b) => (a === -1 ? 32 : a) - (b === -1 ? 32 : b)).map(d => (d === -1 ? '月末' : `${d}日`)).join('、')
const ORDINAL_LABELS: Record<number, string> = { 1: '第1个', 2: '第2个', 3: '第3个', 4: '第4个', 5: '第5个', [-1]: '最后一个' }

const LUNAR_DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
export function formatLunarDay(day: number): string {
  if (day <= 10) return `初${LUNAR_DIGITS[day] ?? day}`
  if (day < 20) return `十${LUNAR_DIGITS[day - 10]}`
  if (day === 20) return '二十'
  if (day < 30) return `廿${LUNAR_DIGITS[day - 20]}`
  return '三十'
}

export function repeatDescription(recurrence: TaskRecurrence, rule?: TaskRepeatRule | null): string {
  if (recurrence === 'legalWorkdays') return '法定工作日'
  if (recurrence === 'legalHolidays') return '法定节假日'
  if (recurrence === 'weekends') return '每周末'
  if (recurrence === 'ebbinghaus') return '艾宾浩斯记忆法（1/2/4/7/15/30天）'
  const r = repeatRuleFor(recurrence, rule)
  if (!r) return '不重复'
  if (r.frequency === 'dates') {
    const count = r.selectedDates?.length ?? 0
    return count > 0 ? `自选 ${count} 个日期` : '自选日期'
  }
  if (r.frequency === 'ebbinghaus') return '艾宾浩斯记忆法（1/2/4/7/15/30天）'
  if (r.onlyHolidays) return '法定节假日'
  const unit = {
    minutely: '分钟',
    hourly: '小时',
    daily: '天',
    weekly: '周',
    monthly: '月',
    yearly: '年',
    lunarMonthly: '农历月',
    lunarYearly: '农历年'
  }[r.frequency]
  const weekdays = r.weekdays?.map(d => WEEKDAY_NAMES[d]).join('、')
  let detail = ''
  if (weekdays) detail += `（周${weekdays}）`
  else if (r.frequency === 'monthly' && r.monthlyMode === 'weekday' && r.nthWeekday) {
    detail += `（${ORDINAL_LABELS[r.nthWeekday.ordinal] ?? `第${r.nthWeekday.ordinal}个`}周${WEEKDAY_NAMES[r.nthWeekday.weekday]}）`
  } else if (r.frequency === 'monthly' && r.monthlyMode === 'workday') {
    detail += `（${r.monthWorkday === 'last' ? '最后一个工作日' : '第一个工作日'}）`
  } else if (r.frequency === 'yearly' && r.yearlyMode === 'weekday' && r.nthWeekday) {
    detail += `（${r.yearlyMonth ? `${r.yearlyMonth}月` : ''}${ORDINAL_LABELS[r.nthWeekday.ordinal] ?? `第${r.nthWeekday.ordinal}个`}周${WEEKDAY_NAMES[r.nthWeekday.weekday]}）`
  } else if (r.frequency === 'yearly' && (r.yearlyMonth || r.monthDays)) {
    const days = r.monthDays ? monthDaysLabel(r.monthDays) : ''
    detail += `（${r.yearlyMonth ? `${r.yearlyMonth}月` : ''}${days}）`
  } else if (r.monthDays) {
    detail += `（${monthDaysLabel(r.monthDays)}）`
  } else if (r.frequency === 'lunarYearly' && r.lunarMonth) {
    detail += `（${r.lunarMonth < 0 ? '闰' : ''}${Math.abs(r.lunarMonth)}月${r.lunarDay}日）`
  } else if (r.frequency === 'lunarMonthly' && r.lunarDays?.length) {
    detail += `（${r.lunarDays.map(formatLunarDay).join('、')}）`
  } else if (r.frequency === 'lunarMonthly' && r.lunarDay) {
    detail += `（${formatLunarDay(r.lunarDay)}）`
  }
  const skips: string[] = []
  const postpone = r.skipPolicy === 'postpone'
  if (r.skipHolidays) skips.push(postpone ? '遇法定节假日顺延' : '跳过法定节假日')
  if (r.skipWeekends) skips.push(postpone ? '遇双休日顺延' : '跳过双休日')
  const skipText = skips.length ? ` · ${skips.join('、')}` : ''
  return `${r.basis === 'completed' ? '完成后' : '每'}${r.interval === 1 && r.basis !== 'completed' ? '' : r.interval}${unit}${detail}${skipText}${r.count ? ` · 共 ${r.count} 次` : ''}${r.until ? ` · 至 ${new Date(r.until).toLocaleDateString('zh-CN')}` : ''}`
}

export function lunarDateAt(at: number): { month: number; day: number } {
  const lunar = Solar.fromDate(new Date(at)).getLunar()
  return { month: lunar.getMonth(), day: lunar.getDay() }
}

/** Only the explicitly supported subset is converted; unknown rules remain untouched. */
export function parseImportedRepeatRule(flag: string): TaskRepeatRule | null {
  const match = /^(RRULE|LUNAR):(.+)$/.exec(flag)
  if (!match) return null
  const fields = Object.fromEntries(match[2].split(';').map(part => part.split('=')))
  if (Object.keys(fields).some(key => !['FREQ', 'INTERVAL', 'BYMONTH', 'BYMONTHDAY'].includes(key))) return null
  const frequencies: Record<string, 'daily' | 'weekly' | 'monthly' | 'yearly'> = { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' }
  const frequency = frequencies[fields.FREQ]
  if (!frequency) return null
  try {
    if (match[1] === 'LUNAR') {
      if (frequency !== 'yearly') return null
      return validateRepeatRule({ frequency: 'lunarYearly', interval: Number(fields.INTERVAL ?? 1), basis: 'scheduled', lunarMonth: Number(fields.BYMONTH), lunarDay: Number(fields.BYMONTHDAY) })
    }
    if (fields.BYMONTH || (fields.BYMONTHDAY && frequency !== 'monthly')) return null
    return validateRepeatRule({ frequency, interval: Number(fields.INTERVAL ?? 1), basis: 'scheduled', ...(fields.BYMONTHDAY ? { monthDays: fields.BYMONTHDAY.split(',').map(Number) } : {}) })
  } catch { return null }
}
