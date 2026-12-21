import { describe, expect, test } from 'vitest'
import { nextTaskOccurrence, parseImportedRepeatRule, validateRepeatRule, validateReminderTimes } from './taskScheduling'

const at = (year: number, month: number, day: number, hour = 9) => new Date(year, month - 1, day, hour).getTime()
describe('repeat scheduling', () => {
  test('preserves January 31 anchor across short months and leap years', () => {
    const anchor = at(2028, 1, 31)
    expect(nextTaskOccurrence(anchor, 'monthly')).toBe(at(2028, 2, 29))
    expect(nextTaskOccurrence(at(2028, 2, 29), 'monthly', null, anchor)).toBe(at(2028, 3, 31))
    expect(nextTaskOccurrence(at(2024, 2, 29), 'yearly', null, at(2024, 2, 29), at(2027, 3, 1))).toBe(at(2028, 2, 29))
  })
  test('workdays and alternate weeks skip weekends without losing interval alignment', () => {
    expect(nextTaskOccurrence(at(2026, 9, 18), 'weekdays')).toBe(at(2026, 9, 21))
    const rule = { frequency: 'weekly', interval: 2, basis: 'scheduled', weekdays: [1, 3] } as const
    expect(nextTaskOccurrence(at(2026, 9, 21), 'custom', { ...rule, weekdays: [...rule.weekdays] })).toBe(at(2026, 9, 23))
    expect(nextTaskOccurrence(at(2026, 9, 23), 'custom', { ...rule, weekdays: [...rule.weekdays] }, at(2026, 9, 21))).toBe(at(2026, 10, 5))
  })
  test('multiple month dates and month-end deduplicate clamped dates', () => {
    const rule = { frequency: 'monthly', interval: 1, basis: 'scheduled', monthDays: [10, 11, -1] } as const
    expect(nextTaskOccurrence(at(2026, 9, 10), 'custom', { ...rule, monthDays: [...rule.monthDays] })).toBe(at(2026, 9, 11))
    expect(nextTaskOccurrence(at(2026, 9, 11), 'custom', { ...rule, monthDays: [...rule.monthDays] })).toBe(at(2026, 9, 30))
    expect(nextTaskOccurrence(at(2026, 2, 28), 'custom', { ...rule, monthDays: [30, 31] }, at(2026, 1, 30))).toBe(at(2026, 3, 30))
  })
  test('completion-based intervals count from the completion date but keep the original time of day', () => {
    const due = at(2026, 9, 21), completed = at(2026, 9, 23, 14)
    expect(nextTaskOccurrence(due, 'custom', { frequency: 'daily', interval: 3, basis: 'completed' }, due, completed)).toBe(at(2026, 9, 26))
    expect(nextTaskOccurrence(due, 'custom', { frequency: 'weekly', interval: 1, basis: 'completed' }, due, completed)).toBe(at(2026, 9, 30))
    expect(nextTaskOccurrence(due, 'custom', { frequency: 'monthly', interval: 1, basis: 'completed' }, due, completed)).toBe(at(2026, 10, 23))
    expect(nextTaskOccurrence(due, 'custom', { frequency: 'yearly', interval: 1, basis: 'completed' }, due, completed)).toBe(at(2027, 9, 23))
    // Finishing late at night still lands on the original clock time, never earlier than the completion itself.
    const evening = at(2026, 9, 21, 18)
    expect(nextTaskOccurrence(evening, 'custom', { frequency: 'daily', interval: 1, basis: 'completed' }, evening, at(2026, 9, 21, 23))).toBe(at(2026, 9, 22, 18))
    expect(nextTaskOccurrence(evening, 'custom', { frequency: 'daily', interval: 1, basis: 'completed' }, evening, at(2026, 9, 22, 1))).toBe(at(2026, 9, 23, 18))
  })
  test('end count includes current occurrence; end date is inclusive', () => {
    const due = at(2026, 9, 21)
    expect(nextTaskOccurrence(due, 'custom', { frequency: 'daily', interval: 1, basis: 'scheduled', count: 2 }, due, due, 2)).toBeNull()
    expect(nextTaskOccurrence(due, 'custom', { frequency: 'daily', interval: 1, basis: 'scheduled', until: at(2026, 9, 22) })).toBe(at(2026, 9, 22))
    expect(nextTaskOccurrence(due, 'custom', { frequency: 'daily', interval: 1, basis: 'scheduled', until: at(2026, 9, 22) - 1 })).toBeNull()
  })
  test('lunar new year and leap-month fallback are independent of Gregorian dates', () => {
    expect(nextTaskOccurrence(at(2026, 2, 17), 'lunarYearly')).toBe(at(2027, 2, 6))
    expect(nextTaskOccurrence(at(2023, 3, 22), 'lunarYearly')).toBe(at(2024, 3, 10))
  })
  test('rejects invalid rules and only imports supported Dida syntax', () => {
    expect(() => validateRepeatRule({ frequency: 'daily', interval: 0, basis: 'scheduled' })).toThrow()
    expect(() => validateRepeatRule({ frequency: 'weekly', interval: 1, basis: 'scheduled', weekdays: [] })).toThrow()
    expect(() => validateReminderTimes([Infinity])).toThrow()
    expect(() => validateReminderTimes([1, 2, 3, 4, 5, 6])).toThrow()
    expect(validateReminderTimes([3, 1, 3])).toEqual([1, 3])
    expect(parseImportedRepeatRule('RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=11,10')?.monthDays).toEqual([10, 11])
    expect(parseImportedRepeatRule('LUNAR:FREQ=YEARLY;INTERVAL=1;BYMONTH=7;BYMONTHDAY=26')?.lunarDay).toBe(26)
    expect(parseImportedRepeatRule('RRULE:FREQ=MONTHLY;BYSETPOS=-1')).toBeNull()
  })
  test('supports weekends, legalWorkdays, legalHolidays, and skipWeekends/skipHolidays', () => {
    // 2026-09-25 is Friday -> weekends preset jumps to Saturday 2026-09-26
    expect(nextTaskOccurrence(at(2026, 9, 25), 'weekends')).toBe(at(2026, 9, 26))
    // 2026-09-30 is Wednesday; Oct 1-7 2026 is National Day holiday -> legalWorkdays skips to next workday
    const nextWorkday = nextTaskOccurrence(at(2026, 9, 30), 'legalWorkdays')
    expect(nextWorkday).not.toBeNull()
    expect(new Date(nextWorkday!).getMonth() + 1).toBe(10)
    expect(new Date(nextWorkday!).getDate()).toBeGreaterThanOrEqual(8)
    // legalHolidays from Wednesday 2026-09-30 hits Oct 1 2026
    expect(nextTaskOccurrence(at(2026, 9, 30), 'legalHolidays')).toBe(at(2026, 10, 1))
    // Completion-based daily + skipWeekends: Fri + 1 day = Sat -> advances to Mon
    expect(nextTaskOccurrence(at(2026, 9, 18), 'custom', { frequency: 'daily', interval: 1, basis: 'completed', skipWeekends: true }, at(2026, 9, 18), at(2026, 9, 18))).toBe(at(2026, 9, 21))
  })
  test('supports monthly by weekday, monthly by workday, and yearly by weekday', () => {
    // Monthly 2nd Wednesday: Sep 2026 2nd Wed = Sep 9; Oct 2026 2nd Wed = Oct 14
    const rule = { frequency: 'monthly', interval: 1, basis: 'scheduled', monthlyMode: 'weekday', nthWeekday: { ordinal: 2, weekday: 3 } } as const
    expect(nextTaskOccurrence(at(2026, 9, 9), 'custom', rule)).toBe(at(2026, 10, 14))
    // Monthly last Friday: Sep 2026 last Fri = Sep 25; Oct 2026 last Fri = Oct 30
    const lastFri = { frequency: 'monthly', interval: 1, basis: 'scheduled', monthlyMode: 'weekday', nthWeekday: { ordinal: -1, weekday: 5 } } as const
    expect(nextTaskOccurrence(at(2026, 9, 25), 'custom', lastFri)).toBe(at(2026, 10, 30))
    // Monthly first workday: Oct 2026 first workday (skipping National Day Oct 1-7)
    const firstWork = { frequency: 'monthly', interval: 1, basis: 'scheduled', monthlyMode: 'workday', monthWorkday: 'first' } as const
    const octWork = nextTaskOccurrence(at(2026, 9, 1), 'custom', firstWork)
    expect(octWork).not.toBeNull()
    expect(new Date(octWork!).getMonth() + 1).toBe(10)
    expect(new Date(octWork!).getDate()).toBeGreaterThanOrEqual(8)
    // Yearly 2nd Sunday of May (Mother's Day): 2026-05-10 -> 2027-05-09
    const mothersDay = { frequency: 'yearly', interval: 1, basis: 'scheduled', yearlyMode: 'weekday', yearlyMonth: 5, nthWeekday: { ordinal: 2, weekday: 0 } } as const
    expect(nextTaskOccurrence(at(2026, 5, 10), 'custom', mothersDay)).toBe(at(2027, 5, 9))
  })
  test('supports lunarMonthly, ebbinghaus curve, and custom selected dates', () => {
    // Lunar monthly: 2026-02-17 is Lunar Jan 1 -> next lunar month is Lunar Feb 1 (2026-03-19)
    expect(nextTaskOccurrence(at(2026, 2, 17), 'lunarMonthly')).toBe(at(2026, 3, 19))
    // Ebbinghaus offsets [1, 2, 4, 7, 15, 30] from anchor
    const anchor = at(2026, 9, 1)
    expect(nextTaskOccurrence(anchor, 'ebbinghaus', null, anchor, anchor, 1)).toBe(at(2026, 9, 2))
    expect(nextTaskOccurrence(at(2026, 9, 2), 'ebbinghaus', null, anchor, at(2026, 9, 2), 2)).toBe(at(2026, 9, 3))
    expect(nextTaskOccurrence(at(2026, 9, 16), 'ebbinghaus', null, anchor, at(2026, 9, 16), 6)).toBe(at(2026, 10, 1))
    expect(nextTaskOccurrence(at(2026, 10, 1), 'ebbinghaus', null, anchor, at(2026, 10, 1), 7)).toBeNull()
    // Custom selected dates
    const datesRule = { frequency: 'dates', interval: 1, basis: 'scheduled', selectedDates: ['2026-10-05', '2026-10-12', '2026-10-20'] } as const
    expect(nextTaskOccurrence(at(2026, 10, 1), 'custom', { ...datesRule, selectedDates: [...datesRule.selectedDates] })).toBe(at(2026, 10, 5))
    expect(nextTaskOccurrence(at(2026, 10, 5), 'custom', { ...datesRule, selectedDates: [...datesRule.selectedDates] })).toBe(at(2026, 10, 12))
    expect(nextTaskOccurrence(at(2026, 10, 20), 'custom', { ...datesRule, selectedDates: [...datesRule.selectedDates] })).toBeNull()
  })
})
