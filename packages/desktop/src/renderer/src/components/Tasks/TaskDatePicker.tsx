import { taskScheduleBounds } from '@chopchop/shared'
import type { TaskDraft } from './TaskEditorDialog'
import TaskDateTimePicker from '../common/DateTimePicker'

function toLocalDateStr(at: number): string {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function formatCompactDateTime(value: string): string {
  const [datePart, timePart = ''] = value.split('T')
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart)
  if (!match) return value.replace('T', ' ')
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3])
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const target = new Date(year, month - 1, day).getTime()
  const diffDays = Math.round((target - today) / 86400000)
  const dateText = diffDays === 0 ? '今天' : diffDays === 1 ? '明天' : diffDays === -1 ? '昨天'
    : year === now.getFullYear() ? `${month}月${day}日` : `${year}/${month}/${day}`
  return timePart ? `${dateText} ${timePart}` : dateText
}

export default function TaskDatePicker({ draft, busy, onChange }: { draft: TaskDraft; busy: boolean; onChange: (draft: TaskDraft) => void }) {
  const now = Date.now()
  const quickDuePresets = [
    { id: 'today', label: '今天', date: toLocalDateStr(taskScheduleBounds('today', now)[0]) },
    { id: 'tomorrow', label: '明天', date: toLocalDateStr(taskScheduleBounds('tomorrow', now)[0]) },
    { id: 'nextWeek', label: '下周', date: toLocalDateStr(taskScheduleBounds('nextWeek', now)[0]) }
  ] as const

  const applyQuickDue = (date: string) => {
    if (draft.dueDate === date) {
      onChange({ ...draft, dueDate: '', recurrence: 'none', repeatRule: null, remind: 'none', reminderOffsets: [], reminderTimes: [] })
      return
    }
    onChange({ ...draft, dueDate: date, dueTime: draft.dueTime || '09:00' })
  }

  return <div className="tasks-schedule-inline" role="group" aria-label="时间安排">
    <div className="tasks-quick-pills" role="group" aria-label="快捷截止日期">
      {quickDuePresets.map(preset => (
        <button key={preset.id} type="button" className="tasks-inline-option" data-tone="time" disabled={busy}
          aria-pressed={draft.dueDate === preset.date}
          onClick={() => applyQuickDue(preset.date)}>{preset.label}</button>
      ))}
    </div>
    <span className="tasks-inline-sep" aria-hidden="true" />
    <div className="tasks-schedule-range">
      <TaskDateTimePicker label="任务开始时间" triggerLabel={draft.startDate ? '开始' : undefined} placeholder="开始" formatValue={formatCompactDateTime} disabled={busy} value={draft.startDate ? `${draft.startDate}T${draft.startTime}` : ''} onChange={value => {
        const [startDate, startTime = draft.startTime] = value.split('T')
        onChange({ ...draft, startDate, startTime })
      }} />
      <span className="tasks-range-dash" aria-hidden="true">–</span>
      <TaskDateTimePicker label="任务截止时间" triggerLabel={draft.dueDate ? '截止' : undefined} placeholder="截止" formatValue={formatCompactDateTime} disabled={busy} value={draft.dueDate ? `${draft.dueDate}T${draft.dueTime}` : ''} onChange={value => {
        const [dueDate, dueTime = draft.dueTime] = value.split('T')
        onChange({ ...draft, dueDate, dueTime, ...(dueDate ? {} : { recurrence: 'none' as const, repeatRule: null, remind: 'none' as const, reminderOffsets: [], reminderTimes: [] }) })
      }} />
    </div>
  </div>
}
