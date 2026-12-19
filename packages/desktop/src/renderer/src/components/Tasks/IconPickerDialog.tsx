import { useEffect, useRef } from 'react'
import { ICON_CATEGORIES, ICON_COLOR_OPTIONS, type IconColorId, type IconId } from '@chopchop/shared'
import CollectionIcon from './CollectionIcon'

export interface IconPickerTarget {
  kind: 'project' | 'group'
  id: string
  name: string
  icon?: string | null
  color?: string | null
  anchorRect?: { top: number; left: number; right: number; bottom: number }
}

interface Props {
  target: IconPickerTarget
  onChange(patch: { icon?: string | null; color?: string | null }): void
  onClose(): void
}

export default function IconPickerDialog({ target, onChange, onClose }: Props) {
  const panelRef = useRef<HTMLDivElement>(null)
  const fallbackIcon: IconId = target.kind === 'group' ? 'folder' : 'list'
  const activeIcon = target.icon || fallbackIcon
  const activeColor = (target.color || 'default') as IconColorId

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    const onPointerDown = (e: PointerEvent) => {
      if (panelRef.current && e.target instanceof Node && !panelRef.current.contains(e.target)) {
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [onClose])

  // Position cleanly near the sidebar anchor, clamped inside the viewport.
  const panelWidth = 316
  const panelMaxHeight = 420
  let style: React.CSSProperties | undefined
  if (target.anchorRect) {
    const margin = 10
    const left = Math.max(margin, Math.min(target.anchorRect.right + 8, window.innerWidth - panelWidth - margin))
    const top = Math.max(margin, Math.min(target.anchorRect.top - 12, window.innerHeight - panelMaxHeight - margin))
    style = { left: `${left}px`, top: `${top}px` }
  }

  const hasCustom = Boolean(target.icon || target.color)

  return (
    <div className="cc-icon-picker-backdrop" role="presentation">
      <div
        ref={panelRef}
        className="cc-icon-picker"
        style={style}
        role="dialog"
        aria-label={`自定义「${target.name}」的图标与颜色`}
      >
        <div className="cc-icon-picker-header">
          <div className="cc-icon-picker-preview">
            <CollectionIcon icon={target.icon} color={target.color} fallback={fallbackIcon} size={16} />
            <span className="cc-icon-picker-title" title={target.name}>{target.name}</span>
          </div>
          {hasCustom && (
            <button
              type="button"
              className="cc-icon-picker-reset"
              onClick={() => onChange({ icon: null, color: null })}
            >
              恢复默认
            </button>
          )}
        </div>

        <div className="cc-icon-picker-colors" role="radiogroup" aria-label="选择图标颜色">
          {ICON_COLOR_OPTIONS.map(c => {
            const selected = activeColor === c.id
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={c.label}
                title={c.label}
                className={`cc-icon-swatch${selected ? ' is-selected' : ''}`}
                data-swatch-color={c.id}
                onClick={() => onChange({ color: c.id === 'default' ? null : c.id })}
              >
                <span className="cc-icon-swatch-dot" />
              </button>
            )
          })}
        </div>

        <div className="cc-icon-picker-body">
          {ICON_CATEGORIES.map(cat => (
            <div key={cat.id} className="cc-icon-picker-group">
              <div className="cc-icon-picker-cat">{cat.label}</div>
              <div className="cc-icon-picker-grid">
                {cat.items.map(item => {
                  const selected = activeIcon === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`cc-icon-cell${selected ? ' is-selected' : ''}`}
                      title={item.label}
                      aria-label={item.label}
                      aria-pressed={selected}
                      onClick={() => onChange({ icon: item.id })}
                    >
                      <CollectionIcon icon={item.id} color={selected ? target.color : null} fallback={item.id} size={17} />
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
