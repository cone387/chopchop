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

export default function LoginScreen() {
  const { colors } = useTheme();
  const { serverUrl, updateServerUrl, loginWithOidc, loginWithCode, error, clearError } = useApp();

  const [urlInput, setUrlInput] = useState(serverUrl);
  const [showServerEdit, setShowServerEdit] = useState(false);
  const [showCodeInput, setShowCodeInput] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const displayError = localError || error;

  const handleOidcLogin = async () => {
    setLocalError(null);
    clearError();
    setBusy(true);
    try {
      if (urlInput.trim() && urlInput.trim().replace(/\/+$/, '') !== serverUrl) {
        await updateServerUrl(urlInput);
      }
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
      if (urlInput.trim() && urlInput.trim().replace(/\/+$/, '') !== serverUrl) {
        await updateServerUrl(urlInput);
      }
      await loginWithCode(codeInput);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '登录码无效或已过期');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveServer = async () => {
    setLocalError(null);
    clearError();
    setBusy(true);
    try {
      await updateServerUrl(urlInput);
      setShowServerEdit(false);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '服务器地址无效');
    } finally {
      setBusy(false);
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
              多端同步待办与持续提醒
            </Text>
          </View>

          <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            {displayError ? (
              <View style={[styles.errorBox, { backgroundColor: colors.dangerSoft }]}>
                <Ionicons name="alert-circle" size={18} color={colors.danger} />
                <Text style={[styles.errorText, { color: colors.danger }]}>{displayError}</Text>
              </View>
            ) : null}

            <Pressable
              style={({ pressed }) => [
                styles.primaryBtn,
                { backgroundColor: colors.accent, opacity: pressed || busy ? 0.85 : 1 },
              ]}
              onPress={handleOidcLogin}
              disabled={busy}
            >
              {busy ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <>
                  <Ionicons name="shield-checkmark-outline" size={20} color={colors.onAccent} />
                  <Text style={[styles.primaryBtnText, { color: colors.onAccent }]}>
                    通过 Authentik 登录
                  </Text>
                </>
              )}
            </Pressable>

            <View style={styles.serverRow}>
              <Text style={[styles.serverLabel, { color: colors.textMuted }]} numberOfLines={1}>
                服务器：{serverUrl}
              </Text>
              <Pressable onPress={() => setShowServerEdit(v => !v)}>
                <Text style={[styles.linkText, { color: colors.accent }]}>
                  {showServerEdit ? '收起' : '修改'}
                </Text>
              </Pressable>
            </View>

            {showServerEdit ? (
              <View style={styles.expandBlock}>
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
                  placeholder="https://chop.cone387.top"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                />
                <Pressable
                  style={[styles.secondaryBtn, { borderColor: colors.border }]}
                  onPress={handleSaveServer}
                  disabled={busy}
                >
                  <Text style={[styles.secondaryBtnText, { color: colors.textPrimary }]}>
                    保存并连接
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <Pressable
              style={styles.codeToggle}
              onPress={() => setShowCodeInput(v => !v)}
            >
              <Text style={[styles.linkText, { color: colors.textSecondary }]}>
                {showCodeInput ? '隐藏一次性登录码' : '浏览器未自动跳转？粘贴一次性登录码'}
              </Text>
            </Pressable>

            {showCodeInput ? (
              <View style={styles.expandBlock}>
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
                  placeholder="粘贴登录回调页面中的一次性登录码"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <Pressable
                  style={[styles.secondaryBtn, { borderColor: colors.accent }]}
                  onPress={handleCodeLogin}
                  disabled={busy}
                >
                  <Text style={[styles.secondaryBtnText, { color: colors.accent }]}>
                    使用登录码登录
                  </Text>
                </Pressable>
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
    padding: 24,
  },
  brandBlock: {
    alignItems: 'center',
    marginBottom: 32,
  },
  logo: {
    width: 84,
    height: 84,
    borderRadius: 20,
    marginBottom: 14,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 15,
    marginTop: 6,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 20,
    gap: 14,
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
    height: 50,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    fontSize: 16,
    fontWeight: '600',
  },
  serverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 4,
  },
  serverLabel: {
    flex: 1,
    fontSize: 13,
  },
  linkText: {
    fontSize: 13,
    fontWeight: '500',
  },
  codeToggle: {
    alignItems: 'center',
    paddingTop: 4,
  },
  expandBlock: {
    gap: 10,
  },
  input: {
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  secondaryBtn: {
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
