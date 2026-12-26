import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import { getDefaultServerUrl } from '../services/storage';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type AuthMode = 'password' | 'otp' | 'mfa' | 'register' | 'forgot';

export default function LoginScreen() {
  const { colors } = useTheme();
  const {
    serverUrl,
    legalAgreed,
    setLegalAgreed,
    rememberedEmail,
    updateServerUrl,
    loginWithPassword,
    sendLoginOtp,
    verifyLoginOtp,
    verifyMfa,
    registerWithEmail,
    verifyRegisterOtp,
    forgotPassword,
    loginWithOidc,
    loginWithCode,
    error,
    clearError,
  } = useApp();

  const defaultUrl = getDefaultServerUrl();
  const isCustomInitial = serverUrl !== defaultUrl;
  const [mode, setMode] = useState<AuthMode>('password');
  const [email, setEmail] = useState(rememberedEmail);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [otpToken, setOtpToken] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [sendingOtp, setSendingOtp] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  const [registerToken, setRegisterToken] = useState('');
  const [registerCode, setRegisterCode] = useState('');
  const [sendingRegisterOtp, setSendingRegisterOtp] = useState(false);
  const [registerCooldown, setRegisterCooldown] = useState(0);
  const [registerLinkSent, setRegisterLinkSent] = useState(false);

  const [mfaToken, setMfaToken] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const [showAdvanced, setShowAdvanced] = useState(isCustomInitial);
  const [selfHosted, setSelfHosted] = useState(isCustomInitial);
  const [urlInput, setUrlInput] = useState(serverUrl);
  const [codeInput, setCodeInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [pendingConsentAction, setPendingConsentAction] = useState<(() => void) | null>(null);

  const passwordInputRef = useRef<TextInput>(null);
  const nameInputRef = useRef<TextInput>(null);
  const otpCodeInputRef = useRef<TextInput>(null);
  const registerCodeInputRef = useRef<TextInput>(null);

  const displayError = localError || error;
  const isPrimaryLogin = mode === 'password' || mode === 'otp';
  const activeServerUrl = ((selfHosted ? urlInput : defaultUrl).trim().replace(/\/+$/, '')) || defaultUrl;

  const prevRememberedEmailRef = useRef(rememberedEmail);
  useEffect(() => {
    if (rememberedEmail !== prevRememberedEmailRef.current) {
      prevRememberedEmailRef.current = rememberedEmail;
      setEmail(rememberedEmail);
    }
  }, [rememberedEmail]);

  const openLegalDoc = async (path: '/legal/terms' | '/legal/privacy', fromModal = false) => {
    const url = `${activeServerUrl}${path}`;
    if (fromModal) {
      // iOS UIKit cannot present SFSafariViewController over an active React Native Modal.
      void Linking.openURL(url).catch(() => {});
      return;
    }
    try {
      await WebBrowser.openBrowserAsync(url);
    } catch {
      void Linking.openURL(url).catch(() => {});
    }
  };

  const requireLegalConsent = (action: () => void) => {
    if (legalAgreed) {
      action();
      return;
    }
    setLocalError(null);
    setPendingConsentAction(() => action);
  };

  const handleConfirmLegalConsent = () => {
    const action = pendingConsentAction;
    setLegalAgreed(true);
    setPendingConsentAction(null);
    if (action) action();
  };

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown(prev => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    if (registerCooldown <= 0) return;
    const timer = setInterval(() => {
      setRegisterCooldown(prev => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [registerCooldown]);

  const handleEmailChange = (next: string) => {
    setEmail(next);
    if (otpToken) {
      setOtpToken('');
      setOtpCode('');
    }
    if (registerToken || registerLinkSent) {
      setRegisterToken('');
      setRegisterCode('');
      setRegisterLinkSent(false);
    }
  };

  const handlePasswordChange = (next: string) => {
    setPassword(next);
    if (mode === 'register' && (registerToken || registerLinkSent)) {
      setRegisterToken('');
      setRegisterCode('');
      setRegisterLinkSent(false);
    }
  };

  const switchMode = (next: AuthMode, keepNotice: string | null = null) => {
    setMode(next);
    setLocalError(null);
    setNotice(keepNotice);
    clearError();
    setPassword('');
    setShowPassword(false);
    setOtpCode('');
    setRegisterCode('');
    setRegisterToken('');
    setRegisterLinkSent(false);
    setMfaCode('');
  };

  const ensureActiveServer = async (): Promise<boolean> => {
    const wanted = (selfHosted ? urlInput : defaultUrl).trim().replace(/\/+$/, '');
    if (selfHosted && !/^https?:\/\/[^\s/]+/i.test(wanted)) {
      setLocalError('请输入完整的服务器地址，例如 https://todo.yourdomain.com');
      return false;
    }
    if (wanted && wanted !== serverUrl) {
      await updateServerUrl(wanted);
    }
    return true;
  };

  const runSendOtp = async () => {
    setLocalError(null);
    setNotice(null);
    clearError();
    const trimmed = email.trim();
    if (!EMAIL_RE.test(trimmed)) {
      setLocalError('请输入正确的邮箱地址');
      return;
    }
    setSendingOtp(true);
    try {
      if (!(await ensureActiveServer())) return;
      const res = await sendLoginOtp(trimmed);
      setOtpToken(res.otpToken);
      setCooldown(res.cooldownSeconds || 60);
      setNotice('6 位登录验证码已发送到你的邮箱，10 分钟内有效。');
      setTimeout(() => otpCodeInputRef.current?.focus(), 100);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '验证码发送失败，请稍后重试');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleSendOtp = () => {
    const trimmed = email.trim();
    if (!EMAIL_RE.test(trimmed)) {
      setLocalError('请输入正确的邮箱地址');
      return;
    }
    requireLegalConsent(() => { void runSendOtp(); });
  };

  const runSendRegisterOtp = async () => {
    setLocalError(null);
    setNotice(null);
    clearError();
    const trimmed = email.trim();
    if (!EMAIL_RE.test(trimmed)) {
      setLocalError('请输入正确的邮箱地址');
      return;
    }
    if (password.length < 8) {
      setLocalError('请先填写至少 8 位密码，再获取注册验证码');
      return;
    }
    setSendingRegisterOtp(true);
    try {
      if (!(await ensureActiveServer())) return;
      const res = await registerWithEmail({
        email: trimmed,
        name: name.trim() || undefined,
        password,
      });
      if (res.verificationMethod === 'otp' && res.registerToken) {
        setRegisterToken(res.registerToken);
        setRegisterLinkSent(false);
        setRegisterCooldown(res.cooldownSeconds || 60);
        setNotice(res.message);
        setTimeout(() => registerCodeInputRef.current?.focus(), 100);
      } else if (res.verificationMethod === 'none' || !res.requiresEmailVerification) {
        switchMode('password', res.message);
      } else {
        setRegisterToken('');
        setRegisterLinkSent(true);
        setRegisterCooldown(res.cooldownSeconds || 60);
        setNotice(res.message);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '注册验证码发送失败，请稍后重试');
    } finally {
      setSendingRegisterOtp(false);
    }
  };

  const handleSendRegisterOtp = () => {
    const trimmed = email.trim();
    if (!EMAIL_RE.test(trimmed)) {
      setLocalError('请输入正确的邮箱地址');
      return;
    }
    if (password.length < 8) {
      setLocalError('请先填写至少 8 位密码，再获取注册验证码');
      return;
    }
    requireLegalConsent(() => { void runSendRegisterOtp(); });
  };

  const runSubmit = async () => {
    setLocalError(null);
    setNotice(null);
    clearError();
    if (mode === 'register' && registerLinkSent && !registerToken) {
      switchMode('password', '激活完成后即可使用该邮箱直接登录。');
      return;
    }
    setBusy(true);
    try {
      if (!(await ensureActiveServer())) return;
      const trimmedEmail = email.trim();
      if (mode === 'password') {
        if (!EMAIL_RE.test(trimmedEmail)) {
          setLocalError('请输入正确的邮箱地址');
          return;
        }
        if (!password) {
          setLocalError('请输入密码');
          return;
        }
        const res = await loginWithPassword(trimmedEmail, password);
        if (res.mfaRequired && res.mfaToken) {
          setMfaToken(res.mfaToken);
          setMfaCode('');
          setMode('mfa');
        }
      } else if (mode === 'otp') {
        if (!EMAIL_RE.test(trimmedEmail)) {
          setLocalError('请输入正确的邮箱地址');
          return;
        }
        if (!otpToken) {
          setLocalError('请先点击获取邮箱验证码');
          return;
        }
        if (!/^\d{6}$/.test(otpCode.trim())) {
          setLocalError('请输入 6 位数字验证码');
          return;
        }
        await verifyLoginOtp(otpToken, otpCode.trim());
      } else if (mode === 'mfa') {
        if (!mfaCode.trim()) {
          setLocalError('请输入 6 位动态验证码');
          return;
        }
        await verifyMfa(mfaToken, mfaCode.trim());
      } else if (mode === 'register') {
        if (!EMAIL_RE.test(trimmedEmail) || password.length < 8) {
          setLocalError('请填写正确的邮箱地址和至少 8 位密码');
          return;
        }
        if (!registerToken) {
          setLocalError('请先点击「获取验证码」验证你的邮箱');
          return;
        }
        if (!/^\d{6}$/.test(registerCode.trim())) {
          setLocalError('请输入 6 位数字验证码');
          return;
        }
        await verifyRegisterOtp(registerToken, registerCode.trim());
      } else {
        if (!EMAIL_RE.test(trimmedEmail)) {
          setLocalError('请输入正确的邮箱地址');
          return;
        }
        const res = await forgotPassword(trimmedEmail);
        setNotice(res.message);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '操作失败，请重试');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = () => {
    if (mode === 'mfa' || mode === 'forgot' || (mode === 'register' && registerLinkSent && !registerToken)) {
      void runSubmit();
      return;
    }
    requireLegalConsent(() => { void runSubmit(); });
  };

  const runOidcLogin = async () => {
    setLocalError(null);
    setNotice(null);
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

  const handleOidcLogin = () => {
    requireLegalConsent(() => { void runOidcLogin(); });
  };

  const runCodeLogin = async () => {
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

  const handleCodeLogin = () => {
    requireLegalConsent(() => { void runCodeLogin(); });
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

  const canSendRegisterOtp = !sendingRegisterOtp && registerCooldown === 0 && Boolean(email.trim());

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
            {isPrimaryLogin ? (
              <View style={[styles.tabs, { backgroundColor: colors.bgInput, borderColor: colors.divider }]}>
                <Pressable
                  style={[
                    styles.tab,
                    mode === 'password' ? { backgroundColor: colors.bgCard } : null,
                  ]}
                  onPress={() => switchMode('password')}
                >
                  <Text
                    style={[
                      styles.tabText,
                      { color: mode === 'password' ? colors.textPrimary : colors.textSecondary },
                    ]}
                  >
                    账号密码登录
                  </Text>
                </Pressable>
                <Pressable
                  style={[
                    styles.tab,
                    mode === 'otp' ? { backgroundColor: colors.bgCard } : null,
                  ]}
                  onPress={() => switchMode('otp')}
                >
                  <Text
                    style={[
                      styles.tabText,
                      { color: mode === 'otp' ? colors.textPrimary : colors.textSecondary },
                    ]}
                  >
                    验证码登录
                  </Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.resetHeader}>
                <Text style={[styles.resetTitle, { color: colors.textPrimary }]}>
                  {mode === 'mfa' ? '两步验证' : mode === 'register' ? '注册账号' : '找回密码'}
                </Text>
                <Pressable onPress={() => switchMode('password')}>
                  <Text style={[styles.subtleLink, { color: colors.textMuted }]}>返回登录</Text>
                </Pressable>
              </View>
            )}

            {mode !== 'mfa' ? (
              <View style={styles.fieldBlock}>
                <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>邮箱</Text>
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: colors.bgInput, color: colors.textPrimary, borderColor: colors.border },
                  ]}
                  value={email}
                  onChangeText={handleEmailChange}
                  placeholder="you@gochopchop.com"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  keyboardType="email-address"
                  textContentType={mode === 'password' || mode === 'register' ? 'username' : 'emailAddress'}
                  autoComplete={mode === 'password' ? 'username' : 'email'}
                  clearButtonMode="while-editing"
                  returnKeyType={mode === 'password' || mode === 'register' ? 'next' : 'done'}
                  onSubmitEditing={() => {
                    if (mode === 'password' || mode === 'register') {
                      passwordInputRef.current?.focus();
                    }
                  }}
                />
              </View>
            ) : null}

            {mode === 'password' ? (
              <View style={styles.fieldBlock}>
                <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>密码</Text>
                <View
                  style={[
                    styles.passwordWrap,
                    { backgroundColor: colors.bgInput, borderColor: colors.border },
                  ]}
                >
                  <TextInput
                    ref={passwordInputRef}
                    style={[styles.passwordInput, { color: colors.textPrimary }]}
                    value={password}
                    onChangeText={handlePasswordChange}
                    placeholder="请输入密码"
                    placeholderTextColor={colors.textMuted}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    textContentType="password"
                    autoComplete="current-password"
                    returnKeyType="go"
                    onSubmitEditing={handleSubmit}
                  />
                  <Pressable
                    style={styles.eyeBtn}
                    onPress={() => setShowPassword(v => !v)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? '隐藏密码' : '显示密码'}
                    accessibilityState={{ selected: showPassword }}
                    testID="toggle-password-visibility"
                  >
                    <Ionicons
                      name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={20}
                      color={colors.textMuted}
                    />
                  </Pressable>
                </View>
              </View>
            ) : null}

            {mode === 'otp' ? (
              <View style={styles.fieldBlock}>
                <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>邮箱验证码</Text>
                <View style={styles.otpRow}>
                  <TextInput
                    ref={otpCodeInputRef}
                    style={[
                      styles.input,
                      styles.flex,
                      { backgroundColor: colors.bgInput, color: colors.textPrimary, borderColor: colors.border },
                    ]}
                    value={otpCode}
                    onChangeText={v => setOtpCode(v.replace(/\D/g, '').slice(0, 6))}
                    placeholder="6 位数字验证码"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    textContentType="oneTimeCode"
                    autoComplete="one-time-code"
                    maxLength={6}
                    returnKeyType="go"
                    onSubmitEditing={handleSubmit}
                  />
                  <Pressable
                    style={[
                      styles.otpBtn,
                      {
                        borderColor: colors.border,
                        backgroundColor: colors.bgInput,
                        opacity: sendingOtp || cooldown > 0 || !email.trim() ? 0.55 : 1,
                      },
                    ]}
                    disabled={sendingOtp || cooldown > 0 || !email.trim()}
                    onPress={handleSendOtp}
                  >
                    <Text style={[styles.otpBtnText, { color: colors.accent }]}>
                      {sendingOtp ? '发送中…' : cooldown > 0 ? `${cooldown}s` : '获取验证码'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {mode === 'mfa' ? (
              <View style={styles.fieldBlock}>
                <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>身份验证器动态码</Text>
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: colors.bgInput, color: colors.textPrimary, borderColor: colors.border },
                  ]}
                  value={mfaCode}
                  onChangeText={v => setMfaCode(v.replace(/\s+/g, ''))}
                  placeholder="请输入 6 位动态验证码"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="number-pad"
                  textContentType="oneTimeCode"
                  autoComplete="one-time-code"
                  returnKeyType="go"
                  onSubmitEditing={handleSubmit}
                />
              </View>
            ) : null}

            {mode === 'register' ? (
              <>
                <View style={styles.fieldBlock}>
                  <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>密码（至少 8 位）</Text>
                  <View
                    style={[
                      styles.passwordWrap,
                      { backgroundColor: colors.bgInput, borderColor: colors.border },
                    ]}
                  >
                    <TextInput
                      ref={passwordInputRef}
                      style={[styles.passwordInput, { color: colors.textPrimary }]}
                      value={password}
                      onChangeText={handlePasswordChange}
                      placeholder="请输入至少 8 位密码"
                      placeholderTextColor={colors.textMuted}
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoCorrect={false}
                      spellCheck={false}
                      textContentType="newPassword"
                      autoComplete="new-password"
                      passwordRules="minlength: 8;"
                      returnKeyType="next"
                      onSubmitEditing={() => nameInputRef.current?.focus()}
                    />
                    <Pressable
                      style={styles.eyeBtn}
                      onPress={() => setShowPassword(v => !v)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={showPassword ? '隐藏密码' : '显示密码'}
                      accessibilityState={{ selected: showPassword }}
                      testID="toggle-password-visibility"
                    >
                      <Ionicons
                        name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                        size={20}
                        color={colors.textMuted}
                      />
                    </Pressable>
                  </View>
                </View>

                <View style={styles.fieldBlock}>
                  <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>昵称（选填）</Text>
                  <TextInput
                    ref={nameInputRef}
                    style={[
                      styles.input,
                      { backgroundColor: colors.bgInput, color: colors.textPrimary, borderColor: colors.border },
                    ]}
                    value={name}
                    onChangeText={setName}
                    placeholder="怎么称呼你"
                    placeholderTextColor={colors.textMuted}
                    textContentType="nickname"
                    autoComplete="nickname"
                    maxLength={64}
                    returnKeyType="done"
                  />
                </View>

                <View style={styles.fieldBlock}>
                  <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>邮箱验证码</Text>
                  <View style={styles.otpRow}>
                    <TextInput
                      ref={registerCodeInputRef}
                      style={[
                        styles.input,
                        styles.flex,
                        { backgroundColor: colors.bgInput, color: colors.textPrimary, borderColor: colors.border },
                      ]}
                      value={registerCode}
                      onChangeText={v => setRegisterCode(v.replace(/\D/g, '').slice(0, 6))}
                      placeholder="6 位数字验证码"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="number-pad"
                      textContentType="oneTimeCode"
                      autoComplete="one-time-code"
                      maxLength={6}
                      returnKeyType="go"
                      onSubmitEditing={handleSubmit}
                    />
                    <Pressable
                      style={[
                        styles.otpBtn,
                        {
                          borderColor: colors.border,
                          backgroundColor: colors.bgInput,
                          opacity: canSendRegisterOtp ? 1 : 0.55,
                        },
                      ]}
                      disabled={!canSendRegisterOtp}
                      onPress={handleSendRegisterOtp}
                    >
                      <Text style={[styles.otpBtnText, { color: colors.accent }]}>
                        {sendingRegisterOtp
                          ? '发送中…'
                          : registerCooldown > 0
                          ? `${registerCooldown}s`
                          : '获取验证码'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </>
            ) : null}

            {notice ? (
              <View style={[styles.noticeBox, { backgroundColor: colors.accentSoft }]}>
                <Ionicons name="mail-outline" size={16} color={colors.accent} />
                <Text style={[styles.noticeText, { color: colors.textPrimary }]}>{notice}</Text>
              </View>
            ) : null}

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
              onPress={handleSubmit}
              disabled={busy}
            >
              {busy ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <Text style={[styles.primaryBtnText, { color: colors.onAccent }]}>
                  {mode === 'mfa'
                    ? '验证并登录'
                    : mode === 'register'
                    ? registerLinkSent && !registerToken
                      ? '前往登录'
                      : '完成注册并登录'
                    : mode === 'forgot'
                    ? '发送重置密码邮件'
                    : '登录'}
                </Text>
              )}
            </Pressable>

            <View style={styles.footerLinks}>
              {mode !== 'register' ? (
                <Pressable onPress={() => switchMode('register')}>
                  <Text style={[styles.subtleLink, { color: colors.textMuted }]}>注册账号</Text>
                </Pressable>
              ) : null}
              {mode !== 'forgot' ? (
                <>
                  {mode !== 'register' ? <Text style={[styles.linkDot, { color: colors.textMuted }]}>·</Text> : null}
                  <Pressable onPress={() => switchMode('forgot')}>
                    <Text style={[styles.subtleLink, { color: colors.textMuted }]}>忘记密码</Text>
                  </Pressable>
                </>
              ) : null}
              <Text style={[styles.linkDot, { color: colors.textMuted }]}>·</Text>
              <Pressable onPress={() => setShowAdvanced(v => !v)}>
                <Text style={[styles.subtleLink, { color: colors.textMuted }]}>
                  {showAdvanced ? '收起高级选项' : '高级选项'}
                </Text>
              </Pressable>
            </View>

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
                      placeholder="https://todo.yourdomain.com"
                      placeholderTextColor={colors.textMuted}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                    />
                  </View>
                ) : null}

                <Pressable
                  style={[styles.secondaryBtn, { borderColor: colors.border }]}
                  onPress={handleOidcLogin}
                  disabled={busy}
                >
                  <Text style={[styles.secondaryBtnText, { color: colors.textPrimary }]}>
                    使用浏览器 SSO 登录
                  </Text>
                </Pressable>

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

            <View style={styles.legalRow}>
              <Pressable
                style={styles.legalCheck}
                onPress={() => setLegalAgreed(!legalAgreed)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: legalAgreed }}
              >
                <Ionicons
                  name={legalAgreed ? 'checkbox' : 'square-outline'}
                  size={16}
                  color={legalAgreed ? colors.accent : colors.textMuted}
                />
                <Text style={[styles.legalText, { color: colors.textMuted }]}>已阅读并同意</Text>
              </Pressable>
              <Pressable onPress={() => void openLegalDoc('/legal/terms')}>
                <Text style={[styles.legalLink, { color: colors.textSecondary }]}>服务条款</Text>
              </Pressable>
              <Text style={[styles.legalText, { color: colors.textMuted }]}>与</Text>
              <Pressable onPress={() => void openLegalDoc('/legal/privacy')}>
                <Text style={[styles.legalLink, { color: colors.textSecondary }]}>隐私政策</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal
        visible={Boolean(pendingConsentAction)}
        transparent
        animationType="fade"
        onRequestClose={() => setPendingConsentAction(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setPendingConsentAction(null)}>
          <Pressable
            style={[styles.modalCard, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
            onPress={e => e.stopPropagation()}
          >
            <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>服务条款与隐私政策</Text>
            <Text style={[styles.modalDesc, { color: colors.textSecondary }]}>
              继续使用 ChopChop 前，请阅读并同意
              <Text style={{ color: colors.accent }} onPress={() => void openLegalDoc('/legal/terms', true)}>
                《服务条款》
              </Text>
              与
              <Text style={{ color: colors.accent }} onPress={() => void openLegalDoc('/legal/privacy', true)}>
                《隐私政策》
              </Text>
              。
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                style={[styles.modalBtn, { borderColor: colors.border }]}
                onPress={() => setPendingConsentAction(null)}
              >
                <Text style={[styles.modalBtnText, { color: colors.textPrimary }]}>取消</Text>
              </Pressable>
              <Pressable
                style={[styles.modalBtn, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                onPress={handleConfirmLegalConsent}
              >
                <Text style={[styles.modalBtnText, { color: colors.onAccent }]}>同意并继续</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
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
    marginBottom: 20,
  },
  logo: {
    width: 68,
    height: 68,
    borderRadius: 16,
    marginBottom: 10,
  },
  title: {
    fontSize: 25,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 13,
    marginTop: 4,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  tabs: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 3,
    gap: 4,
  },
  tab: {
    flex: 1,
    height: 36,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabText: {
    fontSize: 14,
    fontWeight: '600',
  },
  resetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  resetTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  otpRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  otpBtn: {
    height: 42,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  passwordWrap: {
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  passwordInput: {
    flex: 1,
    height: '100%',
    paddingLeft: 12,
    paddingRight: 6,
    fontSize: 14,
  },
  eyeBtn: {
    width: 40,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
  },
  noticeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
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
  footerLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingTop: 4,
  },
  subtleLink: {
    fontSize: 12,
    fontWeight: '500',
  },
  linkDot: {
    fontSize: 12,
    opacity: 0.55,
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
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12,
  },
  input: {
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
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
  legalRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingTop: 4,
  },
  legalCheck: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legalText: {
    fontSize: 11,
  },
  legalLink: {
    fontSize: 11,
    textDecorationLine: 'underline',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    gap: 12,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  modalDesc: {
    fontSize: 13,
    lineHeight: 20,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  modalBtn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
