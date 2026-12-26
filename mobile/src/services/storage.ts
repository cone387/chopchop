import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import type { AuthUser } from '@chopchop/shared';

const TOKEN_KEY = 'chopchop_device_token';
const SERVER_URL_KEY = 'chopchop_server_url';
const THEME_KEY = 'chopchop_theme_pref';
const PALETTE_KEY = 'chopchop_palette_pref';
const PUSH_TOKEN_KEY = 'chopchop_push_token';
const UI_PREF_KEY = 'chopchop_mobile_ui_pref';
const CACHED_USER_KEY = 'chopchop_cached_user';
const WELCOME_SEEN_KEY = 'chopchop_welcome_guide_seen';
const LEGAL_CONSENT_KEY = 'chopchop_legal_consent_v1';
const REMEMBERED_EMAIL_KEY = 'chopchop_remembered_email';

export type ThemePreference = 'system' | 'light' | 'dark';
export type PalettePreference = 'red' | 'default' | 'blue' | 'green' | 'orange' | 'pink' | 'purple';

const VALID_PALETTES: readonly PalettePreference[] = ['red', 'default', 'blue', 'green', 'orange', 'pink', 'purple'];

export interface MobileUIPreferences {
  viewMode: 'list' | 'board';
  sortMode: 'due' | 'priority' | 'created' | 'updated';
  groupMode: 'none' | 'priority' | 'due' | 'project' | 'field';
  boardGroupMode: 'priority' | 'due' | 'project' | 'field';
  groupFieldId: string | null;
  showDoneInLists: boolean;
  showTodayProgress: boolean;
  flattenDefaultGroup: boolean;
}

export const DEFAULT_UI_PREFS: MobileUIPreferences = {
  viewMode: 'list',
  sortMode: 'due',
  groupMode: 'none',
  boardGroupMode: 'priority',
  groupFieldId: null,
  showDoneInLists: false,
  showTodayProgress: true,
  flattenDefaultGroup: true,
};

export function getDefaultServerUrl(): string {
  const extra = Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined;
  return (extra?.apiBaseUrl || 'https://gochopchop.com').replace(/\/+$/, '');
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

export async function getPalettePreference(): Promise<PalettePreference> {
  const saved = await AsyncStorage.getItem(PALETTE_KEY);
  if (saved && VALID_PALETTES.includes(saved as PalettePreference)) {
    return saved as PalettePreference;
  }
  return 'red';
}

export async function setPalettePreference(palette: PalettePreference): Promise<void> {
  await AsyncStorage.setItem(PALETTE_KEY, palette);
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

export async function getCachedUser(): Promise<AuthUser | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHED_USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

export async function setCachedUser(user: AuthUser | null): Promise<void> {
  if (user) {
    await AsyncStorage.setItem(CACHED_USER_KEY, JSON.stringify(user));
  } else {
    await AsyncStorage.removeItem(CACHED_USER_KEY);
  }
}

export async function getWelcomeGuideSeen(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(WELCOME_SEEN_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function setWelcomeGuideSeen(seen: boolean): Promise<void> {
  if (seen) {
    await AsyncStorage.setItem(WELCOME_SEEN_KEY, '1');
  } else {
    await AsyncStorage.removeItem(WELCOME_SEEN_KEY);
  }
}

export async function getLegalConsentAgreed(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(LEGAL_CONSENT_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function setLegalConsentAgreed(agreed: boolean): Promise<void> {
  try {
    if (agreed) {
      await AsyncStorage.setItem(LEGAL_CONSENT_KEY, '1');
    } else {
      await AsyncStorage.removeItem(LEGAL_CONSENT_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export async function getRememberedEmail(): Promise<string> {
  try {
    return (await AsyncStorage.getItem(REMEMBERED_EMAIL_KEY))?.trim() || '';
  } catch {
    return '';
  }
}

export async function setRememberedEmail(email: string | null): Promise<void> {
  try {
    const normalized = email?.trim().toLowerCase() || '';
    if (normalized) {
      await AsyncStorage.setItem(REMEMBERED_EMAIL_KEY, normalized);
    } else {
      await AsyncStorage.removeItem(REMEMBERED_EMAIL_KEY);
    }
  } catch {
    // ignore storage errors
  }
}
