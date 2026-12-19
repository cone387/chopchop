import React, { createContext, useContext, useMemo, useState, useEffect } from 'react';
import { useColorScheme } from 'react-native';
import {
  getPalettePreference,
  getThemePreference,
  setPalettePreference,
  setThemePreference,
  type PalettePreference,
  type ThemePreference,
} from '../services/storage';

export interface AppColors {
  bgPrimary: string;
  bgSecondary: string;
  bgCard: string;
  bgElevated: string;
  bgInput: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  border: string;
  divider: string;
  accent: string;
  accentSoft: string;
  onAccent: string;
  brandAzure: string;
  brandMint: string;
  brandCoral: string;
  danger: string;
  dangerSoft: string;
  warning: string;
  warningSoft: string;
  success: string;
  successSoft: string;
  priorityHigh: string;
  priorityMedium: string;
  priorityLow: string;
  tabBarBg: string;
  overlay: string;
}

export const MOBILE_PALETTES: { id: PalettePreference; label: string; swatch: string }[] = [
  { id: 'red', label: 'ChopChop 红', swatch: '#E5484D' },
  { id: 'default', label: '经典蓝', swatch: '#0A74DA' },
  { id: 'blue', label: '钴蓝', swatch: '#2563EB' },
  { id: 'green', label: '翠绿', swatch: '#15803D' },
  { id: 'orange', label: '暖橙', swatch: '#C2410C' },
  { id: 'pink', label: '樱粉', swatch: '#D6336C' },
  { id: 'purple', label: '暮光紫', swatch: '#6C5CE7' },
];

interface PaletteTokens {
  light: Pick<AppColors, 'accent' | 'accentSoft' | 'onAccent'>;
  dark: Pick<AppColors, 'accent' | 'accentSoft' | 'onAccent'>;
}

const PALETTE_TOKENS: Record<PalettePreference, PaletteTokens> = {
  red: {
    light: { accent: '#E5484D', accentSoft: 'rgba(229, 72, 77, 0.12)', onAccent: '#FFFFFF' },
    dark: { accent: '#FF6B70', accentSoft: 'rgba(255, 107, 112, 0.18)', onAccent: '#1F0A0C' },
  },
  default: {
    light: { accent: '#0A74DA', accentSoft: 'rgba(10, 116, 218, 0.12)', onAccent: '#FFFFFF' },
    dark: { accent: '#4DABFF', accentSoft: 'rgba(77, 171, 255, 0.16)', onAccent: '#0A111A' },
  },
  blue: {
    light: { accent: '#2563EB', accentSoft: 'rgba(37, 99, 235, 0.12)', onAccent: '#FFFFFF' },
    dark: { accent: '#7CA9FF', accentSoft: 'rgba(124, 169, 255, 0.18)', onAccent: '#0D1B36' },
  },
  green: {
    light: { accent: '#15803D', accentSoft: 'rgba(21, 128, 61, 0.12)', onAccent: '#FFFFFF' },
    dark: { accent: '#4ADE80', accentSoft: 'rgba(74, 222, 128, 0.18)', onAccent: '#082412' },
  },
  orange: {
    light: { accent: '#C2410C', accentSoft: 'rgba(194, 65, 12, 0.12)', onAccent: '#FFFFFF' },
    dark: { accent: '#FFA94D', accentSoft: 'rgba(255, 169, 77, 0.18)', onAccent: '#2B1404' },
  },
  pink: {
    light: { accent: '#D6336C', accentSoft: 'rgba(214, 51, 108, 0.12)', onAccent: '#FFFFFF' },
    dark: { accent: '#F783AC', accentSoft: 'rgba(247, 131, 172, 0.18)', onAccent: '#2B0C18' },
  },
  purple: {
    light: { accent: '#6C5CE7', accentSoft: 'rgba(108, 92, 231, 0.12)', onAccent: '#FFFFFF' },
    dark: { accent: '#A69AFF', accentSoft: 'rgba(166, 154, 255, 0.18)', onAccent: '#16122E' },
  },
};

const baseLightColors: AppColors = {
  bgPrimary: '#F5F7FA',
  bgSecondary: '#ECEFF4',
  bgCard: '#FFFFFF',
  bgElevated: '#FFFFFF',
  bgInput: '#F2F4F7',
  textPrimary: '#171717',
  textSecondary: '#525866',
  textMuted: '#868C98',
  border: 'rgba(15, 23, 42, 0.09)',
  divider: 'rgba(15, 23, 42, 0.06)',
  ...PALETTE_TOKENS.red.light,
  brandAzure: '#1490FF',
  brandMint: '#16A34A',
  brandCoral: '#F59E0B',
  danger: '#D92D20',
  dangerSoft: 'rgba(217, 45, 32, 0.10)',
  warning: '#D97706',
  warningSoft: 'rgba(217, 119, 6, 0.12)',
  success: '#15803D',
  successSoft: 'rgba(21, 128, 61, 0.12)',
  priorityHigh: '#E5484D',
  priorityMedium: '#F59E0B',
  priorityLow: '#868C98',
  tabBarBg: '#FFFFFF',
  overlay: 'rgba(15, 23, 42, 0.45)',
};

const baseDarkColors: AppColors = {
  bgPrimary: '#0F1115',
  bgSecondary: '#161920',
  bgCard: '#1B1F27',
  bgElevated: '#232833',
  bgInput: '#14171D',
  textPrimary: '#F3F4F6',
  textSecondary: '#B4BAC6',
  textMuted: '#7E8696',
  border: 'rgba(255, 255, 255, 0.09)',
  divider: 'rgba(255, 255, 255, 0.06)',
  ...PALETTE_TOKENS.red.dark,
  brandAzure: '#4DABFF',
  brandMint: '#34D399',
  brandCoral: '#FBBF24',
  danger: '#F87171',
  dangerSoft: 'rgba(248, 113, 113, 0.16)',
  warning: '#FBBF24',
  warningSoft: 'rgba(251, 191, 36, 0.16)',
  success: '#34D399',
  successSoft: 'rgba(52, 211, 153, 0.16)',
  priorityHigh: '#FF6B6B',
  priorityMedium: '#FBBF24',
  priorityLow: '#7E8696',
  tabBarBg: '#161920',
  overlay: 'rgba(0, 0, 0, 0.65)',
};

interface ThemeContextValue {
  preference: ThemePreference;
  palette: PalettePreference;
  isDark: boolean;
  colors: AppColors;
  setPreference: (pref: ThemePreference) => void;
  setPalette: (palette: PalettePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  preference: 'system',
  palette: 'red',
  isDark: false,
  colors: baseLightColors,
  setPreference: () => {},
  setPalette: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  const [palette, setPaletteState] = useState<PalettePreference>('red');

  useEffect(() => {
    void getThemePreference().then(setPreferenceState);
    void getPalettePreference().then(setPaletteState);
  }, []);

  const setPreference = (pref: ThemePreference) => {
    setPreferenceState(pref);
    void setThemePreference(pref);
  };

  const setPalette = (next: PalettePreference) => {
    setPaletteState(next);
    void setPalettePreference(next);
  };

  const isDark = preference === 'dark' || (preference === 'system' && systemScheme === 'dark');

  const value = useMemo<ThemeContextValue>(() => {
    const tokens = PALETTE_TOKENS[palette] ?? PALETTE_TOKENS.red;
    const base = isDark ? baseDarkColors : baseLightColors;
    const accentPatch = isDark ? tokens.dark : tokens.light;
    return {
      preference,
      palette,
      isDark,
      colors: { ...base, ...accentPatch },
      setPreference,
      setPalette,
    };
  }, [preference, palette, isDark]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
