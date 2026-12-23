import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export interface ThemedSelectOption {
  value: string
  label: string
  disabled?: boolean
}

interface ThemedSelectProps {
  value: string
  options: ThemedSelectOption[]
  onChange: (value: string) => void
  disabled?: boolean
  ariaLabel?: string
  className?: string
  size?: 'sm' | 'md'
  placeholder?: string
  /** Keep ancestor <details> menus open when interacting inside popovers. */
  keepMenuOpen?: boolean
}

export default function ThemedSelect({
  value,
  options,
  onChange,
  disabled = false,
  ariaLabel,
  className = '',
  size = 'md',
  placeholder = '请选择',
  keepMenuOpen = true
}: ThemedSelectProps) {
  const listboxId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null)
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null)

  const selected = options.find(opt => opt.value === value)

  const updatePosition = () => {
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const viewportH = window.innerHeight
    const viewportW = window.innerWidth
    const gap = 6
    const idealH = Math.min(280, Math.max(120, options.length * 34 + 12))
    const spaceBelow = viewportH - rect.bottom - gap - 8
    const spaceAbove = rect.top - gap - 8
    const openUp = spaceBelow < Math.min(idealH, 160) && spaceAbove > spaceBelow
    const maxHeight = Math.max(110, Math.min(280, openUp ? spaceAbove : spaceBelow))
    const width = Math.max(rect.width, 132)
    const left = Math.max(8, Math.min(rect.left, viewportW - width - 8))
    const top = openUp ? Math.max(8, rect.top - gap - Math.min(idealH, maxHeight)) : rect.bottom + gap
    setPos({ top, left, width, maxHeight })
  }

  useLayoutEffect(() => {
    if (!open) {
      setPos(null)
      return
    }
    // Mount inside nearest top-layer host (popover or open modal dialog) so menu renders above it
    const topHost = triggerRef.current?.closest('dialog[open], [popover]:popover-open') as HTMLElement | null
    setPortalTarget(topHost ?? document.body)
    updatePosition()
    const onScrollOrResize = () => updatePosition()
    window.addEventListener('resize', onScrollOrResize)
    window.addEventListener('scroll', onScrollOrResize, true)
    return () => {
      window.removeEventListener('resize', onScrollOrResize)
      window.removeEventListener('scroll', onScrollOrResize, true)
    }
  }, [open, options.length])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (triggerRef.current?.contains(target)) return
      if (menuRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open])

  const focusOption = (last = false) => {
    requestAnimationFrame(() => {
      const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)') ?? [])
      if (!buttons.length) return
      const idx = buttons.findIndex(btn => btn.dataset.value === value)
      const targetBtn = last ? buttons[buttons.length - 1] : buttons[Math.max(0, idx)]
      targetBtn?.focus()
    })
  }

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      focusOption(event.key === 'ArrowUp')
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setOpen(prev => {
        const next = !prev
        if (next) focusOption(false)
        return next
      })
    }
  }

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)') ?? [])
    if (!buttons.length) return
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      buttons[(idx + 1 + buttons.length) % buttons.length]?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      buttons[(idx - 1 + buttons.length) % buttons.length]?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      buttons[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      buttons[buttons.length - 1]?.focus()
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  const menuNode =
    open && pos && portalTarget
      ? createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            data-menu-keep-open={keepMenuOpen ? '' : undefined}
            className={`cc-themed-select-menu${size === 'sm' ? ' is-sm' : ''}`}
            style={{
              top: pos.top,
              left: pos.left,
              minWidth: pos.width,
              maxHeight: pos.maxHeight
            }}
            onMouseDown={e => e.stopPropagation()}
            onKeyDown={handleMenuKeyDown}
          >
            {options.map(opt => {
              const active = opt.value === value
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  data-value={opt.value}
                  data-menu-keep-open={keepMenuOpen ? '' : undefined}
                  aria-selected={active}
                  disabled={opt.disabled}
                  className={`cc-themed-select-option${active ? ' is-selected' : ''}`}
                  onClick={e => {
                    e.stopPropagation()
                    if (opt.disabled) return
                    setOpen(false)
                    if (opt.value !== value) onChange(opt.value)
                    triggerRef.current?.focus()
                  }}
                >
                  <span className="cc-themed-select-option-label">{opt.label}</span>
                  {active ? (
                    <svg
                      className="cc-themed-select-check"
                      width="13"
                      height="13"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
                    </svg>
                  ) : null}
                </button>
              )
            })}
          </div>,
          portalTarget
        )
      : null

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        data-menu-keep-open={keepMenuOpen ? '' : undefined}
        disabled={disabled}
        className={`cc-themed-select-trigger${size === 'sm' ? ' is-sm' : ''}${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`}
        onClick={e => {
          e.stopPropagation()
          if (disabled) return
          setOpen(v => !v)
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="cc-themed-select-value">{selected?.label ?? placeholder}</span>
        <svg
          className="cc-themed-select-chevron"
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
      {menuNode}
    </>
  )
}
