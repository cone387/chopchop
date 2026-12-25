import { useId } from 'react'

export function ChopChopIcon({ size = 28, className }: { size?: number; className?: string }) {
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
      focusable="false"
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
