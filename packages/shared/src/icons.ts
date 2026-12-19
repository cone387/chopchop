export type IconId =
  | 'list'
  | 'folder'
  | 'briefcase'
  | 'code'
  | 'rocket'
  | 'target'
  | 'bolt'
  | 'calendar'
  | 'book'
  | 'pen'
  | 'bulb'
  | 'graduation'
  | 'home'
  | 'cart'
  | 'wallet'
  | 'heart'
  | 'dumbbell'
  | 'utensils'
  | 'film'
  | 'music'
  | 'gamepad'
  | 'plane'
  | 'gift'
  | 'star'

export type IconColorId = 'default' | 'red' | 'blue' | 'green' | 'amber' | 'purple' | 'pink'

export type IconSvgElement =
  | { tag: 'path'; d: string }
  | { tag: 'rect'; x: number; y: number; width: number; height: number; rx?: number }
  | { tag: 'circle'; cx: number; cy: number; r: number }

export interface IconItemDef {
  id: IconId
  label: string
}

export interface IconCategoryDef {
  id: string
  label: string
  items: IconItemDef[]
}

export interface IconColorDef {
  id: IconColorId
  label: string
  light: string
  dark: string
}

export const ICON_CATEGORIES: IconCategoryDef[] = [
  {
    id: 'work',
    label: '工作与效率',
    items: [
      { id: 'list', label: '清单' },
      { id: 'folder', label: '分组' },
      { id: 'briefcase', label: '工作' },
      { id: 'code', label: '开发' },
      { id: 'rocket', label: '项目' },
      { id: 'target', label: '目标' },
      { id: 'bolt', label: '急事' },
      { id: 'calendar', label: '日程' }
    ]
  },
  {
    id: 'study',
    label: '学习与创作',
    items: [
      { id: 'book', label: '阅读' },
      { id: 'pen', label: '笔记' },
      { id: 'bulb', label: '灵感' },
      { id: 'graduation', label: '学习' }
    ]
  },
  {
    id: 'life',
    label: '生活与日常',
    items: [
      { id: 'home', label: '生活' },
      { id: 'cart', label: '采购' },
      { id: 'wallet', label: '财务' },
      { id: 'heart', label: '健康' },
      { id: 'dumbbell', label: '运动' },
      { id: 'utensils', label: '美食' }
    ]
  },
  {
    id: 'leisure',
    label: '娱乐与愿望',
    items: [
      { id: 'film', label: '电影' },
      { id: 'music', label: '音乐' },
      { id: 'gamepad', label: '游戏' },
      { id: 'plane', label: '旅行' },
      { id: 'gift', label: '愿望' },
      { id: 'star', label: '精选' }
    ]
  }
]

export const ICON_COLOR_OPTIONS: IconColorDef[] = [
  { id: 'default', label: '默认', light: '#6b7075', dark: '#9ca3af' },
  { id: 'red', label: '绯红', light: '#e5484d', dark: '#f87171' },
  { id: 'blue', label: '钴蓝', light: '#2563eb', dark: '#60a5fa' },
  { id: 'green', label: '翠绿', light: '#16a34a', dark: '#4ade80' },
  { id: 'amber', label: '琥珀', light: '#d97706', dark: '#fbbf24' },
  { id: 'purple', label: '紫罗兰', light: '#7c3aed', dark: '#c084fc' },
  { id: 'pink', label: '樱粉', light: '#db2777', dark: '#f472b6' }
]

