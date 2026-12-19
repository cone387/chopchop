export type IconId =
  // 工作与效率
  | 'list'
  | 'folder'
  | 'briefcase'
  | 'code'
  | 'rocket'
  | 'target'
  | 'bolt'
  | 'calendar'
  // 沟通与工具
  | 'inbox'
  | 'mail'
  | 'message'
  | 'phone'
  | 'users'
  | 'flag'
  | 'tag'
  | 'wrench'
  // 学习与创作
  | 'book'
  | 'pen'
  | 'bulb'
  | 'graduation'
  | 'bookmark'
  | 'compass'
  | 'palette'
  | 'terminal'
  // 生活与日常
  | 'home'
  | 'cart'
  | 'wallet'
  | 'heart'
  | 'dumbbell'
  | 'utensils'
  | 'coffee'
  | 'sun'
  // 出行与资产
  | 'plane'
  | 'car'
  | 'map'
  | 'key'
  | 'shield'
  | 'package'
  | 'pill'
  | 'paw'
  // 娱乐与愿望
  | 'film'
  | 'music'
  | 'gamepad'
  | 'camera'
  | 'headphones'
  | 'tv'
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
    id: 'collab',
    label: '沟通与工具',
    items: [
      { id: 'inbox', label: '收集箱' },
      { id: 'mail', label: '邮件' },
      { id: 'message', label: '沟通' },
      { id: 'phone', label: '通话' },
      { id: 'users', label: '团队' },
      { id: 'flag', label: '里程碑' },
      { id: 'tag', label: '标签' },
      { id: 'wrench', label: '工具' }
    ]
  },
  {
    id: 'study',
    label: '学习与创作',
    items: [
      { id: 'book', label: '阅读' },
      { id: 'pen', label: '笔记' },
      { id: 'bulb', label: '灵感' },
      { id: 'graduation', label: '学习' },
      { id: 'bookmark', label: '收藏' },
      { id: 'compass', label: '探索' },
      { id: 'palette', label: '设计' },
      { id: 'terminal', label: '终端' }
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
      { id: 'utensils', label: '美食' },
      { id: 'coffee', label: '咖啡' },
      { id: 'sun', label: '习惯' }
    ]
  },
  {
    id: 'travel',
    label: '出行与资产',
    items: [
      { id: 'plane', label: '旅行' },
      { id: 'car', label: '出行' },
      { id: 'map', label: '地点' },
      { id: 'key', label: '重要' },
      { id: 'shield', label: '安全' },
      { id: 'package', label: '快递' },
      { id: 'pill', label: '医疗' },
      { id: 'paw', label: '宠物' }
    ]
  },
  {
    id: 'leisure',
    label: '娱乐与愿望',
    items: [
      { id: 'film', label: '电影' },
      { id: 'music', label: '音乐' },
      { id: 'gamepad', label: '游戏' },
      { id: 'camera', label: '摄影' },
      { id: 'headphones', label: '播客' },
      { id: 'tv', label: '追剧' },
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

  // 沟通与工具
  inbox: [
    { tag: 'path', d: 'M22 12h-6l-2 3h-4l-2-3H2' },
    { tag: 'path', d: 'M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z' }
  ],
  mail: [
    { tag: 'rect', x: 2, y: 4, width: 20, height: 16, rx: 2 },
    { tag: 'path', d: 'm22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7' }
  ],
  message: [
    { tag: 'path', d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }
  ],
  phone: [
    { tag: 'path', d: 'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.362 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.338 1.85.573 2.81.7A2 2 0 0 1 22 16.92z' }
  ],
  users: [
    { tag: 'path', d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2' },
    { tag: 'circle', cx: 9, cy: 7, r: 4 },
    { tag: 'path', d: 'M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75' }
  ],
  flag: [
    { tag: 'path', d: 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7' }
  ],
  tag: [
    { tag: 'path', d: 'M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z' },
    { tag: 'circle', cx: 7, cy: 7, r: 1.2 }
  ],
  wrench: [
    { tag: 'path', d: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z' }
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
  bookmark: [
    { tag: 'path', d: 'm19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z' }
  ],
  compass: [
    { tag: 'circle', cx: 12, cy: 12, r: 9 },
    { tag: 'path', d: 'm16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36 6.36-2.12z' }
  ],
  palette: [
    { tag: 'path', d: 'M12 2a10 10 0 0 0-1 19.95c1.5.12 2.5-1 2.5-2.2 0-.6-.25-1.15-.65-1.55-.4-.4-.6-.95-.6-1.55 0-1.1.9-2 2-2h2.35A5.4 5.4 0 0 0 22 9.25C22 5.25 17.52 2 12 2z' },
    { tag: 'circle', cx: 7.5, cy: 10.5, r: 1 },
    { tag: 'circle', cx: 11, cy: 7.5, r: 1 },
    { tag: 'circle', cx: 15.5, cy: 8.5, r: 1 }
  ],
  terminal: [
    { tag: 'path', d: 'm4 17 6-5-6-5M12 19h8' }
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
  coffee: [
    { tag: 'path', d: 'M17 8h1a4 4 0 1 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z' },
    { tag: 'path', d: 'M6 2v2M10 2v2M14 2v2' }
  ],
  sun: [
    { tag: 'circle', cx: 12, cy: 12, r: 4 },
    { tag: 'path', d: 'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41' }
  ],

  // 出行与资产
  plane: [
    { tag: 'path', d: 'M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z' }
  ],
  car: [
    { tag: 'path', d: 'M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2' },
    { tag: 'circle', cx: 7, cy: 17, r: 2 },
    { tag: 'path', d: 'M9 17h6' },
    { tag: 'circle', cx: 17, cy: 17, r: 2 }
  ],
  map: [
    { tag: 'path', d: 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z' },
    { tag: 'circle', cx: 12, cy: 10, r: 3 }
  ],
  key: [
    { tag: 'circle', cx: 7.5, cy: 15.5, r: 4.5 },
    { tag: 'path', d: 'm21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3' }
  ],
  shield: [
    { tag: 'path', d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' }
  ],
  package: [
    { tag: 'path', d: 'm16.5 9.4-9-5.19M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z' },
    { tag: 'path', d: 'M3.27 6.96 12 12.01l8.73-5.05M12 22.08V12' }
  ],
  pill: [
    { tag: 'path', d: 'm10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7ZM8.5 8.5l7 7' }
  ],
  paw: [
    { tag: 'circle', cx: 11, cy: 4.5, r: 1.5 },
    { tag: 'circle', cx: 17.5, cy: 7.5, r: 1.5 },
    { tag: 'circle', cx: 5.5, cy: 8.5, r: 1.5 },
    { tag: 'circle', cx: 19, cy: 13.5, r: 1.5 },
    { tag: 'path', d: 'M9 14.5c.7-1.6 2-2.5 3.5-2.5s2.8.9 3.5 2.5c.8 1.8.4 4.5-1.5 5-1.1.3-2-.3-2.5-.3s-1.4.6-2.5.3c-1.9-.5-2.3-3.2-1.5-5z' }
  ],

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
  camera: [
    { tag: 'path', d: 'M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z' },
    { tag: 'circle', cx: 12, cy: 13, r: 3 }
  ],
  headphones: [
    { tag: 'path', d: 'M3 18v-6a9 9 0 0 1 18 0v6' },
    { tag: 'path', d: 'M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3ZM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3Z' }
  ],
  tv: [
    { tag: 'rect', x: 2, y: 7, width: 20, height: 14, rx: 2 },
    { tag: 'path', d: 'm17 2-5 5-5-5' }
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
