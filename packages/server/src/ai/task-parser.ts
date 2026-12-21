import {
  buildTaskParseSummary,
  parseTaskLocally,
  TASK_RECURRENCES,
  type TaskParseRequest,
  type TaskParseResult,
  type TaskPriority,
  type TaskRecurrence
} from '@chopchop/shared'
import type { ServerConfig } from '../config.js'

const VALID_PRIORITIES = new Set<TaskPriority>(['high', 'medium', 'low'])
const VALID_RECURRENCES = new Set<TaskRecurrence>(TASK_RECURRENCES.filter(r => r !== 'custom'))

function formatOffset(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-'
  const abs = Math.abs(offsetMinutes)
  const hh = String(Math.floor(abs / 60)).padStart(2, '0')
  const mm = String(abs % 60).padStart(2, '0')
  return `${sign}${hh}:${mm}`
}

function formatLocalNow(nowMs: number, offsetMinutes: number): string {
  const shifted = new Date(nowMs + offsetMinutes * 60_000)
  const y = shifted.getUTCFullYear()
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0')
  const d = String(shifted.getUTCDate()).padStart(2, '0')
  const hh = String(shifted.getUTCHours()).padStart(2, '0')
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0')
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const wd = weekdays[shifted.getUTCDay()]
  return `${y}-${m}-${d}T${hh}:${mm}:00${formatOffset(offsetMinutes)} (${wd})`
}

function parseIsoTimestamp(raw: unknown): number | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const ts = Date.parse(raw.trim())
  return Number.isFinite(ts) ? ts : null
}

interface LlmRawResponse {
  title?: unknown
  note?: unknown
  projectId?: unknown
  priority?: unknown
  startAtIso?: unknown
  dueAtIso?: unknown
  reminderOffsetMinutes?: unknown
  remindAtDue?: unknown
  recurrence?: unknown
  checklist?: unknown
}

