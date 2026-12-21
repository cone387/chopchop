/**
 * 自然语言快速添加里与重复相关的场景。
 */
import { describe, expect, it } from 'vitest'
import { parseTaskLocally } from './naturalLanguage'

const now = new Date(2026, 11, 21, 10, 0).getTime() // 2026-12-21 周一 10:00
const parse = (text: string) => parseTaskLocally({ text, now, timezoneOffsetMinutes: -480 })
const fmt = (t: number | null | undefined) => {
  if (t == null) return null
  const d = new Date(t)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

describe('自然语言 · 重复', () => {
  it('每天 + 未来时间', () => {
    const r = parse('每天晚上9点背单词')
    expect(r).toMatchObject({ title: '背单词', recurrence: 'daily' })
    expect(fmt(r.dueAt)).toBe('2026-12-21 21:00')
  })
  it('每天 + 今天已过时间：自动顺延到明天（含提醒）', () => {
    const r = parse('每天早上9点提醒我吃饭')
    expect(r).toMatchObject({ title: '吃饭', recurrence: 'daily' })
    expect(fmt(r.dueAt)).toBe('2026-12-22 09:00')
    expect(r.reminderTimes?.map(fmt)).toEqual(['2026-12-22 09:00'])
  })
  it('每天早上8点（10 点输入）：落在明天 08:00', () => {
    expect(fmt(parse('每天早上8点背单词').dueAt)).toBe('2026-12-22 08:00')
  })
  it('重复但没说时间：自动补 upcoming 截止时间', () => {
    const r = parse('每天背单词')
    expect(r).toMatchObject({ title: '背单词', recurrence: 'daily' })
    expect(fmt(r.dueAt)).toBe('2026-12-22 09:00')
  })
  it('每个工作日 / 工作日每天', () => {
    expect(parse('每个工作日 18:00 写日报')).toMatchObject({ title: '写日报', recurrence: 'weekdays' })
    expect(parse('工作日每天9点打卡')).toMatchObject({ title: '打卡', recurrence: 'weekdays' })
  })
  it('每周五下午3点 / 每周一开周会 / 每周日晚上8点', () => {
    const r1 = parse('每周五下午3点周报')
    expect(r1).toMatchObject({ title: '周报', recurrence: 'weekly' })
    expect(fmt(r1.dueAt)).toBe('2026-12-25 15:00')

    const r2 = parse('每周一开周会')
    expect(r2).toMatchObject({ title: '开周会', recurrence: 'weekly' })
    expect(fmt(r2.dueAt)).toBe('2026-12-28 09:00')

    const r3 = parse('每周日晚上8点倒垃圾')
    expect(r3).toMatchObject({ title: '倒垃圾', recurrence: 'weekly' })
    expect(fmt(r3.dueAt)).toBe('2026-12-27 20:00')
  })
  it('每月 15 号 / 每月最后一天', () => {
    const r1 = parse('每月15号交房租')
    expect(r1).toMatchObject({ title: '交房租', recurrence: 'monthly' })
    expect(fmt(r1.dueAt)).toBe('2027-01-15 09:00')

    const r2 = parse('每月最后一天对账')
    expect(r2).toMatchObject({ title: '对账', recurrence: 'custom', repeatRule: { frequency: 'monthly', interval: 1, basis: 'scheduled', monthDays: [-1] } })
    expect(fmt(r2.dueAt)).toBe('2026-12-31 09:00')
  })
  it('自定义间隔：每隔 3 天 / 每两周 / 每小时 / 每 30 分钟', () => {
    expect(parse('每隔3天浇水')).toMatchObject({ title: '浇水', recurrence: 'custom', repeatRule: { frequency: 'daily', interval: 3, basis: 'scheduled' } })
    expect(parse('每两周开双周会')).toMatchObject({ title: '开双周会', recurrence: 'custom', repeatRule: { frequency: 'weekly', interval: 2, basis: 'scheduled' } })
    const hourly = parse('每小时喝水')
    expect(hourly).toMatchObject({ title: '喝水', recurrence: 'custom', repeatRule: { frequency: 'hourly', interval: 1, basis: 'scheduled' } })
    expect(fmt(hourly.dueAt)).toBe('2026-12-21 11:00')
    const min30 = parse('每30分钟起来活动')
    expect(min30).toMatchObject({ title: '起来活动', recurrence: 'custom', repeatRule: { frequency: 'minutely', interval: 30, basis: 'scheduled' } })
    expect(fmt(min30.dueAt)).toBe('2026-12-21 10:30')
  })
  it('农历每年 / 农历每月', () => {
    const r1 = parse('每年农历八月十五买月饼')
    expect(r1).toMatchObject({ title: '买月饼', recurrence: 'custom', repeatRule: { frequency: 'lunarYearly', interval: 1, basis: 'scheduled', lunarMonth: 8, lunarDay: 15 } })
    expect(fmt(r1.dueAt)).toBe('2027-09-15 09:00')

    const r2 = parse('农历每月初一上香')
    expect(r2).toMatchObject({ title: '上香', recurrence: 'custom', repeatRule: { frequency: 'lunarMonthly', interval: 1, basis: 'scheduled', lunarDay: 1 } })
    expect(r2.dueAt).not.toBeNull()
  })
  it('每年 + 月日', () => {
    const r = parse('每年3月12日植树')
    expect(r).toMatchObject({ title: '植树', recurrence: 'yearly' })
    expect(fmt(r.dueAt)).toBe('2027-03-12 09:00')
  })
  it('非重复句子不带重复', () => {
    expect(parse('明天下午3点开周会').recurrence).toBeUndefined()
  })
})
