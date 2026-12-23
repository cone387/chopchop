import DateTimePicker from '../common/DateTimePicker'
import ThemedSelect from '../common/ThemedSelect'
import { useState } from 'react'
import {
  formatLunarDay,
  lunarDateAt,
  nextTaskOccurrence,
  repeatDescription,
  repeatRuleFor,
  type RepeatFrequency,
  type TaskRecurrence,
  type TaskRepeatRule
} from '@chopchop/shared'
import type { TaskDraft } from './TaskEditorDialog'
import { draftDueAt, draftReminderTimes } from './taskDraftScheduling'

const SCHEDULED_UNITS: { id: RepeatFrequency; label: string }[] = [
  { id: 'minutely', label: '分钟' },
  { id: 'hourly', label: '小时' },
  { id: 'daily', label: '天' },
  { id: 'weekly', label: '周' },
  { id: 'monthly', label: '月' },
  { id: 'yearly', label: '年' },
  { id: 'lunarMonthly', label: '农历月' },
  { id: 'lunarYearly', label: '农历年' }
]
const COMPLETED_UNITS: { id: RepeatFrequency; label: string }[] = [
  { id: 'minutely', label: '分钟' },
  { id: 'hourly', label: '小时' },
  { id: 'daily', label: '天' },
  { id: 'weekly', label: '周' },
  { id: 'monthly', label: '月' }
]
const SPECIAL_REPEAT_PRESETS: { id: TaskRecurrence; label: string }[] = [
  { id: 'monthly', label: '每月' },
  { id: 'yearly', label: '每年' },
  { id: 'legalWorkdays', label: '法定工作日' },
  { id: 'legalHolidays', label: '法定节假日' },
  { id: 'weekends', label: '每周末' },
  { id: 'lunarMonthly', label: '农历每月' },
  { id: 'lunarYearly', label: '农历每年' },
  { id: 'ebbinghaus', label: '艾宾浩斯' }
]
const REMIND_PRESETS = [
  { label: '准时', offset: 0 },
  { label: '提前 5 分钟', offset: 300000 },
  { label: '提前 30 分钟', offset: 1800000 },
  { label: '提前 1 小时', offset: 3600000 },
  { label: '提前 1 天', offset: 86400000 }
]
const RELATIVE_UNITS = [
  { id: 'minute', label: '分钟', ms: 60000, max: 1440 },
  { id: 'hour', label: '小时', ms: 3600000, max: 168 },
  { id: 'day', label: '天', ms: 86400000, max: 365 },
  { id: 'week', label: '周', ms: 604800000, max: 52 }
] as const
const WEEKDAYS = [
  { id: 1, label: '一' },
  { id: 2, label: '二' },
  { id: 3, label: '三' },
  { id: 4, label: '四' },
  { id: 5, label: '五' },
  { id: 6, label: '六' },
  { id: 0, label: '日' }
]
const ORDINALS = [
  { value: 1, label: '第1个' },
  { value: 2, label: '第2个' },
  { value: 3, label: '第3个' },
  { value: 4, label: '第4个' },
  { value: 5, label: '第5个' },
  { value: -1, label: '最后一个' }
]

