import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ICON_CATEGORIES, ICON_COLOR_OPTIONS, type IconColorId, type IconId } from '@chopchop/shared'
import CollectionIcon from './CollectionIcon'

export interface IconPickerTarget {
  kind: 'project' | 'group'
  id: string
  name: string
  icon?: string | null
  color?: string | null
  fallback: IconId
  anchorRect: { top: number; bottom: number; left: number; right: number }
}

interface Props {
  target: IconPickerTarget | null
  onChange: (patch: { icon?: string | null; color?: string | null }) => void
  onClose: () => void
}

export default function IconPickerPopover({ target, onChange, onClose }: Props) {
  const panelRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 16, top: 80 })

  useLayoutEffect(() => {
    if (!target) return
    const panel = panelRef.current
    const width = panel?.offsetWidth || 286
    const height = panel?.offsetHeight || 420
    const margin = 10
    const vw = window.innerWidth
    const vh = window.innerHeight

    let left = target.anchorRect.right + 8
    if (left + width > vw - margin) {
      left = Math.max(margin, target.anchorRect.left - width - 8)
    }
    if (left + width > vw - margin) {
      left = Math.max(margin, vw - width - margin)
    }

    let top = target.anchorRect.top - 12
    if (top + height > vh - margin) {
      top = Math.max(margin, vh - height - margin)
    }
    if (top < margin) top = margin

    setPos({ left, top })
  }, [target])

  useEffect(() => {
    if (!target) return
    const onPointerDown = (e: PointerEvent) => {
      if (panelRef.current && e.target instanceof Node && !panelRef.current.contains(e.target)) {
        onClose()
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        onClose()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [target, onClose])

  if (!target) return null

  const activeColor: IconColorId = (target.color as IconColorId) || 'default'
  const activeIcon: IconId = (target.icon as IconId) || target.fallback
  const hasCustom = Boolean(target.icon) || Boolean(target.color && target.color !== 'default')

  return (
    <div
      ref={panelRef}
      className="cc-icon-picker-popover"
      role="dialog"
      aria-label={`自定义${target.kind === 'project' ? '清单' : '分组'}图标与颜色`}
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
    >
      <div className="cc-icon-picker-header">
        <div className="cc-icon-picker-preview">
          <CollectionIcon icon={target.icon} color={target.color} fallback={target.fallback} size={16} />
          <span className="cc-icon-picker-name" title={target.name}>{target.name}</span>
        </div>
        <div className="cc-icon-picker-header-actions">
          {hasCustom && (
            <button
              type="button"
              className="cc-icon-picker-reset"
              onClick={() => onChange({ icon: null, color: null })}
            >
              恢复默认
            </button>
          )}
          <button
            type="button"
            className="cc-icon-picker-close"
            aria-label="关闭图标选择器"
            onClick={onClose}
          >
            ×
          </button>
        </div>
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
              className={`cc-icon-color-dot${selected ? ' active' : ''}`}
              data-swatch-color={c.id}
              title={c.label}
              aria-label={c.label}
              onClick={() => onChange({ color: c.id === 'default' ? null : c.id })}
            />
          )
        })}
      </div>

      <div className="cc-icon-picker-scroll">
        {ICON_CATEGORIES.map(cat => (
          <div key={cat.id} className="cc-icon-picker-section">
            <div className="cc-icon-picker-cat">{cat.label}</div>
            <div className="cc-icon-picker-grid">
              {cat.items.map(item => {
                const selected = activeIcon === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`cc-icon-picker-btn${selected ? ' active' : ''}`}
                    title={item.label}
                    aria-label={item.label}
                    aria-pressed={selected}
                    onClick={() => onChange({ icon: item.id })}
                  >
                    <CollectionIcon icon={item.id} color={selected ? target.color : null} fallback={item.id} size={18} />
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