export async function parseTaskWithAi(
  config: Pick<ServerConfig, 'aiApiKey' | 'aiBaseUrl' | 'aiModel' | 'aiTimeoutMs'>,
  req: TaskParseRequest
): Promise<TaskParseResult> {
  const text = (req.text || '').trim()
  if (!text) return { title: '', source: 'local' }

  const now = typeof req.now === 'number' && Number.isFinite(req.now) ? req.now : Date.now()
  const offsetMinutes =
    typeof req.timezoneOffsetMinutes === 'number' && Number.isFinite(req.timezoneOffsetMinutes)
      ? Math.max(-720, Math.min(840, Math.round(req.timezoneOffsetMinutes)))
      : 480

  if (!config.aiApiKey) {
    return parseTaskLocally({ ...req, text, now, timezoneOffsetMinutes: offsetMinutes })
  }

  const projects = req.projects ?? []
  const projectListText =
    projects.length > 0
      ? projects.map(p => `- id: "${p.id}", name: "${p.name}"`).join('\n')
      : '(无可用清单)'

  const systemPrompt = `你是 ChopChop 待办助手的自然语言任务解析引擎。请将用户输入的自然语言待办拆解为严格 JSON 对象，不要输出任何额外说明或 Markdown 代码块。

当前本地时间：${formatLocalNow(now, offsetMinutes)}
用户现有清单：
${projectListText}

返回 JSON 字段说明：
- title (string, 必填): 提炼后的简洁任务标题，去掉时间/优先级/提醒/清单等修饰词。
- note (string, 可选): 仅在用户提供了额外背景说明时填写，否则省略。
- projectId (string | null, 可选): 仅当用户输入明确提到或高度匹配上述清单之一时返回对应的 id，否则省略或 null。
- priority ("high" | "medium" | "low", 可选): 仅当用户表达了紧急/重要/高优或低优/不急时返回，否则省略。
- startAtIso (string | null, 可选): 带时区偏移的 ISO 8601 时间（如 2026-12-20T09:00:00${formatOffset(offsetMinutes)}），仅当明确提到时间段/开始时间时填写。
- dueAtIso (string | null, 可选): 带时区偏移的 ISO 8601 截止时间。如果用户只说了日期没说具体几点，默认设为 09:00:00；如果没提任何时间，返回 null。
- remindAtDue (boolean, 可选): 用户明确说“提醒我”但未指定提前多久时设为 true。
- reminderOffsetMinutes (number | null, 可选): 用户说“提前 X 分钟/小时提醒”时换算为分钟数（正整数），否则 null。
- recurrence ("none" | "daily" | "weekdays" | "weekly" | "monthly" | "yearly", 可选): 仅当用户明确提到重复周期时返回。
- checklist (string[], 可选): 仅当用户一句话里明显包含多个待办子步骤（如“顺便准备合同和发票”“包括 A、B、C”）时拆分为 2-10 条简短子任务，否则省略。`

  try {
    const response = await fetch(`${config.aiBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.aiApiKey}`
      },
      body: JSON.stringify({
        model: config.aiModel,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: text }
        ]
      }),
      signal: AbortSignal.timeout(config.aiTimeoutMs)
    })

    if (!response.ok) {
      return parseTaskLocally({ ...req, text, now, timezoneOffsetMinutes: offsetMinutes })
    }

    const payload = (await response.json()) as {
      choices?: { message?: { content?: string | null } }[]
    }
    const content = payload.choices?.[0]?.message?.content?.trim()
    if (!content) {
      return parseTaskLocally({ ...req, text, now, timezoneOffsetMinutes: offsetMinutes })
    }

    const jsonStr = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
    const raw = JSON.parse(jsonStr) as LlmRawResponse

    const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 200) : text
    const note = typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim() : undefined
    const projectId =
      typeof raw.projectId === 'string' && projects.some(p => p.id === raw.projectId)
        ? raw.projectId
        : undefined
    const priority =
      typeof raw.priority === 'string' && VALID_PRIORITIES.has(raw.priority as TaskPriority)
        ? (raw.priority as TaskPriority)
        : undefined
    const recurrence =
      typeof raw.recurrence === 'string' && VALID_RECURRENCES.has(raw.recurrence as TaskRecurrence)
        ? (raw.recurrence as TaskRecurrence)
        : undefined
    let startAt = parseIsoTimestamp(raw.startAtIso)
    let dueAt = parseIsoTimestamp(raw.dueAtIso)
    if (recurrence && recurrence !== 'none' && dueAt == null) {
      const localFallback = parseTaskLocally({ ...req, text, now, timezoneOffsetMinutes: offsetMinutes })
      dueAt = localFallback.dueAt ?? now + 3_600_000
    }
    if (startAt != null && dueAt != null && startAt > dueAt) {
      startAt = null
    }

    let reminderTimes: number[] | undefined
    if (dueAt != null) {
      const offsetMin =
        typeof raw.reminderOffsetMinutes === 'number' && Number.isFinite(raw.reminderOffsetMinutes) && raw.reminderOffsetMinutes >= 0
          ? Math.min(43_200, Math.round(raw.reminderOffsetMinutes))
          : null
      if (offsetMin !== null) {
        reminderTimes = [dueAt - offsetMin * 60_000]
      } else if (raw.remindAtDue === true) {
        reminderTimes = [dueAt]
      }
    }

    const checklist = Array.isArray(raw.checklist)
      ? raw.checklist
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .slice(0, 20)
          .map(item => ({ title: item.trim().slice(0, 120) }))
      : undefined

    const result: TaskParseResult = {
      title,
      ...(note ? { note } : {}),
      ...(projectId ? { projectId } : {}),
      ...(priority ? { priority } : {}),
      ...(startAt != null ? { startAt } : {}),
      ...(dueAt != null ? { dueAt } : {}),
      ...(reminderTimes?.length ? { reminderTimes } : {}),
      ...(recurrence && recurrence !== 'none' ? { recurrence } : {}),
      ...(checklist?.length ? { checklist } : {}),
      source: 'llm'
    }
    const summary = buildTaskParseSummary(result, now, projects)
    if (summary) result.summary = summary
    return result
  } catch {
    return parseTaskLocally({ ...req, text, now, timezoneOffsetMinutes: offsetMinutes })
  }
}
