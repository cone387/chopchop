import { useEffect, useRef, type FormEvent } from 'react'
import { ICON_CATEGORIES, ICON_COLOR_OPTIONS, TASK_KIND_LABELS, type IconColorId, type IconId, type TaskGroup, type TaskKind } from '@chopchop/shared'
import CollectionIcon from './CollectionIcon'
import ThemedSelect from '../common/ThemedSelect'

interface Props {
  title: string
  name: string
  onNameChange: (name: string) => void
  groups?: TaskGroup[]
  groupId?: string
  onGroupChange?: (id: string) => void
  defaultTaskKind?: TaskKind | null
  onDefaultTaskKindChange?: (kind: TaskKind | null) => void
  inheritedKindLabel?: string
  onApplyDefaultTaskKind?: () => void
  applyBusy?: boolean
  icon?: string | null
  color?: string | null
  fallbackIcon?: IconId
  onIconChange?: (icon: string | null) => void
  onColorChange?: (color: string | null) => void
  busy: boolean
  error: string
  editing?: boolean
  nameLabel?: string
  formClassName?: string
  onSubmit: (event: FormEvent) => void
  onClose: () => void
}

export default function TaskCollectionDialog({
  title,
  name,
  onNameChange,
  groups,
  groupId,
  onGroupChange,
  defaultTaskKind,
  onDefaultTaskKindChange,
  inheritedKindLabel,
  onApplyDefaultTaskKind,
  applyBusy,
  icon,
  color,
  fallbackIcon = 'list',
  onIconChange,
  onColorChange,
  busy,
  error,
  editing,
  nameLabel,
  formClassName = '',
  onSubmit,
  onClose
}: Props) {
  const dialogRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    dialogRef.current?.querySelector<HTMLInputElement>('input')?.focus()
    return () => { if (previous?.isConnected) previous.focus() }
  }, [])

  const showAppearance = Boolean(onIconChange && onColorChange)
  const activeColor: IconColorId = (color as IconColorId) || 'default'
  const activeIcon: IconId = (icon as IconId) || fallbackIcon
  const hasCustom = Boolean(icon) || Boolean(color && color !== 'default')

  return (
    <div className="tasks-dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose() }}>
      <div
        ref={dialogRef}
        className={`tasks-dialog tasks-collection-dialog${showAppearance ? ' tasks-collection-dialog-rich' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tasks-collection-title"
        onKeyDown={event => {
          if (event.key === 'Escape') { event.stopPropagation(); if (!busy) onClose() }
          if (event.key !== 'Tab') return
          const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)') ?? [])
          const first = controls[0], last = controls[controls.length - 1]
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
        }}
      >
        <header className="tasks-dialog-header">
          <h2 id="tasks-collection-title" className="cc-collection-dialog-title">
            {showAppearance && <CollectionIcon icon={icon} color={color} fallback={fallbackIcon} size={18} />}
            <span>{title}</span>
          </h2>
          <button type="button" disabled={busy} aria-label={`关闭${title}弹窗`} onClick={onClose}>×</button>
        </header>
        <form className={`tasks-form tasks-collection-form ${formClassName}`} onSubmit={onSubmit}>
          {error && <p role="alert" className="tasks-error">{error}</p>}
          <label>
            {nameLabel ?? (groups ? '清单名称' : '分组名称')}
            <input
              aria-label={nameLabel}
              value={name}
              maxLength={groups ? undefined : 50}
              required
              onChange={event => onNameChange(event.target.value)}
              placeholder={groups ? '输入清单名称' : '输入分组名称'}
            />
          </label>
          {groups && (
            <div className="tasks-collection-group-field">
              <span>所属分组</span>
              <ThemedSelect
                ariaLabel="所属分组"
                value={groupId ?? ''}
                options={groups.map(group => ({ value: group.id, label: group.name }))}
                onChange={val => onGroupChange?.(val)}
              />
            </div>
          )}
          {onDefaultTaskKindChange && (
            <div className="tasks-collection-group-field">
              <span>默认任务类型</span>
              <div className="tasks-collection-kind-row">
                <ThemedSelect
                  ariaLabel="默认任务类型"
                  value={defaultTaskKind ?? ''}
                  options={[
                    { value: '', label: inheritedKindLabel ? `跟随分组（当前：${inheritedKindLabel}）` : '默认（待办）' },
                    { value: 'todo', label: `${TASK_KIND_LABELS.todo} — 普通单次任务` },
                    { value: 'habit', label: `${TASK_KIND_LABELS.habit} — 周期打卡，过期记未完成` },
                    { value: 'routine', label: `${TASK_KIND_LABELS.routine} — 周期必办，过期保留提醒` },
                    { value: 'idea', label: `${TASK_KIND_LABELS.idea} — 不排期、不计入待规划` }
                  ]}
                  onChange={val => onDefaultTaskKindChange((val || null) as TaskKind | null)}
                />
                {editing && onApplyDefaultTaskKind && (
                  <button
                    type="button"
                    className="tasks-collection-apply-btn"
                    disabled={busy || applyBusy}
                    title="将此类型一键应用到当前所有未完成任务"
                    onClick={onApplyDefaultTaskKind}
                  >
                    {applyBusy ? '应用中…' : '应用到现有任务'}
                  </button>
                )}
              </div>
            </div>
          )}
          {showAppearance && (
            <div className="cc-collection-appearance">
              <div className="cc-appearance-row-head">
                <span className="cc-appearance-label">图标与颜色</span>
                {hasCustom && (
                  <button
                    type="button"
                    className="cc-appearance-reset"
                    onClick={() => { onIconChange?.(null); onColorChange?.(null) }}
                  >
                    恢复默认
                  </button>
                )}
              </div>
              <div className="cc-icon-picker-colors" role="radiogroup" aria-label="选择颜色">
                {ICON_COLOR_OPTIONS.map(c => {
                  const selected = activeColor === c.id
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`cc-icon-color-swatch${selected ? ' is-selected' : ''}`}
                      data-swatch-color={c.id}
                      title={c.label}
                      aria-label={c.label}
                      onClick={() => onColorChange?.(c.id === 'default' ? null : c.id)}
                    >
                      <span className="cc-icon-color-dot" />
                    </button>
                  )
                })}
              </div>
              <div className="cc-appearance-icons">
                {ICON_CATEGORIES.map(cat => (
                  <div key={cat.id} className="cc-appearance-cat">
                    <div className="cc-appearance-cat-label">{cat.label}</div>
                    <div className="cc-appearance-grid">
                      {cat.items.map(item => {
                        const selected = activeIcon === item.id
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className={`cc-icon-picker-cell${selected ? ' is-selected' : ''}`}
                            title={item.label}
                            aria-label={item.label}
                            aria-pressed={selected}
                            onClick={() => onIconChange?.(item.id)}
                          >
                            <CollectionIcon icon={item.id} color={selected ? color : null} fallback={item.id} size={17} />
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="tasks-form-actions">
            <button type="button" disabled={busy} onClick={onClose}>取消</button>
            <button type="submit" disabled={busy || !name.trim()}>{busy ? '保存中…' : editing ? '保存' : '创建'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}
