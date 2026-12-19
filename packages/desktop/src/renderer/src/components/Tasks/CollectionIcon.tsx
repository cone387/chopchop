import { ICON_SVG_ELEMENTS, isValidIconId, type IconId } from '@chopchop/shared'

interface Props {
  icon?: string | null
  color?: string | null
  fallback?: IconId
  size?: number
  className?: string
}

export default function CollectionIcon({ icon, color, fallback = 'list', size = 16, className }: Props) {
  const iconId: IconId = isValidIconId(icon) ? icon : fallback
  const elements = ICON_SVG_ELEMENTS[iconId]
  return (
    <svg
      className={className ? `cc-collection-icon ${className}` : 'cc-collection-icon'}
      data-icon-color={color && color !== 'default' ? color : undefined}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {elements.map((el, idx) => {
        if (el.tag === 'path') return <path key={idx} d={el.d} />
        if (el.tag === 'rect') return <rect key={idx} x={el.x} y={el.y} width={el.width} height={el.height} rx={el.rx} />
        return <circle key={idx} cx={el.cx} cy={el.cy} r={el.r} />
      })}
    </svg>
  )
}
