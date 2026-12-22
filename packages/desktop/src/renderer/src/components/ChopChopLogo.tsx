import { useEffect, useId, useRef, useState } from 'react'
import { useModalFocusTrap } from './common/useModalFocusTrap'

export function ChopChopIconSvg({ size = 22, className }: { size?: number; className?: string }) {
  const gradId = useId()
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#EA1C24" />
          <stop offset="100%" stopColor="#C20C0C" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="15" fill={`url(#${gradId})`} />
      <path d="M21 44L31 20" stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" />
      <path d="M33 44L43 20" stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" />
    </svg>
  )
}

export default function ChopChopLogo({
  size = 22,
  onClick,
  title,
  ariaLabel
}: {
  size?: number
  onClick?: () => void
  title?: string
  ariaLabel?: string
}) {
  const [zoomed, setZoomed] = useState(false)
  const lightboxRef = useRef<HTMLDivElement>(null)
  useModalFocusTrap(lightboxRef, zoomed)

  useEffect(() => {
    if (!zoomed) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomed(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [zoomed])

  return (
    <>
      <button
        type="button"
        className="cc-logo-trigger"
        onClick={() => {
          if (onClick) onClick()
          else setZoomed(true)
        }}
        title={title ?? (onClick ? '返回今日待办' : '点击放大查看品牌图标')}
        aria-label={ariaLabel ?? (onClick ? '返回 ChopChop 今日待办' : '放大查看 ChopChop 品牌图标')}
      >
        <ChopChopIconSvg size={size} />
      </button>

      {zoomed && (
        <div className="cc-logo-lightbox" role="dialog" aria-modal="true" aria-label="ChopChop 品牌图标预览" onClick={() => setZoomed(false)}>
          <div ref={lightboxRef} className="cc-logo-lightbox-card" onClick={e => e.stopPropagation()}>
            <ChopChopIconSvg size={220} />
            <div className="cc-logo-lightbox-title">ChopChop</div>
            <div className="cc-logo-lightbox-sub">一个接一个，麻溜搞定。</div>
            <button type="button" className="cc-top-btn" onClick={() => setZoomed(false)}>
              关闭
            </button>
          </div>
        </div>
      )}
    </>
  )
}
