export type PlatformId = 'web' | 'windows' | 'macos' | 'ios' | 'android'

export interface StoreEntry {
  label: string
  status: 'live' | 'soon'
  href?: string
}

export interface PlatformRelease {
  id: PlatformId
  name: string
  tagline: string
  status: 'live' | 'soon'
  badge: string
  highlights: string[]
  primaryCta: {
    label: string
    href?: string
    external?: boolean
    meta: string
  }
  store?: StoreEntry
}

/**
 * 集中管理官网所有跳转地址、直装包与商店状态。
 * 应用商店审核通过后，只需在此处将对应条目的 status 改为 'live' 并填入链接。
 */
export const SITE_LINKS = {
  app: '/app',
  privacy: '/legal/privacy',
  terms: '/legal/terms',
  githubRepo: 'https://github.com/cone387/chopchop',
  githubReleases: 'https://github.com/cone387/chopchop/releases/latest',
  supportEmail: 'support@gochopchop.com'
} as const

export const PLATFORM_RELEASES: PlatformRelease[] = [
  {
    id: 'web',
    name: 'Web 网页版',
    tagline: '打开浏览器即可免登录本地试用，登录即开启全端云同步',
    status: 'live',
    badge: '立即可用',
    highlights: ['免安装即开即用', '免注册本地试用', '离线队列自动同步'],
    primaryCta: {
      label: '打开网页版',
      href: SITE_LINKS.app,
      external: false,
      meta: '支持 Chrome / Edge / Safari / Firefox'
    }
  },
  {
    id: 'windows',
    name: 'Windows 桌面端',
    tagline: '系统托盘常驻、全局快捷键唤起，关闭窗口提醒照常送达',
    status: 'live',
    badge: '直装可用',
    highlights: ['Windows 10 / 11 (x64)', '内置自动更新', 'DPAPI 凭证加密'],
    primaryCta: {
      label: '下载 Windows 安装包',
      href: SITE_LINKS.githubReleases,
      external: true,
      meta: 'GitHub Releases · .exe 直装版'
    },
    store: {
      label: 'Microsoft Store 即将上架',
      status: 'soon'
    }
  },
  {
    id: 'macos',
    name: 'macOS 桌面端',
    tagline: 'Apple Silicon 与 Intel 通用原生体验，钥匙串安全存储凭证',
    status: 'live',
    badge: '直装可用',
    highlights: ['Universal 通用架构', '原生菜单栏驻留', 'Keychain 钥匙串加密'],
    primaryCta: {
      label: '下载 macOS 安装包',
      href: SITE_LINKS.githubReleases,
      external: true,
      meta: 'GitHub Releases · .dmg 通用版'
    },
    store: {
      label: 'Mac App Store 即将上架',
      status: 'soon'
    }
  },
  {
    id: 'ios',
    name: 'iOS 移动端',
    tagline: '支持系统时效性通知（Time-Sensitive），穿透专注模式不错过大事',
    status: 'soon',
    badge: '即将上架',
    highlights: ['iPhone & iPad 适配', '时效性持续推送', '本地离线可用'],
    primaryCta: {
      label: 'App Store 即将上架',
      meta: '正在筹备上架审核'
    }
  },
  {
    id: 'android',
    name: 'Android 移动端',
    tagline: '轻快顺手的移动待办与后台持续提醒，随时随地一划搞定',
    status: 'soon',
    badge: '即将上架',
    highlights: ['全面屏原生手势', '实时多端同步', '断网照常记录'],
    primaryCta: {
      label: 'Android 版即将发布',
      meta: '敬请期待安装包与商店上架'
    }
  }
]

export type DetectedOs = 'windows' | 'macos' | 'mobile' | 'other'

export function detectVisitorOs(): DetectedOs {
  if (typeof navigator === 'undefined') return 'other'
  const ua = navigator.userAgent || ''
  if (/iphone|ipad|ipod|android/i.test(ua)) return 'mobile'
  if (/macintosh|mac os x/i.test(ua)) return 'macos'
  if (/windows/i.test(ua)) return 'windows'
  return 'other'
}
