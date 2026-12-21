import { Lunar, LunarMonth, Solar } from 'lunar-typescript'
import { nextTaskOccurrence, repeatDescription, type TaskRepeatRule } from './taskScheduling.js'
import type { TaskPriority, TaskRecurrence } from './tasks.js'

export interface TaskParseProjectHint {
  id: string
  name: string
}

export interface TaskParseRequest {
  text: string
  now?: number
  timezoneOffsetMinutes?: number
  defaultProjectId?: string | null
  projects?: TaskParseProjectHint[]
}

export interface TaskParseResult {
  title: string
  note?: string
  projectId?: string | null
  priority?: TaskPriority
  startAt?: number | null
  dueAt?: number | null
  reminderTimes?: number[]
  recurrence?: TaskRecurrence
  repeatRule?: TaskRepeatRule | null
  checklist?: { title: string }[]
  source: 'llm' | 'local'
  summary?: string
}

const WEEKDAY_MAP: Record<string, number> = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6
}

const CN_NUM_MAP: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10
}

function parseCnOrAsciiNumber(raw: string): number {
  if (/^\d+$/.test(raw)) return Number(raw)
  if (raw === '十') return 10
  if (raw.length === 2 && raw.startsWith('十')) {
    return 10 + (CN_NUM_MAP[raw[1]] ?? 0)
  }
  if (raw.length === 2 && raw.endsWith('十')) {
    return (CN_NUM_MAP[raw[0]] ?? 0) * 10
  }
  if (raw.length === 3 && raw[1] === '十') {
    return (CN_NUM_MAP[raw[0]] ?? 0) * 10 + (CN_NUM_MAP[raw[2]] ?? 0)
  }
  return CN_NUM_MAP[raw] ?? Number.NaN
}

function parseLunarMonth(raw: string): number {
  if (raw === '正') return 1
  if (raw === '冬') return 11
  if (raw === '腊') return 12
  return parseCnOrAsciiNumber(raw)
}

function parseLunarDay(raw: string): number {
  const clean = raw.replace(/[日号]$/, '')
  if (clean === '二十') return 20
  if (clean === '三十') return 30
  if (clean.startsWith('初')) return parseCnOrAsciiNumber(clean.slice(1))
  if (clean.startsWith('廿')) return 20 + parseCnOrAsciiNumber(clean.slice(1))
  return parseCnOrAsciiNumber(clean)
}

function nextLunarYearlyDate(lunarMonth: number, lunarDay: number, baseNow: Date): Date | null {
  const startYear = Solar.fromDate(baseNow).getLunar().getYear()
  const todayStart = new Date(baseNow.getFullYear(), baseNow.getMonth(), baseNow.getDate()).getTime()
  for (let y = startYear; y <= startYear + 2; y++) {
    const m = LunarMonth.fromYm(y, lunarMonth) ?? LunarMonth.fromYm(y, Math.abs(lunarMonth))
    if (!m) continue
    const solar = Lunar.fromYmd(y, m.getMonth(), Math.min(lunarDay, m.getDayCount())).getSolar()
    const d = new Date(solar.getYear(), solar.getMonth() - 1, solar.getDay(), 9, 0, 0, 0)
    if (d.getTime() >= todayStart) return d
  }
  return null
}

function nextLunarMonthlyDate(lunarDay: number, baseNow: Date): Date | null {
  const baseLunar = Solar.fromDate(baseNow).getLunar()
  const todayStart = new Date(baseNow.getFullYear(), baseNow.getMonth(), baseNow.getDate()).getTime()
  let cursor = LunarMonth.fromYm(baseLunar.getYear(), baseLunar.getMonth())
  for (let i = 0; i < 6 && cursor; i++) {
    const solar = Lunar.fromYmd(cursor.getYear(), cursor.getMonth(), Math.min(lunarDay, cursor.getDayCount())).getSolar()
    const d = new Date(solar.getYear(), solar.getMonth() - 1, solar.getDay(), 9, 0, 0, 0)
    if (d.getTime() >= todayStart) return d
    cursor = cursor.next(1)
  }
  return null
}

