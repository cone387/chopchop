export const BRAND = {
  name: 'ChopChop',
  red: '#D6282F',
  redBright: '#EA1C24',
  redDeep: '#C20C0C',
  redSoft: 'rgba(214, 40, 47, 0.10)',
  redBorder: 'rgba(214, 40, 47, 0.28)',
  gradient: 'linear-gradient(135deg, #EA1C24 0%, #C20C0C 100%)',
  gradientSoft:
    'linear-gradient(135deg, rgba(234, 28, 36, 0.12) 0%, rgba(194, 12, 12, 0.08) 100%)',

  mint: '#15803D',
  mintSoft: 'rgba(21, 128, 61, 0.12)',
  mintBorder: 'rgba(21, 128, 61, 0.28)',

  azure: '#0A74DA',
  azureSoft: 'rgba(10, 116, 218, 0.11)',
  azureBorder: 'rgba(10, 116, 218, 0.26)',

  amber: '#B45309',
  amberSoft: 'rgba(180, 83, 9, 0.12)',
  amberBorder: 'rgba(180, 83, 9, 0.26)',

  violet: '#7C3AED',
  violetSoft: 'rgba(124, 58, 237, 0.11)',
  violetBorder: 'rgba(124, 58, 237, 0.26)',

  bg: '#FAF9F7',
  bgSubtle: '#F3F1ED',
  surface: '#FFFFFF',
  border: 'rgba(20, 20, 22, 0.09)',
  borderStrong: 'rgba(20, 20, 22, 0.16)',

  ink: '#141416',
  inkSub: '#52565E',
  inkMuted: '#767B84',
};

export const FONT_SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
export const FONT_MONO = "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace";

export const TIMING = {
  fps: 30,
  total: 900, // 30 seconds
  overlap: 15, // 0.5s clean upper-layer fade-in overlap
};

export const SCENES = {
  s1_brand: { from: 0, duration: 115 }, //     0.00s –  3.83s  痛点开场 + 品牌亮相
  s2_nlp: { from: 100, duration: 225 }, //     3.33s – 10.83s  自然语言一句话快记
  s3_remind: { from: 310, duration: 245 }, // 10.33s – 18.50s  多端持续提醒 · 一端静默
  s4_engine: { from: 540, duration: 205 }, // 18.00s – 24.83s  中国日历重复引擎 & 离线安全
  s5_cta: { from: 730, duration: 170 }, //    24.33s – 30.00s  全端覆盖 & 行动号召
};
