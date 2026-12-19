import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import { getDefaultServerUrl } from '../services/storage';

const HIGHLIGHTS: { icon: keyof typeof Ionicons.glyphMap; title: string; desc: string }[] = [
  {
    icon: 'flash-outline',
    title: '一句话记任务',
    desc: '「明天下午3点开周会 高优」自动识别时间和优先级',
  },
  {
    icon: 'notifications-outline',
    title: '持续提醒',
    desc: '到点持续推送，直到你真正确认或完成',
  },
  {
    icon: 'cloud-done-outline',
    title: '离线可用，多端同步',
    desc: '断网照常记录，联网自动与桌面端同步',
  },
];

export default function LoginScreen() {
  const { colors } = useTheme();
  const { serverUrl, updateServerUrl, loginWithOidc, loginWithCode, error, clearError } = useApp();

  const defaultUrl = getDefaultServerUrl();
  const isCustomInitial = serverUrl !== defaultUrl;
  const [showAdvanced, setShowAdvanced] = useState(isCustomInitial);
  const [selfHosted, setSelfHosted] = useState(isCustomInitial);
  const [urlInput, setUrlInput] = useState(serverUrl);
  const [codeInput, setCodeInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const displayError = localError || error;

  const ensureActiveServer = async (): Promise<boolean> => {
    const wanted = (selfHosted ? urlInput : defaultUrl).trim().replace(/\/+$/, '');
    if (selfHosted && !/^https?:\/\/[^\s/]+/i.test(wanted)) {
      setLocalError('请输入完整的服务器地址，例如 https://todo.example.com');
      return false;
    }
    if (wanted && wanted !== serverUrl) {
      await updateServerUrl(wanted);
    }
    return true;
  };

  const handleOidcLogin = async () => {
    setLocalError(null);
    clearError();
    setBusy(true);
    try {
      if (!(await ensureActiveServer())) return;
      await loginWithOidc();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '登录失败，请重试');
    } finally {
      setBusy(false);
    }
  };

  const handleCodeLogin = async () => {
    if (!codeInput.trim()) {
      setLocalError('请粘贴一次性登录码');
      return;
    }
    setLocalError(null);
    clearError();
    setBusy(true);
    try {
      if (!(await ensureActiveServer())) return;
      await loginWithCode(codeInput.trim());
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '登录码无效或已过期');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSelfHosted = async (next: boolean) => {
    setSelfHosted(next);
    setLocalError(null);
    clearError();
    if (!next && serverUrl !== defaultUrl) {
      setUrlInput(defaultUrl);
      setBusy(true);
      try {
        await updateServerUrl(defaultUrl);
      } catch {
        // ignore
      } finally {
        setBusy(false);
      }
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bgPrimary }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.brandBlock}>
            <Image
              source={require('../../assets/icon.png')}
              style={styles.logo}
              resizeMode="contain"
            />
            <Text style={[styles.title, { color: colors.textPrimary }]}>ChopChop</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              一个接一个，麻溜搞定。
            </Text>
          </View>

          <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            <View style={styles.highlights}>
              {HIGHLIGHTS.map(item => (
                <View
                  key={item.title}
                  style={[styles.highlightRow, { backgroundColor: colors.accentSoft }]}
                >
                  <Ionicons name={item.icon} size={18} color={colors.accent} style={styles.highlightIcon} />
                  <View style={styles.flex}>
                    <Text style={[styles.highlightTitle, { color: colors.textPrimary }]}>
                      {item.title}
                    </Text>
                    <Text style={[styles.highlightDesc, { color: colors.textSecondary }]}>
                      {item.desc}
                    </Text>
                  </View>
                </View>
              ))}
            </View>

            {displayError ? (
              <View style={[styles.errorBox, { backgroundColor: colors.dangerSoft }]}>
                <Ionicons name="alert-circle" size={18} color={colors.danger} />
                <Text style={[styles.errorText, { color: colors.danger }]}>{displayError}</Text>
              </View>
            ) : null}

            <Pressable
              style={({ pressed }) => [
                styles.primaryBtn,
                { backgroundColor: colors.accent, opacity: pressed || busy ? 0.86 : 1 },
              ]}
              onPress={handleOidcLogin}
              disabled={busy}
            >
              {busy ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <Text style={[styles.primaryBtnText, { color: colors.onAccent }]}>
                  登录 / 注册
                </Text>
              )}
            </Pressable>

            <Text style={[styles.loginHint, { color: colors.textMuted }]}>
              将在安全登录页面中完成验证，新用户可直接注册账号。
            </Text>

            <Pressable
              style={styles.advancedToggle}
              onPress={() => setShowAdvanced(v => !v)}
              accessibilityRole="button"
              accessibilityState={{ expanded: showAdvanced }}
            >
              <Text style={[styles.linkText, { color: colors.textSecondary }]}>
                {showAdvanced ? '收起高级选项' : '高级选项'}
              </Text>
              <Ionicons
                name={showAdvanced ? 'chevron-up' : 'chevron-down'}
                size={14}
                color={colors.textSecondary}
              />
            </Pressable>

            {showAdvanced ? (
              <View style={[styles.advancedBlock, { borderTopColor: colors.divider }]}>
                <Pressable
                  style={styles.checkRow}
                  onPress={() => void handleToggleSelfHosted(!selfHosted)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selfHosted }}
                >
                  <Ionicons
                    name={selfHosted ? 'checkbox' : 'square-outline'}
                    size={20}
                    color={selfHosted ? colors.accent : colors.textMuted}
                  />
                  <Text style={[styles.checkLabel, { color: colors.textPrimary }]}>
                    使用自建服务器
                  </Text>
                </Pressable>

                {selfHosted ? (
                  <View style={styles.fieldBlock}>
                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
                      服务器地址
                    </Text>
                    <TextInput
                      style={[
                        styles.input,
                        {
                          backgroundColor: colors.bgInput,
                          color: colors.textPrimary,
                          borderColor: colors.border,
                        },
                      ]}
                      value={urlInput}
                      onChangeText={setUrlInput}
                      placeholder="https://todo.example.com"
                      placeholderTextColor={colors.textMuted}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                    />
                  </View>
                ) : null}

                <View style={styles.fieldBlock}>
                  <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
                    浏览器没有自动跳回？粘贴一次性登录码
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.bgInput,
                        color: colors.textPrimary,
                        borderColor: colors.border,
                      },
                    ]}
                    value={codeInput}
                    onChangeText={setCodeInput}
                    placeholder="粘贴回调页显示的一次性登录码"
                    placeholderTextColor={colors.textMuted}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <Pressable
                    style={[
                      styles.secondaryBtn,
                      {
                        borderColor: codeInput.trim() ? colors.accent : colors.border,
                        opacity: busy || !codeInput.trim() ? 0.55 : 1,
                      },
                    ]}
                    onPress={handleCodeLogin}
                    disabled={busy || !codeInput.trim()}
                  >
                    <Text
                      style={[
                        styles.secondaryBtnText,
                        { color: codeInput.trim() ? colors.accent : colors.textSecondary },
                      ]}
                    >
                      确认登录
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 22,
  },
  brandBlock: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logo: {
    width: 72,
    height: 72,
    borderRadius: 18,
    marginBottom: 12,
  },
  title: {
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 14,
    marginTop: 4,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  highlights: {
    gap: 8,
    marginBottom: 4,
  },
  highlightRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
  },
  highlightIcon: {
    marginTop: 1,
  },
  highlightTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  highlightDesc: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  primaryBtn: {
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 16,
    fontWeight: '600',
  },
  loginHint: {
    fontSize: 12,
    textAlign: 'center',
  },
  advancedToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingTop: 4,
  },
  linkText: {
    fontSize: 12,
    fontWeight: '500',
  },
  advancedBlock: {
    borderTopWidth: 1,
    paddingTop: 12,
    gap: 12,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checkLabel: {
    fontSize: 14,
    fontWeight: '500',
  },
  fieldBlock: {
    gap: 7,
  },
  fieldLabel: {
    fontSize: 12,
  },
  input: {
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13,
  },
  secondaryBtn: {
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