function formatDueSummary(ts: number, now: number): string {
  const d = new Date(ts)
  const n = new Date(now)
  const startToday = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()
  const startTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diffDays = Math.round((startTarget - startToday) / 86_400_000)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const dayLabel =
    diffDays === 0 ? '今天' : diffDays === 1 ? '明天' : diffDays === 2 ? '后天' : `${d.getMonth() + 1}月${d.getDate()}日`
  return `${dayLabel} ${hm}`
}

export function buildTaskParseSummary(
  result: Omit<TaskParseResult, 'summary' | 'source'>,
  now = Date.now(),
  projects?: TaskParseProjectHint[]
): string {
  const parts: string[] = []
  if (result.dueAt != null) {
    parts.push(formatDueSummary(result.dueAt, now))
  }
  if (result.priority === 'high') parts.push('高优')
  else if (result.priority === 'low') parts.push('低优')
  if (result.recurrence && result.recurrence !== 'none') {
    try {
      const desc = repeatDescription(result.recurrence, result.repeatRule ?? null)
      if (desc && desc !== '不重复') parts.push(desc)
    } catch {
      // ignore invalid custom rule in preview
    }
  }
  if (result.reminderTimes?.length) {
    parts.push('已设提醒')
  }
  if (result.projectId && projects?.length) {
    const p = projects.find(item => item.id === result.projectId)
    if (p) parts.push(`#${p.name}`)
  }
  if (result.checklist?.length) {
    parts.push(`${result.checklist.length} 项子任务`)
  }
  return parts.join(' · ')
}

/**
 * Fast, offline-safe Chinese + English rule-based task parser.
 * Used as a zero-latency fallback when LLM parsing is unavailable or offline.
 */
