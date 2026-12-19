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
    const recLabels: Partial<Record<TaskRecurrence, string>> = {
      daily: '每天',
      weekdays: '工作日',
      weekly: '每周',
      monthly: '每月',
      yearly: '每年'
    }
    if (recLabels[result.recurrence]) parts.push(recLabels[result.recurrence]!)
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
  let projectId: string | null | undefined
  let dueDate: Date | null = null
  let hasExplicitTime = false
  let reminderOffsetMs: number | null = null
  let wantsReminderAtDue = false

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

  // 3. Recurrence
  const recPatterns: [RegExp, TaskRecurrence][] = [
    [/每个?工作日/g, 'weekdays'],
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
      if (!hasExplicitTime) dueDate.setHours(9, 0, 0, 0)
      working = working.replace(relMatch[0], ' ')
    }
  }

  // 5. Explicit calendar date (if not already set by relative duration)
  const baseNow = new Date(now)
  const makeDay = (offsetDays: number) => {
    const d = new Date(baseNow.getFullYear(), baseNow.getMonth(), baseNow.getDate() + offsetDays, 9, 0, 0, 0)
    return d
  }

  if (!dueDate) {
    const isoMatch = working.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/)
    const cnDateMatch = working.match(/(\d{1,2})月(\d{1,2})[日号]/)
    const weekMatch = working.match(/(下周|下星期|本周|这周|周|星期)([一二三四五六日天])/)

    if (isoMatch) {
      dueDate = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]), 9, 0, 0, 0)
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
      working = working.replace(cnDateMatch[0], ' ')
    } else if (/大后天/.test(working)) {
      dueDate = makeDay(3)
      working = working.replace(/大后天/, ' ')
    } else if (/后天/.test(working)) {
      dueDate = makeDay(2)
      working = working.replace(/后天/, ' ')
    } else if (/明早/.test(working)) {
      dueDate = makeDay(1)
      dueDate.setHours(9, 0, 0, 0)
      hasExplicitTime = true
      working = working.replace(/明早/, ' ')
    } else if (/明晚/.test(working)) {
      dueDate = makeDay(1)
      dueDate.setHours(20, 0, 0, 0)
      hasExplicitTime = true
      working = working.replace(/明晚/, ' ')
    } else if (/明天|明日/.test(working)) {
      dueDate = makeDay(1)
      working = working.replace(/明天|明日/, ' ')
    } else if (/今晚/.test(working)) {
      dueDate = makeDay(0)
      dueDate.setHours(20, 0, 0, 0)
      hasExplicitTime = true
      working = working.replace(/今晚/, ' ')
    } else if (/今天|今日/.test(working)) {
      dueDate = makeDay(0)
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
    source: 'local'
  }
  const summary = buildTaskParseSummary(result, now, req.projects)
  if (summary) result.summary = summary
  return result
}