export const ICON_SVG_ELEMENTS: Record<IconId, IconSvgElement[]> = {
  // 工作与效率
  list: [{ tag: 'path', d: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01' }],
  folder: [{ tag: 'path', d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }],
  briefcase: [
    { tag: 'rect', x: 3, y: 7, width: 18, height: 13, rx: 2 },
    { tag: 'path', d: 'M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18' }
  ],
  code: [{ tag: 'path', d: 'm8 9-4 3 4 3M16 9l4 3-4 3M14 5l-4 14' }],
  rocket: [
    { tag: 'path', d: 'M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z' },
    { tag: 'path', d: 'm12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z' },
    { tag: 'path', d: 'M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5' }
  ],
  target: [
    { tag: 'circle', cx: 12, cy: 12, r: 9 },
    { tag: 'circle', cx: 12, cy: 12, r: 5 },
    { tag: 'circle', cx: 12, cy: 12, r: 1.5 }
  ],
  bolt: [{ tag: 'path', d: 'M13 2 4 14h7l-1 8 10-12h-7z' }],
  calendar: [
    { tag: 'rect', x: 3, y: 4, width: 18, height: 17, rx: 2 },
    { tag: 'path', d: 'M16 2v4M8 2v4M3 10h18' }
  ],

  // 学习与创作
  book: [
    { tag: 'path', d: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20' },
    { tag: 'path', d: 'M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z' }
  ],
  pen: [
    { tag: 'path', d: 'M12 20h9' },
    { tag: 'path', d: 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z' }
  ],
  bulb: [
    { tag: 'path', d: 'M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z' }
  ],
  graduation: [
    { tag: 'path', d: 'm2 10 10-5 10 5-10 5z' },
    { tag: 'path', d: 'M6 12v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5' }
  ],

  // 生活与日常
  home: [
    { tag: 'path', d: 'm3 10 9-7 9 7' },
    { tag: 'path', d: 'M5 10v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9' }
  ],
  cart: [
    { tag: 'circle', cx: 9, cy: 20, r: 1.5 },
    { tag: 'circle', cx: 18, cy: 20, r: 1.5 },
    { tag: 'path', d: 'M2.5 3h3l2.2 11.2a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 2-1.6L21.5 7H6' }
  ],
  wallet: [
    { tag: 'path', d: 'M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5' },
    { tag: 'path', d: 'M17 13h.01' }
  ],
  heart: [{ tag: 'path', d: 'M19.5 12.57 12 20l-7.5-7.43A5 5 0 1 1 12 6.01a5 5 0 1 1 7.5 6.56z' }],
  dumbbell: [{ tag: 'path', d: 'm6.5 6.5 11 11M21 21l-1-1M3 3l1 1M18 22l4-4M2 6l4-4M3 10l7-7M14 21l7-7' }],
  utensils: [{ tag: 'path', d: 'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7' }],

  // 娱乐与愿望
  film: [
    { tag: 'rect', x: 2, y: 4, width: 20, height: 16, rx: 2 },
    { tag: 'path', d: 'M7 4v16M17 4v16M2 12h20M2 8h5M2 16h5M17 8h5M17 16h5' }
  ],
  music: [
    { tag: 'path', d: 'M9 18V5l12-2v13' },
    { tag: 'circle', cx: 6, cy: 18, r: 3 },
    { tag: 'circle', cx: 18, cy: 16, r: 3 }
  ],
  gamepad: [
    { tag: 'rect', x: 2, y: 6, width: 20, height: 12, rx: 4 },
    { tag: 'path', d: 'M6 12h4M8 10v4M15 11h.01M18 13h.01' }
  ],
  plane: [
    { tag: 'path', d: 'M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z' }
  ],
  gift: [
    { tag: 'rect', x: 3, y: 8, width: 18, height: 4, rx: 1 },
    { tag: 'path', d: 'M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5' }
  ],
  star: [{ tag: 'path', d: 'm12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z' }]
}

const VALID_ICON_SET = new Set<string>(Object.keys(ICON_SVG_ELEMENTS))
const VALID_COLOR_MAP = new Map<string, IconColorDef>(ICON_COLOR_OPTIONS.map(c => [c.id, c]))

export function isValidIconId(value: unknown): value is IconId {
  return typeof value === 'string' && VALID_ICON_SET.has(value)
}

export function isValidColorId(value: unknown): value is IconColorId {
  return typeof value === 'string' && VALID_COLOR_MAP.has(value)
}

export function normalizeIconId(value: unknown): IconId | null {
  return isValidIconId(value) ? value : null
}

export function normalizeColorId(value: unknown): IconColorId | null {
  if (!isValidColorId(value) || value === 'default') return null
  return value
}

export function resolveIconColor(color: string | null | undefined, theme: 'light' | 'dark'): string | undefined {
  if (!color || color === 'default') return undefined
  const found = VALID_COLOR_MAP.get(color)
  if (!found) return undefined
  return theme === 'dark' ? found.dark : found.light
}
