import React, { createContext, useContext, useMemo, useState, useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { getThemePreference, setThemePreference, type ThemePreference } from '../services/storage';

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

const lightColors: AppColors = {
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
  accent: '#0A74DA',
  accentSoft: 'rgba(10, 116, 218, 0.12)',
  onAccent: '#FFFFFF',
  brandAzure: '#1490FF',
  brandMint: '#00C9A7',
  brandCoral: '#FF7849',
  danger: '#D92D20',
  dangerSoft: 'rgba(217, 45, 32, 0.10)',
  warning: '#D97706',
  warningSoft: 'rgba(217, 119, 6, 0.12)',
  success: '#15803D',
  successSoft: 'rgba(21, 128, 61, 0.12)',
  priorityHigh: '#E5484D',
  priorityMedium: '#F59E0B',
  priorityLow: '#3B82F6',
  tabBarBg: '#FFFFFF',
  overlay: 'rgba(15, 23, 42, 0.45)',
};

const darkColors: AppColors = {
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
  accent: '#4DABFF',
  accentSoft: 'rgba(77, 171, 255, 0.16)',
  onAccent: '#0A111A',
  brandAzure: '#4DABFF',
  brandMint: '#2EE6C5',
  brandCoral: '#FF8A65',
  danger: '#F87171',
  dangerSoft: 'rgba(248, 113, 113, 0.16)',
  warning: '#FBBF24',
  warningSoft: 'rgba(251, 191, 36, 0.16)',
  success: '#34D399',
  successSoft: 'rgba(52, 211, 153, 0.16)',
  priorityHigh: '#FF6B6B',
  priorityMedium: '#FBBF24',
  priorityLow: '#60A5FA',
  tabBarBg: '#161920',
  overlay: 'rgba(0, 0, 0, 0.65)',
};

interface ThemeContextValue {
  preference: ThemePreference;
  isDark: boolean;
  colors: AppColors;
  setPreference: (pref: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  preference: 'system',
  isDark: false,
  colors: lightColors,
  setPreference: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>('system');

  useEffect(() => {
    void getThemePreference().then(setPreferenceState);
  }, []);

  const setPreference = (pref: ThemePreference) => {
    setPreferenceState(pref);
    void setThemePreference(pref);
  };

  const isDark = preference === 'dark' || (preference === 'system' && systemScheme === 'dark');

  const value = useMemo<ThemeContextValue>(
    () => ({
      preference,
      isDark,
      colors: isDark ? darkColors : lightColors,
      setPreference,
    }),
    [preference, isDark]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
