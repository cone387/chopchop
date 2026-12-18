import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';

const TOKEN_KEY = 'chopchop_device_token';
const SERVER_URL_KEY = 'chopchop_server_url';
const THEME_KEY = 'chopchop_theme_pref';
const PUSH_TOKEN_KEY = 'chopchop_push_token';
const UI_PREF_KEY = 'chopchop_mobile_ui_pref';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface MobileUIPreferences {
  viewMode: 'list' | 'board';
  sortMode: 'due' | 'priority' | 'created' | 'updated';
  groupMode: 'none' | 'priority' | 'due' | 'project';
  boardGroupMode: 'priority' | 'due' | 'project';
  showDoneInLists: boolean;
}

export const DEFAULT_UI_PREFS: MobileUIPreferences = {
  viewMode: 'list',
  sortMode: 'due',
  groupMode: 'none',
  boardGroupMode: 'priority',
  showDoneInLists: false,
};

export function getDefaultServerUrl(): string {
  const extra = Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined;
  return (extra?.apiBaseUrl || 'https://chop.cone387.top').replace(/\/+$/, '');
}

export async function getStoredToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    return AsyncStorage.getItem(TOKEN_KEY);
  }
}

export async function setStoredToken(token: string | null): Promise<void> {
  try {
    if (token) {
      await SecureStore.setItemAsync(TOKEN_KEY, token);
    } else {
      await SecureStore.deleteItemAsync(TOKEN_KEY);
    }
  } catch {
    if (token) {
      await AsyncStorage.setItem(TOKEN_KEY, token);
    } else {
      await AsyncStorage.removeItem(TOKEN_KEY);
    }
  }
}

export async function getStoredServerUrl(): Promise<string> {
  const saved = await AsyncStorage.getItem(SERVER_URL_KEY);
  return (saved || getDefaultServerUrl()).replace(/\/+$/, '');
}

export async function setStoredServerUrl(url: string): Promise<string> {
  const normalized = url.trim().replace(/\/+$/, '') || getDefaultServerUrl();
  await AsyncStorage.setItem(SERVER_URL_KEY, normalized);
  return normalized;
}

export async function getThemePreference(): Promise<ThemePreference> {
  const saved = await AsyncStorage.getItem(THEME_KEY);
  if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  return 'system';
}

export async function setThemePreference(pref: ThemePreference): Promise<void> {
  await AsyncStorage.setItem(THEME_KEY, pref);
}

export async function getStoredPushToken(): Promise<string | null> {
  return AsyncStorage.getItem(PUSH_TOKEN_KEY);
}

export async function setStoredPushToken(token: string | null): Promise<void> {
  if (token) {
    await AsyncStorage.setItem(PUSH_TOKEN_KEY, token);
  } else {
    await AsyncStorage.removeItem(PUSH_TOKEN_KEY);
  }
}

export async function getMobileUIPrefs(): Promise<MobileUIPreferences> {
  try {
    const raw = await AsyncStorage.getItem(UI_PREF_KEY);
    if (!raw) return DEFAULT_UI_PREFS;
    return { ...DEFAULT_UI_PREFS, ...(JSON.parse(raw) as Partial<MobileUIPreferences>) };
  } catch {
    return DEFAULT_UI_PREFS;
  }
}

export async function setMobileUIPrefs(prefs: MobileUIPreferences): Promise<void> {
  await AsyncStorage.setItem(UI_PREF_KEY, JSON.stringify(prefs));
}
