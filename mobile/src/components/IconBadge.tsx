import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  ICON_COLOR_OPTIONS,
  type IconColorId,
  type IconId,
} from '@chopchop/shared';
import { useTheme } from '../theme/theme';

const ICON_TO_IONICON: Record<IconId, keyof typeof Ionicons.glyphMap> = {
  // 工作与效率
  list: 'list-outline',
  folder: 'folder-outline',
  briefcase: 'briefcase-outline',
  code: 'code-slash-outline',
  rocket: 'rocket-outline',
  target: 'disc-outline',
  bolt: 'flash-outline',
  calendar: 'calendar-outline',
  // 沟通与工具
  inbox: 'file-tray-outline',
  mail: 'mail-outline',
  message: 'chatbubble-outline',
  phone: 'call-outline',
  users: 'people-outline',
  flag: 'flag-outline',
  tag: 'pricetag-outline',
  wrench: 'construct-outline',
  // 学习与创作
  book: 'book-outline',
  pen: 'pencil-outline',
  bulb: 'bulb-outline',
  graduation: 'school-outline',
  bookmark: 'bookmark-outline',
  compass: 'compass-outline',
  palette: 'color-palette-outline',
  terminal: 'terminal-outline',
  // 生活与日常
  home: 'home-outline',
  cart: 'cart-outline',
  wallet: 'wallet-outline',
  heart: 'heart-outline',
  dumbbell: 'barbell-outline',
  utensils: 'restaurant-outline',
  coffee: 'cafe-outline',
  sun: 'sunny-outline',
  // 出行与资产
  plane: 'airplane-outline',
  car: 'car-outline',
  map: 'map-outline',
  key: 'key-outline',
  shield: 'shield-checkmark-outline',
  package: 'cube-outline',
  pill: 'medkit-outline',
  paw: 'paw-outline',
  // 娱乐与愿望
  film: 'film-outline',
  music: 'musical-notes-outline',
  gamepad: 'game-controller-outline',
  camera: 'camera-outline',
  headphones: 'headset-outline',
  tv: 'tv-outline',
  gift: 'gift-outline',
  star: 'star-outline',
};

export function mapIconIdToIonicon(
  iconId?: string | null,
  fallback: keyof typeof Ionicons.glyphMap = 'folder-outline'
): keyof typeof Ionicons.glyphMap {
  if (!iconId) return fallback;
  return ICON_TO_IONICON[iconId as IconId] ?? fallback;
}

export function resolveAppearanceColor(
  colorId: string | null | undefined,
  isDark: boolean,
  fallback: string
): string {
  if (!colorId || colorId === 'default') return fallback;
  const def = ICON_COLOR_OPTIONS.find(c => c.id === (colorId as IconColorId));
  if (!def) return fallback;
  const resolved = isDark ? def.dark : def.light;
  return resolved === 'currentColor' || !resolved ? fallback : resolved;
}

interface IconBadgeProps {
  icon?: string | null;
  color?: string | null;
  fallbackIcon?: keyof typeof Ionicons.glyphMap;
  fallbackColor?: string;
  size?: number;
}

export default function IconBadge({
  icon,
  color,
  fallbackIcon = 'folder-outline',
  fallbackColor,
  size = 18,
}: IconBadgeProps) {
  const { colors, isDark } = useTheme();
  const name = mapIconIdToIonicon(icon, fallbackIcon);
  const tint = resolveAppearanceColor(color, isDark, fallbackColor ?? colors.accent);
  return <Ionicons name={name} size={size} color={tint} />;
}