export function parseTaskLocally(req: TaskParseRequest): TaskParseResult {
  const original = req.text.trim()
  const now = req.now ?? Date.now()
  if (!original) {
    return { title: '', source: 'local' }
  }

  let working = original
  let priority: TaskPriority | undefined
  let recurrence: TaskRecurrence | undefined
  let repeatRule: TaskRepeatRule | null | undefined
  let projectId: string | null | undefined
  let dueDate: Date | null = null
  let hasExplicitTime = false
  let hasExplicitDate = false
  let reminderOffsetMs: number | null = null
  let wantsReminderAtDue = false

  const baseNow = new Date(now)
  const makeDay = (offsetDays: number) =>
    new Date(baseNow.getFullYear(), baseNow.getMonth(), baseNow.getDate() + offsetDays, 9, 0, 0, 0)

  // 1. Project hashtag matching: #清单名
  if (req.projects?.length) {
    const sortedProjects = [...req.projects].sort((a, b) => b.name.length - a.name.length)
    for (const proj of sortedProjects) {
      const escaped = proj.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const re = new RegExp(`(?:^|\\s)#${escaped}(?=\\s|$)`, 'i')
      if (re.test(working)) {
        projectId = proj.id
        working = working.replace(re, ' ')
        break
      }
    }
  }

  // 2. Priority
  if (/(?:^|\s)(?:高优先级|高优|紧急|很重要|!高|p1)(?=\s|$|[，,。！!])/i.test(working)) {
    priority = 'high'
    working = working.replace(/(?:^|\s)(?:高优先级|高优|紧急|很重要|!高|p1)(?=\s|$|[，,。！!])/gi, ' ')
  } else if (/(?:^|\s)(?:低优先级|低优|不急|!低|p3)(?=\s|$|[，,。！!])/i.test(working)) {
    priority = 'low'
    working = working.replace(/(?:^|\s)(?:低优先级|低优|不急|!低|p3)(?=\s|$|[，,。！!])/gi, ' ')
  }

  // 3. Recurrence (extract date-bearing recurrence phrases before generic date parsing so weekdays/monthDays aren't lost)
  const lunarYearlyMatch = working.match(
    /(每年)?\s*农历(闰)?(正|冬|腊|\d{1,2}|[一二三四五六七八九十]{1,2})月(初[一二三四五六七八九十]|十[一二三四五六七八九]|二十|廿[一二三四五六七八九]|三十|\d{1,2}[日号]?)/
  )
  const lunarMonthlyMatch = working.match(
    /(?:每(?:个)?农历月|农历每月)\s*(初[一二三四五六七八九十]|十[一二三四五六七八九]|二十|廿[一二三四五六七八九]|三十|\d{1,2}[日号]?)/
  )
  const everyWeekdayMatch = working.match(/每(?:周|星期)([一二三四五六日天])/)
  const everyMonthDayMatch = working.match(/每月\s*(\d{1,2})\s*[日号]/)
  const everyMonthEndMatch = working.match(/每月最后一天|每月末/)
  const customIntervalMatch = working.match(
    /每(?:隔)?\s*(\d+|[一二两三四五六七八九十]+)\s*个?(分钟|小时|天|日|周|星期|月|年)/
  )

  if (lunarYearlyMatch) {
    const isLeap = Boolean(lunarYearlyMatch[2])
    const m = parseLunarMonth(lunarYearlyMatch[3])
    const d = parseLunarDay(lunarYearlyMatch[4])
    if (Number.isInteger(m) && m >= 1 && m <= 12 && Number.isInteger(d) && d >= 1 && d <= 30) {
      const lunarMonth = isLeap ? -m : m
      const next = nextLunarYearlyDate(lunarMonth, d, baseNow)
      if (next) {
        dueDate = next
        hasExplicitDate = true
      }
      if (lunarYearlyMatch[1]) {
        recurrence = 'custom'
        repeatRule = { frequency: 'lunarYearly', interval: 1, basis: 'scheduled', lunarMonth, lunarDay: d }
      }
      working = working.replace(lunarYearlyMatch[0], ' ')
    }
  } else if (lunarMonthlyMatch) {
    const d = parseLunarDay(lunarMonthlyMatch[1])
    if (Number.isInteger(d) && d >= 1 && d <= 30) {
      recurrence = 'custom'
      repeatRule = { frequency: 'lunarMonthly', interval: 1, basis: 'scheduled', lunarDay: d }
      const next = nextLunarMonthlyDate(d, baseNow)
      if (next) {
        dueDate = next
        hasExplicitDate = true
      }
      working = working.replace(lunarMonthlyMatch[0], ' ')
    }
  } else if (/法定工作日/.test(working)) {
    recurrence = 'legalWorkdays'
    working = working.replace(/(?:每个?)?法定工作日(?:每天|每日)?/g, ' ')
  } else if (/法定节假日/.test(working)) {
    recurrence = 'legalHolidays'
    working = working.replace(/(?:每个?)?法定节假日(?:每天|每日)?/g, ' ')
  } else if (/(?:每个?工作日(?:每天|每日)?|工作日(?:每天|每日))/.test(working)) {
    recurrence = 'weekdays'
    working = working.replace(/(?:每个?工作日(?:每天|每日)?|工作日(?:每天|每日))/g, ' ')
  } else if (/每个?周末/.test(working)) {
    recurrence = 'weekends'
    working = working.replace(/每个?周末/g, ' ')
  } else if (everyWeekdayMatch) {
    recurrence = 'weekly'
    const targetDow = WEEKDAY_MAP[everyWeekdayMatch[1]]
    const curMon = baseNow.getDay() === 0 ? 7 : baseNow.getDay()
    const tgtMon = targetDow === 0 ? 7 : targetDow
    let delta = tgtMon - curMon
    if (delta < 0) delta += 7
    dueDate = makeDay(delta)
    working = working.replace(everyWeekdayMatch[0], ' ')
  } else if (everyMonthDayMatch) {
    const dayOfMonth = Number(everyMonthDayMatch[1])
    if (dayOfMonth >= 1 && dayOfMonth <= 31) {
      recurrence = 'monthly'
      let year = baseNow.getFullYear()
      let month = baseNow.getMonth()
      let lastDay = new Date(year, month + 1, 0).getDate()
      let candidate = new Date(year, month, Math.min(dayOfMonth, lastDay), 9, 0, 0, 0)
      if (candidate.getTime() < makeDay(0).getTime()) {
        month += 1
        if (month > 11) { month = 0; year += 1 }
        lastDay = new Date(year, month + 1, 0).getDate()
        candidate = new Date(year, month, Math.min(dayOfMonth, lastDay), 9, 0, 0, 0)
      }
      dueDate = candidate
      working = working.replace(everyMonthDayMatch[0], ' ')
    }
  } else if (everyMonthEndMatch) {
    recurrence = 'custom'
    repeatRule = { frequency: 'monthly', interval: 1, basis: 'scheduled', monthDays: [-1] }
    const lastDay = new Date(baseNow.getFullYear(), baseNow.getMonth() + 1, 0).getDate()
    dueDate = new Date(baseNow.getFullYear(), baseNow.getMonth(), lastDay, 9, 0, 0, 0)
    working = working.replace(everyMonthEndMatch[0], ' ')
  } else if (customIntervalMatch) {
    const n = parseCnOrAsciiNumber(customIntervalMatch[1])
    const unit = customIntervalMatch[2]
    if (Number.isInteger(n) && n >= 1) {
      if (unit === '分钟' && n <= 1440) {
        recurrence = 'custom'
        repeatRule = { frequency: 'minutely', interval: n, basis: 'scheduled' }
      } else if (unit === '小时' && n <= 720) {
        recurrence = 'custom'
        repeatRule = { frequency: 'hourly', interval: n, basis: 'scheduled' }
      } else if ((unit === '天' || unit === '日') && n <= 365) {
        recurrence = n === 1 ? 'daily' : 'custom'
        if (n > 1) repeatRule = { frequency: 'daily', interval: n, basis: 'scheduled' }
      } else if ((unit === '周' || unit === '星期') && n <= 365) {
        recurrence = n === 1 ? 'weekly' : 'custom'
        if (n > 1) repeatRule = { frequency: 'weekly', interval: n, basis: 'scheduled' }
      } else if (unit === '月' && n <= 365) {
        recurrence = n === 1 ? 'monthly' : 'custom'
        if (n > 1) repeatRule = { frequency: 'monthly', interval: n, basis: 'scheduled' }
      } else if (unit === '年' && n <= 365) {
        recurrence = n === 1 ? 'yearly' : 'custom'
        if (n > 1) repeatRule = { frequency: 'yearly', interval: n, basis: 'scheduled' }
      }
      if (recurrence) {
        working = working.replace(customIntervalMatch[0], ' ')
      }
    }
  } else if (/每小时/.test(working)) {
    recurrence = 'custom'
    repeatRule = { frequency: 'hourly', interval: 1, basis: 'scheduled' }
    working = working.replace(/每小时/g, ' ')
  } else if (/每分钟/.test(working)) {
    recurrence = 'custom'
    repeatRule = { frequency: 'minutely', interval: 1, basis: 'scheduled' }
    working = working.replace(/每分钟/g, ' ')
  } else {
    const recPatterns: [RegExp, TaskRecurrence][] = [
      [/每天|每日/g, 'daily'],
      [/每周|每星期/g, 'weekly'],
      [/每月/g, 'monthly'],
      [/每年/g, 'yearly']
    ]
    for (const [re, rec] of recPatterns) {
      if (re.test(working)) {
        recurrence = rec
        working = working.replace(re, ' ')
        break
      }
    }
  }

  // 4. Relative duration: X分钟后 / X小时后 / X天后
  const relMatch = working.match(/(\d+|半|[一二两三四五六七八九十]+)\s*个?(分钟|小时|天)后/)
  if (relMatch) {
    const rawNum = relMatch[1]
    const unit = relMatch[2]
    const n = rawNum === '半' ? 0.5 : parseCnOrAsciiNumber(rawNum)
    if (Number.isFinite(n) && n > 0) {
      const ms = unit === '分钟' ? n * 60_000 : unit === '小时' ? n * 3_600_000 : n * 86_400_000
      dueDate = new Date(now + ms)
      hasExplicitTime = unit !== '天'
      hasExplicitDate = true
      if (!hasExplicitTime) dueDate.setHours(9, 0, 0, 0)
      working = working.replace(relMatch[0], ' ')
    }
  }

  // 5. Explicit calendar date (if not already set by relative duration or recurrence)
  if (!dueDate) {
    const isoMatch = working.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/)
    const cnDateMatch = working.match(/(\d{1,2})月(\d{1,2})[日号]/)
    const weekMatch = working.match(/(下周|下星期|本周|这周|周|星期)([一二三四五六日天])/)

    if (isoMatch) {
      dueDate = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]), 9, 0, 0, 0)
      hasExplicitDate = true
      working = working.replace(isoMatch[0], ' ')
    } else if (cnDateMatch) {
      const month = Number(cnDateMatch[1]) - 1
      const day = Number(cnDateMatch[2])
      let year = baseNow.getFullYear()
      const candidate = new Date(year, month, day, 9, 0, 0, 0)
      if (candidate.getTime() < makeDay(0).getTime()) {
        year += 1
      }
      dueDate = new Date(year, month, day, 9, 0, 0, 0)
      hasExplicitDate = true
      working = working.replace(cnDateMatch[0], ' ')
    } else if (/大后天/.test(working)) {
      dueDate = makeDay(3)
      hasExplicitDate = true
      working = working.replace(/大后天/, ' ')
    } else if (/后天/.test(working)) {
      dueDate = makeDay(2)
      hasExplicitDate = true
      working = working.replace(/后天/, ' ')
    } else if (/明早/.test(working)) {
      dueDate = makeDay(1)
      dueDate.setHours(9, 0, 0, 0)
      hasExplicitDate = true
      hasExplicitTime = true
      working = working.replace(/明早/, ' ')
    } else if (/明晚/.test(working)) {
      dueDate = makeDay(1)
      dueDate.setHours(20, 0, 0, 0)
      hasExplicitDate = true
      hasExplicitTime = true
      working = working.replace(/明晚/, ' ')
    } else if (/明天|明日/.test(working)) {
      dueDate = makeDay(1)
      hasExplicitDate = true
      working = working.replace(/明天|明日/, ' ')
    } else if (/今晚/.test(working)) {
      dueDate = makeDay(0)
      dueDate.setHours(20, 0, 0, 0)
      hasExplicitDate = true
      hasExplicitTime = true
      working = working.replace(/今晚/, ' ')
    } else if (/今天|今日/.test(working)) {
      dueDate = makeDay(0)
      hasExplicitDate = true
      working = working.replace(/今天|今日/, ' ')
    } else if (weekMatch) {
      const prefix = weekMatch[1]
      const targetDow = WEEKDAY_MAP[weekMatch[2]]
      const currentDow = baseNow.getDay()
      // Convert Sunday=0 to Monday-based 1..7 for natural Chinese week semantics
      const curMon = currentDow === 0 ? 7 : currentDow
      const tgtMon = targetDow === 0 ? 7 : targetDow
      let delta = tgtMon - curMon
      if (prefix === '下周' || prefix === '下星期') {
        delta += 7
      } else if (prefix === '周' || prefix === '星期') {
        if (delta <= 0) delta += 7
      }
      dueDate = makeDay(delta)
      hasExplicitDate = true
      working = working.replace(weekMatch[0], ' ')
    }
  }

  // 6. Time of day: 下午3点半 / 晚上8点15分 / 15:30 / 上午10点
  const timeMatch = working.match(
    /(凌晨|早上|早|上午|中午|下午|晚上|傍晚|晚)?\s*(\d{1,2}|[一二两三四五六七八九十]{1,2})\s*(?:[:：](\d{2})|点(?:(半)|(\d{1,2}|[一二三四五六七八九十]{1,2})分?)?)/
  )
  if (timeMatch) {
    const period = timeMatch[1] || ''
    let hour = parseCnOrAsciiNumber(timeMatch[2])
    let minute = 0
    if (timeMatch[3]) minute = Number(timeMatch[3])
    else if (timeMatch[4]) minute = 30
    else if (timeMatch[5]) minute = parseCnOrAsciiNumber(timeMatch[5])

    if (Number.isFinite(hour) && hour >= 0 && hour <= 23 && Number.isFinite(minute) && minute >= 0 && minute <= 59) {
      if ((period === '下午' || period === '晚上' || period === '傍晚' || period === '晚') && hour >= 1 && hour <= 11) {
        hour += 12
      } else if (period === '中午' && hour >= 1 && hour <= 5) {
        hour += 12
      }
      if (!dueDate) {
        dueDate = makeDay(0)
      }
      dueDate.setHours(hour, minute, 0, 0)
      hasExplicitTime = true
      working = working.replace(timeMatch[0], ' ')
    }
  }

  // 6.5 Ensure recurring tasks always have an upcoming dueAt (server requires dueAt when recurrence != none).
  if (recurrence && recurrence !== 'none') {
    if (!dueDate) {
      if (repeatRule && (repeatRule.frequency === 'minutely' || repeatRule.frequency === 'hourly')) {
        const stepMs = repeatRule.interval * (repeatRule.frequency === 'minutely' ? 60_000 : 3_600_000)
        const d = new Date(now + stepMs)
        d.setSeconds(0, 0)
        dueDate = d
      } else {
        dueDate = makeDay(0)
      }
    }
    if (!hasExplicitDate && dueDate.getTime() <= now) {
      const rolled = nextTaskOccurrence(dueDate.getTime(), recurrence, repeatRule ?? null, dueDate.getTime(), now, 1)
      if (rolled != null) {
        dueDate = new Date(rolled)
      }
    }
  }

  // 7. Reminder phrases: 提前30分钟提醒 / 提前半小时提醒 / 提醒我
  const remindOffsetMatch = working.match(/提前\s*(\d+|半|[一二两三四五六七八九十]+)\s*个?(分钟|分|小时|天)\s*提醒(?:我)?/)
  if (remindOffsetMatch) {
    const n = remindOffsetMatch[1] === '半' ? 0.5 : parseCnOrAsciiNumber(remindOffsetMatch[1])
    const unit = remindOffsetMatch[2]
    if (Number.isFinite(n) && n > 0) {
      reminderOffsetMs =
        unit === '天' ? n * 86_400_000 : unit === '小时' ? n * 3_600_000 : n * 60_000
      working = working.replace(remindOffsetMatch[0], ' ')
    }
  } else if (/提醒我|记得提醒/.test(working)) {
    wantsReminderAtDue = true
    working = working.replace(/提醒我|记得提醒/g, ' ')
  }

  // Clean stray punctuation & whitespace from title
  const cleanedTitle = working
    .replace(/^[，,、。；;：:\s前]+/, '')
    .replace(/[，,、。；;：:\s]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()

  const title = cleanedTitle || original
  const dueAt = dueDate ? dueDate.getTime() : null
  const reminderTimes: number[] | undefined =
    dueAt != null
      ? reminderOffsetMs != null
        ? [dueAt - reminderOffsetMs]
        : wantsReminderAtDue
        ? [dueAt]
        : undefined
      : undefined

  const result: TaskParseResult = {
    title,
    ...(projectId !== undefined ? { projectId } : {}),
    ...(priority ? { priority } : {}),
    ...(dueAt != null ? { dueAt } : {}),
    ...(reminderTimes?.length ? { reminderTimes } : {}),
    ...(recurrence ? { recurrence } : {}),
    ...(repeatRule ? { repeatRule } : {}),
    source: 'local'
  }
  const summary = buildTaskParseSummary(result, now, req.projects)
  if (summary) result.summary = summary
  return result
}