const localDate = (at: number) => {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function MonthDaysGrid({ days, onChange }: { days: number[]; onChange(days: number[]): void }) {
  return (
    <div className="tasks-month-days">
      <div className="tasks-repeat-weekdays" role="group" aria-label="每月重复日期">
        {[...Array.from({ length: 31 }, (_, i) => i + 1), -1].map(day => (
          <button
            type="button"
            data-menu-keep-open
            key={day}
            aria-label={day === -1 ? '月末' : `${day} 日`}
            aria-pressed={days.includes(day)}
            onClick={() => {
              const next = days.includes(day) ? days.filter(d => d !== day) : [...days, day]
              if (next.length > 0) onChange(next)
            }}
          >
            {day === -1 ? '月末' : day}
          </button>
        ))}
      </div>
      <small>可多选；短月自动按月末执行。</small>
    </div>
  )
}

function MultiDateCalendar({
  selected,
  minDate,
  onChange
}: {
  selected: string[]
  minDate: string
  onChange(dates: string[]): void
}) {
  const init = selected[0] ?? minDate
  const [initY, initM] = init.split('-').map(Number)
  const [viewYear, setViewYear] = useState(initY || new Date().getFullYear())
  const [viewMonth, setViewMonth] = useState((initM || new Date().getMonth() + 1) - 1)

  const firstDay = new Date(viewYear, viewMonth, 1)
  const startOffset = (firstDay.getDay() + 6) % 7 // Monday first
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
  const cells: (number | null)[] = [
    ...Array.from({ length: startOffset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1)
  ]

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1)
    setViewYear(d.getFullYear())
    setViewMonth(d.getMonth())
  }

  const toggleDate = (day: number) => {
    const str = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const next = selected.includes(str) ? selected.filter(d => d !== str) : [...selected, str].sort()
    onChange(next)
  }

  return (
    <div className="tasks-multidate-picker">
      <div className="tasks-multidate-head">
        <button type="button" aria-label="上个月" onClick={() => shiftMonth(-1)}>‹</button>
        <span>{viewYear} 年 {viewMonth + 1} 月</span>
        <button type="button" aria-label="下个月" onClick={() => shiftMonth(1)}>›</button>
      </div>
      <div className="tasks-multidate-grid tasks-multidate-weekdays" aria-hidden="true">
        {['一', '二', '三', '四', '五', '六', '日'].map(w => <span key={w}>{w}</span>)}
      </div>
      <div className="tasks-multidate-grid" role="group" aria-label="选择重复日期">
        {cells.map((day, idx) => {
          if (day === null) return <span key={`empty-${idx}`} />
          const str = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
          const disabled = Boolean(minDate && str < minDate)
          const active = selected.includes(str)
          return (
            <button
              key={str}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => toggleDate(day)}
            >
              {day}
            </button>
          )
        })}
      </div>
      {selected.length > 0 && (
        <div className="tasks-multidate-chips">
          {selected.map(d => (
            <span key={d} className="tasks-multidate-chip">
              {d.slice(5).replace('-', '/')}
              <button type="button" aria-label={`移除 ${d}`} onClick={() => onChange(selected.filter(item => item !== d))}>×</button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

export default function TaskScheduleSettings({
  section,
  draft,
  busy,
  onChange
}: {
  section: 'reminder' | 'repeat'
  draft: TaskDraft
  busy: boolean
  onChange(draft: TaskDraft): void
  inlineCustom?: boolean
}) {
  const [customReminder, setCustomReminder] = useState('')
  const [relAmount, setRelAmount] = useState(15)
  const [relUnit, setRelUnit] = useState<(typeof RELATIVE_UNITS)[number]['id']>('minute')
  const [reminderError, setReminderError] = useState('')

  const due = draftDueAt(draft)
  const dueDateObj = due !== null ? new Date(due) : new Date()
  const reminders = draftReminderTimes(draft)

  const resolvedRule: TaskRepeatRule =
    draft.recurrence === 'custom' && draft.repeatRule
      ? draft.repeatRule
      : (repeatRuleFor(draft.recurrence === 'none' ? 'daily' : draft.recurrence, draft.repeatRule) ?? {
          frequency: 'daily',
          interval: 1,
          basis: 'scheduled'
        })

  const lunar = due !== null && Number.isFinite(due) ? lunarDateAt(due) : { month: 1, day: 1 }

  const setCustomRule = (nextRule: TaskRepeatRule) => {
    onChange({
      ...draft,
      recurrence: 'custom',
      recurrenceIndex: 1,
      recurrenceAnchorAt: due,
      repeatRule: nextRule
    })
  }

  const changeRule = (patch: Partial<TaskRepeatRule>) => {
    setCustomRule({ ...resolvedRule, ...patch })
  }

  const setReminders = (times: number[]) => {
    onChange({
      ...draft,
      remind: 'none',
      reminderOffsets: due === null ? [] : times.map(at => due - at),
      reminderTimes: due === null ? times : []
    })
    setReminderError('')
  }

  const addReminder = (at: number) => {
    if (!Number.isFinite(at)) { setReminderError('请选择有效的提醒时间。'); return }
    if (reminders.includes(at)) { setReminderError('这个提醒时间已添加。'); return }
    if (reminders.length >= 5) { setReminderError('最多设置 5 个提醒。'); return }
    setReminders([...reminders, at])
    setCustomReminder('')
  }

  const relUnitSpec = RELATIVE_UNITS.find(u => u.id === relUnit) ?? RELATIVE_UNITS[0]
  const relPreviewAt = due !== null && Number.isFinite(relAmount) && relAmount >= 1 ? due - relAmount * relUnitSpec.ms : null

  const activeRepeatTab: 'scheduled' | 'completed' | 'dates' =
    resolvedRule.frequency === 'dates'
      ? 'dates'
      : resolvedRule.basis === 'completed'
        ? 'completed'
        : 'scheduled'

  const switchRepeatTab = (tab: 'scheduled' | 'completed' | 'dates') => {
    if (tab === 'dates') {
      const initial = resolvedRule.selectedDates?.length ? resolvedRule.selectedDates : (draft.dueDate ? [draft.dueDate] : [localDate(Date.now())])
      setCustomRule({ frequency: 'dates', interval: 1, basis: 'scheduled', selectedDates: initial })
      return
    }
    if (tab === 'completed') {
      const freq = COMPLETED_UNITS.some(u => u.id === resolvedRule.frequency) ? resolvedRule.frequency : 'daily'
      setCustomRule({
        frequency: freq,
        interval: resolvedRule.interval || 1,
        basis: 'completed',
        ...(resolvedRule.skipHolidays ? { skipHolidays: true } : {}),
        ...(freq !== 'weekly' && resolvedRule.skipWeekends ? { skipWeekends: true } : {}),
        ...(resolvedRule.until !== undefined ? { until: resolvedRule.until } : {}),
        ...(resolvedRule.count !== undefined ? { count: resolvedRule.count } : {})
      })
      return
    }
    const freq = SCHEDULED_UNITS.some(u => u.id === resolvedRule.frequency) ? resolvedRule.frequency : 'daily'
    setCustomRule({
      ...resolvedRule,
      frequency: freq,
      interval: resolvedRule.interval || 1,
      basis: 'scheduled',
      selectedDates: undefined
    })
  }

  const switchFrequency = (frequency: RepeatFrequency) => {
    const base: TaskRepeatRule = {
      frequency,
      interval: resolvedRule.interval || 1,
      basis: activeRepeatTab === 'completed' ? 'completed' : 'scheduled',
      ...(resolvedRule.until !== undefined ? { until: resolvedRule.until } : {}),
      ...(resolvedRule.count !== undefined ? { count: resolvedRule.count } : {})
    }
    if (base.basis === 'scheduled') {
      if (frequency === 'weekly') base.weekdays = [dueDateObj.getDay()]
      else if (frequency === 'monthly') { base.monthlyMode = 'date'; base.monthDays = [dueDateObj.getDate()] }
      else if (frequency === 'yearly') { base.yearlyMode = 'date'; base.yearlyMonth = dueDateObj.getMonth() + 1; base.monthDays = [dueDateObj.getDate()] }
      else if (frequency === 'lunarMonthly') { base.lunarDay = lunar.day }
      else if (frequency === 'lunarYearly') { base.lunarMonth = lunar.month; base.lunarDay = lunar.day }
    }
    setCustomRule(base)
  }

  const defaultNth = {
    ordinal: Math.min(5, Math.ceil(dueDateObj.getDate() / 7)),
    weekday: dueDateObj.getDay()
  }

  let preview = '', ruleError = ''
  if (draft.recurrence !== 'none' && due !== null) {
    try {
      preview = repeatDescription(draft.recurrence, draft.repeatRule)
      const next = nextTaskOccurrence(
        due,
        draft.recurrence,
        draft.repeatRule ?? null,
        due !== draft.originalDueAt ? due : draft.recurrenceAnchorAt ?? due,
        repeatRuleFor(draft.recurrence, draft.repeatRule)?.basis === 'completed' ? Date.now() : due,
        draft.recurrenceIndex ?? 1
      )
      preview += next === null
        ? ' · 无后续周期'
        : ` · 下次 ${new Date(next).toLocaleString('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
    } catch (error) {
      ruleError = (error as Error).message
    }
  }

  return (
    <fieldset className="tasks-schedule-settings" disabled={busy}>
      <legend className="sr-only">{section === 'reminder' ? '自定义提醒' : '自定义重复'}</legend>
      {section === 'reminder' ? (
        <>
          <div className="tasks-schedule-heading">
            <span>已设提醒 <small>{reminders.length}/5</small></span>
            {reminders.length > 0 && <button type="button" data-menu-keep-open onClick={() => setReminders([])}>清空全部</button>}
          </div>
          {reminders.length > 0 && (
            <ul className="tasks-reminder-list">
              {reminders.map(at => (
                <li key={at}>
                  <span>{new Date(at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                  <button type="button" data-menu-keep-open aria-label={`移除提醒 ${new Date(at).toLocaleString('zh-CN')}`} onClick={() => setReminders(reminders.filter(t => t !== at))}>×</button>
                </li>
              ))}
            </ul>
          )}

          {due !== null && (
            <div className="tasks-schedule-block">
              <span className="tasks-schedule-block-label">快捷添加</span>
              <div className="tasks-schedule-chip-row">
                {REMIND_PRESETS.map(p => {
                  const target = due - p.offset
                  const exists = reminders.includes(target)
                  return (
                    <button
                      key={p.offset}
                      type="button"
                      className="tasks-inline-option"
                      data-tone="reminder"
                      aria-pressed={exists}
                      disabled={!exists && reminders.length >= 5}
                      onClick={() => exists ? setReminders(reminders.filter(t => t !== target)) : addReminder(target)}
                    >
                      {p.label}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div className="tasks-schedule-block">
            <span className="tasks-schedule-block-label">按相对时间提前</span>
            <div className="tasks-relative-reminder">
              <span>提前</span>
              <input
                type="number"
                aria-label="提前数值"
                min={1}
                max={relUnitSpec.max}
                disabled={due === null || reminders.length >= 5}
                value={relAmount}
                onChange={e => setRelAmount(Math.max(1, Math.min(relUnitSpec.max, Number(e.target.value) || 1)))}
              />
              <ThemedSelect
                size="sm"
                ariaLabel="提前单位"
                disabled={due === null || reminders.length >= 5}
                value={relUnit}
                options={RELATIVE_UNITS.map(u => ({ value: u.id, label: u.label }))}
                onChange={val => setRelUnit(val as (typeof RELATIVE_UNITS)[number]['id'])}
              />
              <button
                type="button"
                data-menu-keep-open
                disabled={relPreviewAt === null || reminders.length >= 5}
                onClick={() => relPreviewAt !== null && addReminder(relPreviewAt)}
              >
                添加
              </button>
            </div>
            {relPreviewAt !== null && (
              <small className="tasks-schedule-subhint">
                将提醒于 {new Date(relPreviewAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </small>
            )}
          </div>

          <div className="tasks-schedule-block">
            <span className="tasks-schedule-block-label">指定具体时间</span>
            <div className="tasks-custom-reminder">
              <DateTimePicker label="自定义提醒时间" value={customReminder} disabled={busy || reminders.length >= 5} onChange={setCustomReminder} />
              <button type="button" data-menu-keep-open disabled={!customReminder || reminders.length >= 5} onClick={() => addReminder(new Date(customReminder).getTime())}>添加</button>
            </div>
          </div>

          {reminderError && <p className="tasks-schedule-error" role="alert">{reminderError}</p>}
          <p className="tasks-schedule-hint">
            {due === null ? '未设置截止日期时，可直接指定具体提醒时间。' : '修改截止时间时，相对提醒会自动同步平移。'}最多可添加 5 个提醒。
          </p>
        </>
      ) : (
        <>
          {due === null && <p className="tasks-schedule-hint">请先设置截止时间，再配置重复规则。</p>}

          <div className="tasks-schedule-block">
            <span className="tasks-schedule-block-label">常用快捷规则</span>
            <div className="tasks-schedule-chip-row">
              {SPECIAL_REPEAT_PRESETS.map(preset => (
                <button
                  key={preset.id}
                  type="button"
                  className="tasks-inline-option"
                  data-tone="repeat"
                  disabled={due === null}
                  aria-pressed={draft.recurrence === preset.id}
                  onClick={() => {
                    const keepExpire = draft.repeatRule?.missPolicy === 'expire'
                    const nextRule = keepExpire ? repeatRuleFor(preset.id, { frequency: 'daily', interval: 1, basis: 'scheduled', missPolicy: 'expire' }) : null
                    onChange({ ...draft, recurrence: preset.id, recurrenceIndex: 1, recurrenceAnchorAt: due, repeatRule: nextRule })
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="tasks-schedule-segment" role="tablist" aria-label="重复方式">
            {([
              { id: 'scheduled', label: '按到期日期' },
              { id: 'completed', label: '按完成日期' },
              { id: 'dates', label: '按自选日期' }
            ] as const).map(tab => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                disabled={due === null}
                aria-selected={draft.recurrence === 'custom' && activeRepeatTab === tab.id}
                onClick={() => switchRepeatTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {due !== null && draft.recurrence === 'custom' && activeRepeatTab === 'dates' && (
            <div className="tasks-repeat-custom">
              <MultiDateCalendar
                selected={resolvedRule.selectedDates ?? []}
                minDate={draft.dueDate}
                onChange={selectedDates => setCustomRule({ frequency: 'dates', interval: 1, basis: 'scheduled', selectedDates })}
              />
            </div>
          )}

          {due !== null && draft.recurrence === 'custom' && activeRepeatTab !== 'dates' && (
            <div className="tasks-repeat-custom">
              <div className="tasks-repeat-interval">
                <span>{activeRepeatTab === 'completed' ? '完成后每' : '每'}</span>
                <input
                  type="number"
                  aria-label="重复间隔"
                  min={1}
                  max={resolvedRule.frequency === 'minutely' ? 1440 : resolvedRule.frequency === 'hourly' ? 720 : 365}
                  value={resolvedRule.interval}
                  onChange={e => {
                    const max = resolvedRule.frequency === 'minutely' ? 1440 : resolvedRule.frequency === 'hourly' ? 720 : 365
                    changeRule({ interval: Math.max(1, Math.min(max, Number(e.target.value) || 1)) })
                  }}
                />
                <ThemedSelect
                  size="sm"
                  ariaLabel="重复频率"
                  value={resolvedRule.frequency}
                  options={(activeRepeatTab === 'completed' ? COMPLETED_UNITS : SCHEDULED_UNITS).map(u => ({ value: u.id, label: u.label }))}
                  onChange={val => switchFrequency(val as RepeatFrequency)}
                />
              </div>

              {/* Scheduled: Sub-day & Daily skip options */}
              {activeRepeatTab === 'scheduled' && (resolvedRule.frequency === 'daily' || resolvedRule.frequency === 'hourly' || resolvedRule.frequency === 'minutely') && (
                <div className="tasks-repeat-checks">
                  <label><input type="checkbox" checked={Boolean(resolvedRule.skipHolidays)} onChange={e => changeRule({ skipHolidays: e.target.checked || undefined })} />跳过法定节假日</label>
                  <label><input type="checkbox" checked={Boolean(resolvedRule.skipWeekends)} onChange={e => changeRule({ skipWeekends: e.target.checked || undefined })} />跳过双休日</label>
                </div>
              )}

              {/* Scheduled: Weekly weekday toggles + skip holidays */}
              {activeRepeatTab === 'scheduled' && resolvedRule.frequency === 'weekly' && (
                <>
                  <div className="tasks-repeat-weekdays" role="group" aria-label="每周重复日期">
                    {WEEKDAYS.map(w => {
                      const days = resolvedRule.weekdays ?? [dueDateObj.getDay()]
                      const active = days.includes(w.id)
                      return (
                        <button
                          type="button"
                          data-menu-keep-open
                          key={w.id}
                          aria-label={`周${w.label}`}
                          aria-pressed={active}
                          onClick={() => {
                            const next = active ? days.filter(d => d !== w.id) : [...days, w.id]
                            if (next.length > 0) changeRule({ weekdays: next })
                          }}
                        >
                          {w.label}
                        </button>
                      )
                    })}
                  </div>
                  <div className="tasks-repeat-checks">
                    <label><input type="checkbox" checked={Boolean(resolvedRule.skipHolidays)} onChange={e => changeRule({ skipHolidays: e.target.checked || undefined })} />跳过法定节假日</label>
                  </div>
                </>
              )}

              {/* Scheduled: Monthly 3 modes */}
              {activeRepeatTab === 'scheduled' && resolvedRule.frequency === 'monthly' && (
                <>
                  <div className="tasks-repeat-subtabs" role="tablist" aria-label="每月重复方式">
                    {([
                      { id: 'date', label: '按日期' },
                      { id: 'weekday', label: '按星期' },
                      { id: 'workday', label: '按工作日' }
                    ] as const).map(sub => (
                      <button
                        key={sub.id}
                        type="button"
                        role="tab"
                        aria-selected={(resolvedRule.monthlyMode ?? 'date') === sub.id}
                        onClick={() => changeRule({
                          monthlyMode: sub.id,
                          monthDays: sub.id === 'date' ? (resolvedRule.monthDays ?? [dueDateObj.getDate()]) : undefined,
                          nthWeekday: sub.id === 'weekday' ? (resolvedRule.nthWeekday ?? defaultNth) : undefined,
                          monthWorkday: sub.id === 'workday' ? (resolvedRule.monthWorkday ?? 'first') : undefined,
                          ...(sub.id === 'workday' ? { skipWeekends: undefined, skipHolidays: undefined } : {}),
                          ...(sub.id === 'weekday' ? { skipWeekends: undefined } : {})
                        })}
                      >
                        {sub.label}
                      </button>
                    ))}
                  </div>
                  {(resolvedRule.monthlyMode ?? 'date') === 'date' && (
                    <>
                      <MonthDaysGrid days={resolvedRule.monthDays ?? [dueDateObj.getDate()]} onChange={monthDays => changeRule({ monthDays })} />
                      <div className="tasks-repeat-checks">
                        <label><input type="checkbox" checked={Boolean(resolvedRule.skipHolidays)} onChange={e => changeRule({ skipHolidays: e.target.checked || undefined })} />跳过法定节假日</label>
                        <label><input type="checkbox" checked={Boolean(resolvedRule.skipWeekends)} onChange={e => changeRule({ skipWeekends: e.target.checked || undefined })} />跳过双休日</label>
                      </div>
                    </>
                  )}
                  {resolvedRule.monthlyMode === 'weekday' && (
                    <>
                      <div className="tasks-repeat-interval">
                        <span>每月</span>
                        <ThemedSelect
                          size="sm"
                          ariaLabel="每月第几个"
                          value={String((resolvedRule.nthWeekday ?? defaultNth).ordinal)}
                          options={ORDINALS.map(o => ({ value: String(o.value), label: o.label }))}
                          onChange={val => changeRule({ nthWeekday: { ...(resolvedRule.nthWeekday ?? defaultNth), ordinal: Number(val) } })}
                        />
                        <ThemedSelect
                          size="sm"
                          ariaLabel="星期几"
                          value={String((resolvedRule.nthWeekday ?? defaultNth).weekday)}
                          options={WEEKDAYS.map(w => ({ value: String(w.id), label: `周${w.label}` }))}
                          onChange={val => changeRule({ nthWeekday: { ...(resolvedRule.nthWeekday ?? defaultNth), weekday: Number(val) } })}
                        />
                      </div>
                      <div className="tasks-repeat-checks">
                        <label><input type="checkbox" checked={Boolean(resolvedRule.skipHolidays)} onChange={e => changeRule({ skipHolidays: e.target.checked || undefined })} />跳过法定节假日</label>
                      </div>
                    </>
                  )}
                  {resolvedRule.monthlyMode === 'workday' && (
                    <div className="tasks-schedule-choice">
                      <span>执行日</span>
                      <ThemedSelect
                        size="sm"
                        ariaLabel="每月工作日"
                        value={resolvedRule.monthWorkday ?? 'first'}
                        options={[
                          { value: 'first', label: '第一个工作日' },
                          { value: 'last', label: '最后一个工作日' }
                        ]}
                        onChange={val => changeRule({ monthWorkday: val as 'first' | 'last' })}
                      />
                    </div>
                  )}
                </>
              )}

              {/* Scheduled: Yearly 2 modes */}
              {activeRepeatTab === 'scheduled' && resolvedRule.frequency === 'yearly' && (
                <>
                  <div className="tasks-repeat-subtabs" role="tablist" aria-label="每年重复方式">
                    {([
                      { id: 'date', label: '按日期' },
                      { id: 'weekday', label: '按星期' }
                    ] as const).map(sub => (
                      <button
                        key={sub.id}
                        type="button"
                        role="tab"
                        aria-selected={(resolvedRule.yearlyMode ?? 'date') === sub.id}
                        onClick={() => changeRule({
                          yearlyMode: sub.id,
                          yearlyMonth: resolvedRule.yearlyMonth ?? (dueDateObj.getMonth() + 1),
                          monthDays: sub.id === 'date' ? (resolvedRule.monthDays ?? [dueDateObj.getDate()]) : undefined,
                          nthWeekday: sub.id === 'weekday' ? (resolvedRule.nthWeekday ?? defaultNth) : undefined,
                          ...(sub.id === 'date' ? { skipHolidays: undefined } : {})
                        })}
                      >
                        {sub.label}
                      </button>
                    ))}
                  </div>
                  {(resolvedRule.yearlyMode ?? 'date') === 'date' && (
                    <>
                      <div className="tasks-schedule-choice">
                        <span>月份</span>
                        <ThemedSelect
                          size="sm"
                          ariaLabel="每年月份"
                          value={String(resolvedRule.yearlyMonth ?? (dueDateObj.getMonth() + 1))}
                          options={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} 月` }))}
                          onChange={val => changeRule({ yearlyMonth: Number(val) })}
                        />
                      </div>
                      <MonthDaysGrid days={resolvedRule.monthDays ?? [dueDateObj.getDate()]} onChange={monthDays => changeRule({ monthDays })} />
                    </>
                  )}
                  {resolvedRule.yearlyMode === 'weekday' && (
                    <>
                      <div className="tasks-repeat-interval">
                        <ThemedSelect
                          size="sm"
                          ariaLabel="每年月份"
                          value={String(resolvedRule.yearlyMonth ?? (dueDateObj.getMonth() + 1))}
                          options={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `${i + 1}月` }))}
                          onChange={val => changeRule({ yearlyMonth: Number(val) })}
                        />
                        <ThemedSelect
                          size="sm"
                          ariaLabel="第几个"
                          value={String((resolvedRule.nthWeekday ?? defaultNth).ordinal)}
                          options={ORDINALS.map(o => ({ value: String(o.value), label: o.label }))}
                          onChange={val => changeRule({ nthWeekday: { ...(resolvedRule.nthWeekday ?? defaultNth), ordinal: Number(val) } })}
                        />
                        <ThemedSelect
                          size="sm"
                          ariaLabel="星期几"
                          value={String((resolvedRule.nthWeekday ?? defaultNth).weekday)}
                          options={WEEKDAYS.map(w => ({ value: String(w.id), label: `周${w.label}` }))}
                          onChange={val => changeRule({ nthWeekday: { ...(resolvedRule.nthWeekday ?? defaultNth), weekday: Number(val) } })}
                        />
                      </div>
                      <div className="tasks-repeat-checks">
                        <label><input type="checkbox" checked={Boolean(resolvedRule.skipHolidays)} onChange={e => changeRule({ skipHolidays: e.target.checked || undefined })} />跳过法定节假日</label>
                      </div>
                    </>
                  )}
                </>
              )}

              {/* Scheduled: Lunar Monthly / Yearly */}
              {activeRepeatTab === 'scheduled' && resolvedRule.frequency === 'lunarMonthly' && (
                <div className="tasks-month-days">
                  <div className="tasks-repeat-weekdays" role="group" aria-label="每月农历重复日期">
                    {Array.from({ length: 30 }, (_, i) => i + 1).map(day => {
                      const days = resolvedRule.lunarDays?.length ? resolvedRule.lunarDays : [resolvedRule.lunarDay ?? lunar.day]
                      const active = days.includes(day)
                      return (
                        <button
                          type="button"
                          data-menu-keep-open
                          key={day}
                          aria-label={`农历${formatLunarDay(day)}`}
                          aria-pressed={active}
                          onClick={() => {
                            const next = active ? days.filter(d => d !== day) : [...days, day].sort((a, b) => a - b)
                            if (next.length > 0) {
                              changeRule(next.length === 1 ? { lunarDay: next[0], lunarDays: undefined } : { lunarDay: undefined, lunarDays: next })
                            }
                          }}
                        >
                          {formatLunarDay(day)}
                        </button>
                      )
                    })}
                  </div>
                  <small>可多选（如初一、十五）；小月自动按廿九执行。</small>
                </div>
              )}
              {activeRepeatTab === 'scheduled' && resolvedRule.frequency === 'lunarYearly' && (
                <div className="tasks-repeat-interval">
                  <label>农历月<input type="number" aria-label="重复农历月" min={-12} max={12} value={resolvedRule.lunarMonth ?? lunar.month} onChange={e => changeRule({ lunarMonth: Number(e.target.value), lunarDay: resolvedRule.lunarDay ?? lunar.day })} /></label>
                  <label>农历日<input type="number" aria-label="重复农历日" min={1} max={30} value={resolvedRule.lunarDay ?? lunar.day} onChange={e => changeRule({ lunarMonth: resolvedRule.lunarMonth ?? lunar.month, lunarDay: Number(e.target.value) })} /></label>
                  <small>负数月份表示闰月</small>
                </div>
              )}

              {/* Skip policy (skip vs postpone) when skipping weekends/holidays on scheduled basis */}
              {activeRepeatTab === 'scheduled' && (resolvedRule.skipHolidays || resolvedRule.skipWeekends) && (
                <div className="tasks-schedule-choice">
                  <span>遇休息日</span>
                  <ThemedSelect
                    size="sm"
                    ariaLabel="遇休息日处理方式"
                    value={resolvedRule.skipPolicy ?? 'skip'}
                    options={[
                      { value: 'skip', label: '跳过该期' },
                      { value: 'postpone', label: '顺延到下一个工作日' }
                    ]}
                    onChange={val => changeRule({ skipPolicy: val === 'postpone' ? 'postpone' : undefined })}
                  />
                </div>
              )}

              {/* Completed basis skip options */}
              {activeRepeatTab === 'completed' && (
                <div className="tasks-repeat-checks">
                  <label><input type="checkbox" checked={Boolean(resolvedRule.skipHolidays)} onChange={e => changeRule({ skipHolidays: e.target.checked || undefined })} />跳过法定节假日</label>
                  {resolvedRule.frequency !== 'weekly' && (
                    <label><input type="checkbox" checked={Boolean(resolvedRule.skipWeekends)} onChange={e => changeRule({ skipWeekends: e.target.checked || undefined })} />跳过双休日</label>
                  )}
                </div>
              )}

              {/* End repeat condition */}
              <div className="tasks-schedule-choice">
                <span>结束重复</span>
                <ThemedSelect
                  size="sm"
                  ariaLabel="重复结束方式"
                  value={resolvedRule.count !== undefined ? 'count' : resolvedRule.until !== undefined ? 'until' : 'never'}
                  options={[
                    { value: 'never', label: '一直重复' },
                    { value: 'until', label: '按日期结束' },
                    { value: 'count', label: '按次数结束' }
                  ]}
                  onChange={val => changeRule({
                    count: val === 'count' ? 5 : undefined,
                    until: val === 'until' ? new Date(`${draft.dueDate || localDate(Date.now())}T23:59:59.999`).getTime() : undefined
                  })}
                />
              </div>
              {resolvedRule.until !== undefined && (
                <DateTimePicker
                  label="重复结束日期"
                  mode="date"
                  min={draft.dueDate}
                  allowClear={false}
                  disabled={busy}
                  value={Number.isFinite(resolvedRule.until) ? localDate(resolvedRule.until) : ''}
                  onChange={value => changeRule({ until: new Date(`${value}T23:59:59.999`).getTime() })}
                />
              )}
              {resolvedRule.count !== undefined && (
                <div className="tasks-repeat-interval">
                  <span>共重复</span>
                  <input type="number" aria-label="重复总次数" min={1} max={10000} value={resolvedRule.count} onChange={e => changeRule({ count: Math.max(1, Number(e.target.value) || 1) })} />
                  <span>次后结束</span>
                </div>
              )}
            </div>
          )}

          {due !== null && draft.recurrence !== 'none' && resolvedRule.basis === 'scheduled' && (
            <div className="tasks-repeat-checks tasks-habit-policy">
              <label>
                <input
                  type="checkbox"
                  checked={resolvedRule.missPolicy === 'expire'}
                  onChange={e => {
                    const expire = e.target.checked
                    if (draft.recurrence === 'custom') {
                      changeRule({ missPolicy: expire ? 'expire' : undefined })
                    } else {
                      const base = repeatRuleFor(draft.recurrence, null)
                      onChange({
                        ...draft,
                        repeatRule: expire && base ? { ...base, missPolicy: 'expire' } : null
                      })
                    }
                  }}
                />
                <span>仅当期有效（习惯模式）</span>
              </label>
              <small>过期自动记为未完成，不计入超时提醒，可在「统计」中查看达成率。</small>
            </div>
          )}

          {preview && <p className="tasks-repeat-preview" aria-live="polite">{preview}</p>}
          {ruleError && <p className="tasks-schedule-error" role="alert">{ruleError}</p>}
        </>
      )}
    </fieldset>
  )
}
