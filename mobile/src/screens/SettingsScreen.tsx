import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import * as Haptics from 'expo-haptics';
import * as Updates from 'expo-updates';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { MOBILE_PALETTES, useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import { sendTestLocalNotification } from '../services/notifications';
import { getDefaultServerUrl, type ThemePreference } from '../services/storage';

const INTERVAL_OPTIONS: { minutes: number; label: string }[] = [
  { minutes: 3, label: '每 3 分钟' },
  { minutes: 5, label: '每 5 分钟' },
  { minutes: 10, label: '每 10 分钟' },
  { minutes: 15, label: '每 15 分钟' },
  { minutes: 30, label: '每 30 分钟' },
  { minutes: 60, label: '每 1 小时' },
];

function formatIntervalLabel(minutes: number): string {
  if (minutes === 60) return '每 1 小时';
  return `每 ${minutes} 分钟`;
}

function formatServerHost(url: string, defaultUrl: string): string {
  if (url === defaultUrl) return '官方云端';
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { colors, isDark, preference, palette, setPreference, setPalette } = useTheme();
  const {
    user,
    serverUrl,
    wsConnected,
    isOffline,
    pendingSyncCount,
    syncIssues,
    refreshing,
    setSyncIssuesOpen,
    setTrashOpen,
    setWelcomeGuideOpen,
    pushStatus,
    cloudSettings,
    uiPrefs,
    updateUiPrefs,
    refreshAll,
    updateServerUrl,
    updateCloudSettings,
    refreshPushRegistration,
    logout,
    deleteAccount,
  } = useApp();

  const defaultUrl = getDefaultServerUrl();
  const [intervalSheetOpen, setIntervalSheetOpen] = useState(false);
  const [pushSheetOpen, setPushSheetOpen] = useState(false);
  const [serverSheetOpen, setServerSheetOpen] = useState(false);
  const [urlDraft, setUrlDraft] = useState(serverUrl);
  const [savingUrl, setSavingUrl] = useState(false);
  const [savingInterval, setSavingInterval] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    setUrlDraft(serverUrl);
  }, [serverUrl]);

  const displayName = user?.name || user?.preferredUsername || user?.email || 'ChopChop 用户';
  const avatarLetter = displayName.trim().charAt(0).toUpperCase() || 'U';
  const activePaletteMeta = MOBILE_PALETTES.find(p => p.id === palette) ?? MOBILE_PALETTES[0];
  const version = Constants.expoConfig?.version ?? '1.0.0';

  const statusMeta = isOffline
    ? { label: '离线模式', color: colors.warning, bg: colors.warningSoft }
    : syncIssues.length > 0
      ? { label: `${syncIssues.length} 项异常`, color: colors.danger, bg: colors.dangerSoft }
      : wsConnected
        ? { label: '已同步', color: colors.success, bg: colors.successSoft }
        : { label: '重连中', color: colors.warning, bg: colors.warningSoft };

  const syncSubtitle = isOffline
    ? pendingSyncCount > 0
      ? `当前离线 · ${pendingSyncCount} 项修改待同步`
      : '当前处于离线模式，联网后自动同步'
    : pendingSyncCount > 0
      ? `有 ${pendingSyncCount} 项本地更改待同步`
      : wsConnected
        ? '云端实时同步已连接'
        : '在线 · 正在重连实时通道';

  const handleSelectTheme = (next: ThemePreference) => {
    if (next === preference) return;
    void Haptics.selectionAsync();
    setPreference(next);
  };

  const handleSelectPalette = (next: typeof palette) => {
    if (next === palette) return;
    void Haptics.selectionAsync();
    setPalette(next);
  };

  const handleIntervalChange = async (minutes: number) => {
    setSavingInterval(true);
    try {
      void Haptics.selectionAsync();
      await updateCloudSettings({ defaultReminderIntervalMinutes: minutes });
      setIntervalSheetOpen(false);
    } catch (err) {
      Alert.alert('保存失败', err instanceof Error ? err.message : '无法同步云端设置');
    } finally {
      setSavingInterval(false);
    }
  };

  const handleSaveServer = async () => {
    const trimmed = urlDraft.trim().replace(/\/+$/, '');
    if (!/^https?:\/\/[^\s/]+/i.test(trimmed)) {
      Alert.alert('地址无效', '请输入以 https:// 或 http:// 开头的完整服务器地址。');
      return;
    }
    setSavingUrl(true);
    try {
      await updateServerUrl(trimmed);
      setServerSheetOpen(false);
      Alert.alert('已保存', '服务器地址已更新并重新连接。');
    } catch (err) {
      Alert.alert('连接失败', err instanceof Error ? err.message : '请检查地址是否正确');
    } finally {
      setSavingUrl(false);
    }
  };

  const handleReregisterPush = async () => {
    setTestingPush(true);
    try {
      const status = await refreshPushRegistration();
      if (status.registeredWithServer) {
        Alert.alert('推送已注册', '本机推送通道已绑定到服务器。');
      } else {
        Alert.alert('推送未就绪', status.error || '请确认已开启系统通知权限并在正式打包版本中运行。');
      }
    } finally {
      setTestingPush(false);
    }
  };

  const handleTestLocal = async () => {
    try {
      await sendTestLocalNotification();
    } catch (err) {
      Alert.alert('发送失败', err instanceof Error ? err.message : '请检查系统通知权限');
    }
  };

  const handleLogout = () => {
    const message =
      pendingSyncCount > 0
        ? `当前有 ${pendingSyncCount} 项离线修改尚未同步到服务器，退出登录后这些修改会丢失。建议联网同步后再退出。`
        : '退出后将清除本机登录状态并注销本机推送，确定继续吗？';
    Alert.alert(pendingSyncCount > 0 ? '还有修改未同步' : '退出登录', message, [
      { text: '取消', style: 'cancel' },
      {
        text: pendingSyncCount > 0 ? '仍然退出' : '退出登录',
        style: 'destructive',
        onPress: () => void logout(),
      },
    ]);
  };

  const handleCheckOtaUpdate = async () => {
    if (checkingUpdate) return;
    if (__DEV__ || !Updates.isEnabled) {
      Alert.alert('检查更新', '当前为开发模式或未启用 OTA 更新通道。');
      return;
    }
    setCheckingUpdate(true);
    try {
      const check = await Updates.checkForUpdateAsync();
      if (!check.isAvailable) {
        Alert.alert('已是最新版本', `当前版本 v${version} 已是最新。`);
        return;
      }
      Alert.alert('发现新版本', '已检测到可用的热更新，是否立即下载并重启应用？', [
        { text: '稍后', style: 'cancel' },
        {
          text: '立即更新',
          onPress: async () => {
            try {
              setCheckingUpdate(true);
              await Updates.fetchUpdateAsync();
              await Updates.reloadAsync();
            } catch (err) {
              Alert.alert('更新失败', err instanceof Error ? err.message : '请稍后重试');
            } finally {
              setCheckingUpdate(false);
            }
          },
        },
      ]);
    } catch (err) {
      Alert.alert('检查更新失败', err instanceof Error ? err.message : '请检查网络连接');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleOpenLegal = async (path: '/legal/privacy' | '/legal/terms') => {
    try {
      await WebBrowser.openBrowserAsync(`${serverUrl}${path}`);
    } catch (err) {
      Alert.alert('打开失败', err instanceof Error ? err.message : '无法打开网页');
    }
  };

  const handleDeleteAccount = () => {
    if (deletingAccount) return;
    if (isOffline) {
      Alert.alert('当前离线', '请联网后再执行永久删除账号操作。');
      return;
    }
    Alert.alert(
      '永久删除账号',
      '此操作将永久删除你在云端的所有任务、项目、分组、视图、提醒和账号数据，且无法恢复。确定要继续吗？',
      [
        { text: '取消', style: 'cancel' },
        {
          text: '继续删除',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              '最后确认',
              '删除后所有云端数据将彻底清空，无法找回。确认永久删除账号？',
              [
                { text: '我再想想', style: 'cancel' },
                {
                  text: '确认永久删除',
                  style: 'destructive',
                  onPress: async () => {
                    setDeletingAccount(true);
                    try {
                      await deleteAccount();
                    } catch (err) {
                      Alert.alert('删除失败', err instanceof Error ? err.message : '请稍后重试');
                    } finally {
                      setDeletingAccount(false);
                    }
                  },
                },
              ]
            );
          },
        },
      ]
    );
  };

  const rowPressedBg = isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(15, 23, 42, 0.04)';
  const sheetBottomPad = Math.max(insets.bottom, 20);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bgPrimary }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: colors.divider }]}>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>设置</Text>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Platform.OS === 'ios' ? insets.bottom + 92 : Math.max(insets.bottom + 24, 36) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Account Overview Card */}
        <View style={[styles.groupCard, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
          <View style={styles.accountRow}>
            <View style={[styles.avatar, { backgroundColor: colors.accentSoft }]}>
              <Text style={[styles.avatarLetter, { color: colors.accent }]}>{avatarLetter}</Text>
            </View>
            <View style={styles.accountMeta}>
              <Text
                style={[styles.accountName, { color: colors.textPrimary }]}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {displayName}
              </Text>
              <Text
                style={[styles.accountSub, { color: colors.textMuted }]}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {user?.email || user?.id}
              </Text>
            </View>
            <View style={[styles.statusBadge, { backgroundColor: statusMeta.bg }]}>
              <View style={[styles.statusDot, { backgroundColor: statusMeta.color }]} />
              <Text style={[styles.statusText, { color: statusMeta.color }]}>{statusMeta.label}</Text>
            </View>
          </View>
        </View>

        {/* Section 1: Appearance */}
        <View style={styles.sectionBlock}>
          <Text style={[styles.sectionHeader, { color: colors.textMuted }]}>外观与显示</Text>
          <View style={[styles.groupCard, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            <View style={styles.appearanceBlock}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>主题模式</Text>
              <View style={[styles.segmentTrack, { backgroundColor: colors.bgSecondary }]}>
                {(
                  [
                    { id: 'system', label: '跟随系统' },
                    { id: 'light', label: '浅色' },
                    { id: 'dark', label: '深色' },
                  ] as { id: ThemePreference; label: string }[]
                ).map(opt => {
                  const active = preference === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      style={({ pressed }) => [
                        styles.segmentBtn,
                        active && [
                          styles.segmentBtnActive,
                          { backgroundColor: colors.bgCard, borderColor: colors.border },
                        ],
                        !active && pressed && { opacity: 0.7 },
                      ]}
                      onPress={() => handleSelectTheme(opt.id)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active }}
                    >
                      <Text
                        style={[
                          styles.segmentText,
                          { color: active ? colors.textPrimary : colors.textSecondary },
                          active && styles.segmentTextActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={[styles.insetDivider, { backgroundColor: colors.divider }]} />

            <View style={styles.appearanceBlock}>
              <View style={styles.rowHeaderInline}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>界面强调色</Text>
                <Text style={[styles.rowValueMuted, { color: colors.textMuted }]}>
                  {activePaletteMeta.label}
                </Text>
              </View>
              <View style={styles.swatchRow}>
                {MOBILE_PALETTES.map(item => {
                  const active = palette === item.id;
                  return (
                    <Pressable
                      key={item.id}
                      style={({ pressed }) => [
                        styles.swatchOuter,
                        active && { borderColor: item.swatch },
                        pressed && { transform: [{ scale: 0.92 }] },
                      ]}
                      onPress={() => handleSelectPalette(item.id)}
                      accessibilityRole="radio"
                      accessibilityLabel={item.label}
                      accessibilityState={{ selected: active }}
                    >
                      <View style={[styles.swatchDot, { backgroundColor: item.swatch }]}>
                        {active ? <Ionicons name="checkmark" size={14} color="#FFFFFF" /> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={[styles.insetDivider, { backgroundColor: colors.divider }]} />

            <View style={styles.listRow}>
              <View style={[styles.rowIconBox, { backgroundColor: colors.accentSoft }]}>
                <Ionicons name="analytics-outline" size={17} color={colors.accent} />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>今日任务进度条</Text>
                <Text style={[styles.rowSub, { color: colors.textMuted }]}>
                  在「今日」视图顶部展示当日完成进度
                </Text>
              </View>
              <Switch
                value={uiPrefs.showTodayProgress}
                onValueChange={val => {
                  void Haptics.selectionAsync();
                  updateUiPrefs({ showTodayProgress: val });
                }}
                trackColor={{ false: colors.bgSecondary, true: colors.accent }}
                thumbColor="#FFFFFF"
                accessibilityLabel="在今日视图显示完成进度条"
              />
            </View>

            <View style={[styles.insetDivider, { backgroundColor: colors.divider }]} />

            {/* Flatten Default Group */}
            <View style={styles.listRow}>
              <View style={[styles.rowIconBox, { backgroundColor: colors.accentSoft }]}>
                <Ionicons name="file-tray-outline" size={17} color={colors.accent} />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>直接展示默认清单</Text>
                <Text style={[styles.rowSub, { color: colors.textMuted }]}>
                  隐藏默认分组层级，在菜单中直接平铺默认清单
                </Text>
              </View>
              <Switch
                value={uiPrefs.flattenDefaultGroup}
                onValueChange={val => {
                  void Haptics.selectionAsync();
                  updateUiPrefs({ flattenDefaultGroup: val });
                }}
                trackColor={{ false: colors.bgSecondary, true: colors.accent }}
                thumbColor="#FFFFFF"
                accessibilityLabel="直接展示默认清单并隐藏默认分组层级"
              />
            </View>
          </View>
        </View>

        {/* Section 2: Reminders & Sync */}
        <View style={styles.sectionBlock}>
          <Text style={[styles.sectionHeader, { color: colors.textMuted }]}>提醒与同步</Text>
          <View style={[styles.groupCard, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            {/* Default Reminder Interval */}
            <Pressable
              style={({ pressed }) => [styles.listRow, pressed && { backgroundColor: rowPressedBg }]}
              onPress={() => setIntervalSheetOpen(true)}
              accessibilityRole="button"
            >
              <View style={[styles.rowIconBox, { backgroundColor: colors.warningSoft }]}>
                <Ionicons name="notifications-outline" size={17} color={colors.warning} />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>默认持续提醒间隔</Text>
                <Text style={[styles.rowSub, { color: colors.textMuted }]} numberOfLines={1}>
                  到期未处理时在多端重复推送
                </Text>
              </View>
              <Text style={[styles.rowValue, { color: colors.textSecondary }]}>
                {formatIntervalLabel(cloudSettings.defaultReminderIntervalMinutes)}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </Pressable>

            <View style={[styles.rowDivider, { backgroundColor: colors.divider }]} />

            {/* Cloud Sync */}
            <View style={styles.listRow}>
              <View style={[styles.rowIconBox, { backgroundColor: colors.successSoft }]}>
                <Ionicons name="cloud-done-outline" size={17} color={colors.success} />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>云端数据同步</Text>
                <Text style={[styles.rowSub, { color: colors.textMuted }]} numberOfLines={1}>
                  {syncSubtitle}
                </Text>
              </View>
              <Pressable
                style={({ pressed }) => [
                  styles.inlineActionBtn,
                  { backgroundColor: colors.bgSecondary, opacity: pressed || refreshing ? 0.65 : 1 },
                ]}
                disabled={refreshing}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  void refreshAll(false);
                }}
              >
                {refreshing ? (
                  <ActivityIndicator size="small" color={colors.textSecondary} />
                ) : (
                  <Text style={[styles.inlineActionText, { color: colors.textPrimary }]}>同步</Text>
                )}
              </Pressable>
            </View>

            <View style={[styles.rowDivider, { backgroundColor: colors.divider }]} />

            {/* Sync Issues */}
            <Pressable
              style={({ pressed }) => [styles.listRow, pressed && { backgroundColor: rowPressedBg }]}
              onPress={() => setSyncIssuesOpen(true)}
              accessibilityRole="button"
            >
              <View
                style={[
                  styles.rowIconBox,
                  { backgroundColor: syncIssues.length > 0 ? colors.dangerSoft : colors.bgSecondary },
                ]}
              >
                <Ionicons
                  name="alert-circle-outline"
                  size={17}
                  color={syncIssues.length > 0 ? colors.danger : colors.textSecondary}
                />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>同步异常记录</Text>
              </View>
              {syncIssues.length > 0 ? (
                <View style={[styles.countPill, { backgroundColor: colors.danger }]}>
                  <Text style={styles.countPillText}>{syncIssues.length}</Text>
                </View>
              ) : (
                <Text style={[styles.rowValueMuted, { color: colors.textMuted }]}>无异常</Text>
              )}
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </Pressable>

            <View style={[styles.rowDivider, { backgroundColor: colors.divider }]} />

            {/* Push Diagnostics */}
            <Pressable
              style={({ pressed }) => [styles.listRow, pressed && { backgroundColor: rowPressedBg }]}
              onPress={() => setPushSheetOpen(true)}
              accessibilityRole="button"
            >
              <View style={[styles.rowIconBox, { backgroundColor: colors.accentSoft }]}>
                <Ionicons name="paper-plane-outline" size={16} color={colors.accent} />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>推送通道与诊断</Text>
              </View>
              <Text
                style={[
                  styles.rowValue,
                  { color: pushStatus?.registeredWithServer ? colors.success : colors.textMuted },
                ]}
              >
                {pushStatus?.registeredWithServer ? '已就绪' : '未注册'}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </Pressable>
          </View>
        </View>

        {/* Section 3: General & Advanced */}
        <View style={styles.sectionBlock}>
          <Text style={[styles.sectionHeader, { color: colors.textMuted }]}>通用与高级</Text>
          <View style={[styles.groupCard, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            <Pressable
              style={({ pressed }) => [styles.listRow, pressed && { backgroundColor: rowPressedBg }]}
              onPress={() => setTrashOpen(true)}
              accessibilityRole="button"
            >
              <View style={[styles.rowIconBox, { backgroundColor: colors.bgSecondary }]}>
                <Ionicons name="trash-outline" size={17} color={colors.textSecondary} />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>回收站</Text>
                <Text style={[styles.rowSub, { color: colors.textMuted }]} numberOfLines={1}>
                  查看、恢复或彻底清理已删除的任务
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </Pressable>

            <View style={[styles.rowDivider, { backgroundColor: colors.divider }]} />

            <Pressable
              style={({ pressed }) => [styles.listRow, pressed && { backgroundColor: rowPressedBg }]}
              onPress={() => void handleCheckOtaUpdate()}
              disabled={checkingUpdate}
              accessibilityRole="button"
            >
              <View style={[styles.rowIconBox, { backgroundColor: colors.accentSoft }]}>
                <Ionicons name="cloud-download-outline" size={17} color={colors.accent} />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>检查更新</Text>
                <Text style={[styles.rowSub, { color: colors.textMuted }]} numberOfLines={1}>
                  立即拉取最新热更新并重载应用
                </Text>
              </View>
              {checkingUpdate ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <Text style={[styles.rowValueMuted, { color: colors.textMuted }]}>v{version}</Text>
              )}
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </Pressable>

            <View style={[styles.rowDivider, { backgroundColor: colors.divider }]} />

            <Pressable
              style={({ pressed }) => [styles.listRow, pressed && { backgroundColor: rowPressedBg }]}
              onPress={() => setWelcomeGuideOpen(true)}
              accessibilityRole="button"
            >
              <View style={[styles.rowIconBox, { backgroundColor: colors.bgSecondary }]}>
                <Ionicons name="compass-outline" size={17} color={colors.textSecondary} />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>新手使用引导</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </Pressable>

            <View style={[styles.rowDivider, { backgroundColor: colors.divider }]} />

            <Pressable
              style={({ pressed }) => [styles.listRow, pressed && { backgroundColor: rowPressedBg }]}
              onPress={() => {
                setUrlDraft(serverUrl);
                setServerSheetOpen(true);
              }}
              accessibilityRole="button"
            >
              <View style={[styles.rowIconBox, { backgroundColor: colors.bgSecondary }]}>
                <Ionicons name="server-outline" size={16} color={colors.textSecondary} />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>服务器设置</Text>
              </View>
              <Text
                style={[styles.rowValue, styles.serverValue, { color: colors.textMuted }]}
                numberOfLines={1}
                ellipsizeMode="middle"
              >
                {formatServerHost(serverUrl, defaultUrl)}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </Pressable>

            <View style={[styles.rowDivider, { backgroundColor: colors.divider }]} />

            <Pressable
              style={({ pressed }) => [styles.listRow, pressed && { backgroundColor: rowPressedBg }]}
              onPress={() => void handleOpenLegal('/legal/privacy')}
              accessibilityRole="button"
            >
              <View style={[styles.rowIconBox, { backgroundColor: colors.bgSecondary }]}>
                <Ionicons name="shield-checkmark-outline" size={17} color={colors.textSecondary} />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>隐私政策</Text>
              </View>
              <Ionicons name="open-outline" size={15} color={colors.textMuted} />
            </Pressable>

            <View style={[styles.rowDivider, { backgroundColor: colors.divider }]} />

            <Pressable
              style={({ pressed }) => [styles.listRow, pressed && { backgroundColor: rowPressedBg }]}
              onPress={() => void handleOpenLegal('/legal/terms')}
              accessibilityRole="button"
            >
              <View style={[styles.rowIconBox, { backgroundColor: colors.bgSecondary }]}>
                <Ionicons name="document-text-outline" size={17} color={colors.textSecondary} />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>服务条款</Text>
              </View>
              <Ionicons name="open-outline" size={15} color={colors.textMuted} />
            </Pressable>

            <View style={[styles.rowDivider, { backgroundColor: colors.divider }]} />

            <Pressable
              style={({ pressed }) => [styles.listRow, pressed && { backgroundColor: rowPressedBg }]}
              onPress={() =>
                Alert.alert(
                  '关于 ChopChop',
                  `版本 v${version}\n一个接一个，麻溜搞定。\n跨端个人待办与持续提醒助手。`
                )
              }
              accessibilityRole="button"
            >
              <View style={[styles.rowIconBox, { backgroundColor: colors.bgSecondary }]}>
                <Ionicons name="information-circle-outline" size={17} color={colors.textSecondary} />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>关于 ChopChop</Text>
              </View>
              <Text style={[styles.rowValueMuted, { color: colors.textMuted }]}>v{version}</Text>
            </Pressable>
          </View>
        </View>

        {/* Destructive Sign-out & Account Deletion */}
        <Pressable
          style={({ pressed }) => [
            styles.logoutCard,
            {
              backgroundColor: colors.bgCard,
              borderColor: colors.border,
              opacity: pressed ? 0.72 : 1,
            },
          ]}
          onPress={handleLogout}
          accessibilityRole="button"
        >
          <Ionicons name="log-out-outline" size={18} color={colors.danger} />
          <Text style={[styles.logoutText, { color: colors.danger }]}>退出登录</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.logoutCard,
            {
              backgroundColor: colors.bgCard,
              borderColor: colors.border,
              marginTop: 10,
              opacity: pressed || deletingAccount ? 0.65 : 1,
            },
          ]}
          disabled={deletingAccount}
          onPress={handleDeleteAccount}
          accessibilityRole="button"
        >
          {deletingAccount ? (
            <ActivityIndicator size="small" color={colors.danger} />
          ) : (
            <Ionicons name="person-remove-outline" size={17} color={colors.danger} />
          )}
          <Text style={[styles.logoutText, { color: colors.danger }]}>永久删除账号</Text>
        </Pressable>
      </ScrollView>

      {/* Reminder Interval Picker Bottom Sheet */}
      <Modal
        visible={intervalSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIntervalSheetOpen(false)}
      >
        <Pressable
          style={[styles.sheetBackdrop, { backgroundColor: colors.overlay }]}
          onPress={() => setIntervalSheetOpen(false)}
        >
          <Pressable
            style={[
              styles.sheet,
              {
                backgroundColor: colors.bgCard,
                borderColor: colors.border,
                paddingBottom: sheetBottomPad,
              },
            ]}
            onPress={e => e.stopPropagation()}
          >
            <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>默认持续提醒间隔</Text>
              <Pressable onPress={() => setIntervalSheetOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color={colors.textMuted} />
              </Pressable>
            </View>
            <Text style={[styles.sheetDesc, { color: colors.textMuted }]}>
              新到期提醒在未确认前，将按此间隔向你的所有设备重复推送（云端同步）。
            </Text>
            <View style={styles.sheetList}>
              {INTERVAL_OPTIONS.map(opt => {
                const active = cloudSettings.defaultReminderIntervalMinutes === opt.minutes;
                return (
                  <Pressable
                    key={opt.minutes}
                    disabled={savingInterval}
                    style={({ pressed }) => [
                      styles.sheetOptionRow,
                      active && { backgroundColor: colors.accentSoft },
                      !active && pressed && { backgroundColor: rowPressedBg },
                    ]}
                    onPress={() => void handleIntervalChange(opt.minutes)}
                  >
                    <Text
                      style={[
                        styles.sheetOptionText,
                        { color: active ? colors.accent : colors.textPrimary },
                        active && { fontWeight: '700' },
                      ]}
                    >
                      {opt.label}
                    </Text>
                    {active ? <Ionicons name="checkmark" size={19} color={colors.accent} /> : null}
                  </Pressable>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Push Diagnostics Bottom Sheet */}
      <Modal
        visible={pushSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPushSheetOpen(false)}
      >
        <Pressable
          style={[styles.sheetBackdrop, { backgroundColor: colors.overlay }]}
          onPress={() => setPushSheetOpen(false)}
        >
          <Pressable
            style={[
              styles.sheet,
              {
                backgroundColor: colors.bgCard,
                borderColor: colors.border,
                paddingBottom: sheetBottomPad,
              },
            ]}
            onPress={e => e.stopPropagation()}
          >
            <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>推送通道与诊断</Text>
              <Pressable onPress={() => setPushSheetOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color={colors.textMuted} />
              </Pressable>
            </View>
            <View style={[styles.diagBox, { backgroundColor: colors.bgSecondary }]}>
              <Text style={[styles.diagLabel, { color: colors.textMuted }]}>当前通道状态</Text>
              <Text style={[styles.diagValue, { color: colors.textPrimary }]}>
                {pushStatus?.registeredWithServer
                  ? '已绑定本机推送通道（APNs / FCM）'
                  : pushStatus?.error || '尚未注册（真机打包后自动激活）'}
              </Text>
              {pushStatus?.expoPushToken ? (
                <>
                  <Text style={[styles.diagLabel, { color: colors.textMuted, marginTop: 8 }]}>
                    设备推送令牌
                  </Text>
                  <Text style={[styles.mono, { color: colors.textSecondary }]} selectable numberOfLines={2}>
                    {pushStatus.expoPushToken}
                  </Text>
                </>
              ) : null}
            </View>
            <View style={styles.sheetBtnRow}>
              <Pressable
                style={({ pressed }) => [
                  styles.sheetActionBtn,
                  { backgroundColor: colors.accentSoft, opacity: pressed || testingPush ? 0.7 : 1 },
                ]}
                onPress={handleReregisterPush}
                disabled={testingPush}
              >
                {testingPush ? (
                  <ActivityIndicator size="small" color={colors.accent} />
                ) : (
                  <Ionicons name="refresh-outline" size={16} color={colors.accent} />
                )}
                <Text style={[styles.sheetActionText, { color: colors.accent }]}>重新注册推送</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.sheetActionBtn,
                  { backgroundColor: colors.bgSecondary, opacity: pressed ? 0.7 : 1 },
                ]}
                onPress={handleTestLocal}
              >
                <Ionicons name="notifications-outline" size={16} color={colors.textPrimary} />
                <Text style={[styles.sheetActionText, { color: colors.textPrimary }]}>发测试通知</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Server Settings Bottom Sheet (Keyboard-safe) */}
      <Modal
        visible={serverSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setServerSheetOpen(false)}
      >
        <Pressable
          style={[styles.sheetBackdrop, { backgroundColor: colors.overlay }]}
          onPress={() => setServerSheetOpen(false)}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.sheetKeyboardWrap}
          >
            <Pressable
              style={[
                styles.sheet,
                {
                  backgroundColor: colors.bgCard,
                  borderColor: colors.border,
                  paddingBottom: sheetBottomPad,
                },
              ]}
              onPress={e => e.stopPropagation()}
            >
              <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
              <View style={styles.sheetHeader}>
                <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>服务器设置</Text>
                <Pressable onPress={() => setServerSheetOpen(false)} hitSlop={10}>
                  <Ionicons name="close" size={22} color={colors.textMuted} />
                </Pressable>
              </View>
              <Text style={[styles.sheetDesc, { color: colors.textMuted }]}>
                默认连接 ChopChop 官方云端服务，仅在自建私有服务端时修改此项。
              </Text>
              <TextInput
                style={[
                  styles.serverInput,
                  {
                    backgroundColor: colors.bgInput,
                    color: colors.textPrimary,
                    borderColor: colors.border,
                  },
                ]}
                value={urlDraft}
                onChangeText={setUrlDraft}
                placeholder={defaultUrl}
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                returnKeyType="done"
                onSubmitEditing={() => void handleSaveServer()}
              />
              {urlDraft.trim().replace(/\/+$/, '') !== defaultUrl ? (
                <Pressable
                  style={styles.resetUrlBtn}
                  onPress={() => setUrlDraft(defaultUrl)}
                >
                  <Text style={[styles.resetUrlText, { color: colors.accent }]}>
                    恢复官方默认地址
                  </Text>
                </Pressable>
              ) : null}
              <View style={styles.sheetBtnRow}>
                <Pressable
                  style={({ pressed }) => [
                    styles.sheetActionBtn,
                    { backgroundColor: colors.bgSecondary, opacity: pressed ? 0.7 : 1 },
                  ]}
                  onPress={() => setServerSheetOpen(false)}
                >
                  <Text style={[styles.sheetActionText, { color: colors.textSecondary }]}>取消</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.sheetActionBtn,
                    { backgroundColor: colors.accent, opacity: pressed || savingUrl ? 0.75 : 1 },
                  ]}
                  disabled={savingUrl}
                  onPress={() => void handleSaveServer()}
                >
                  {savingUrl ? (
                    <ActivityIndicator size="small" color={colors.onAccent} />
                  ) : (
                    <Text style={[styles.sheetActionText, { color: colors.onAccent }]}>保存并连接</Text>
                  )}
                </Pressable>
              </View>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 18,
  },
  sectionBlock: {
    gap: 7,
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 6,
    letterSpacing: 0.2,
  },
  groupCard: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    fontSize: 18,
    fontWeight: '700',
  },
  accountMeta: {
    flex: 1,
    minWidth: 0,
  },
  accountName: {
    fontSize: 16,
    fontWeight: '700',
  },
  accountSub: {
    fontSize: 12,
    marginTop: 2,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    flexShrink: 0,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  appearanceBlock: {
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 10,
  },
  insetDivider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 14,
  },
  segmentTrack: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 3,
    gap: 3,
  },
  segmentBtn: {
    flex: 1,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  segmentBtnActive: {
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '500',
  },
  segmentTextActive: {
    fontWeight: '700',
  },
  rowHeaderInline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  swatchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  swatchOuter: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 11,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 55,
  },
  rowIconBox: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: '500',
  },
  rowSub: {
    fontSize: 12,
  },
  rowValue: {
    fontSize: 13,
    fontWeight: '500',
  },
  rowValueMuted: {
    fontSize: 13,
  },
  serverValue: {
    maxWidth: 130,
  },
  inlineActionBtn: {
    minWidth: 56,
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineActionText: {
    fontSize: 12,
    fontWeight: '600',
  },
  countPill: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  logoutCard: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 2,
  },
  logoutText: {
    fontSize: 15,
    fontWeight: '600',
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheetKeyboardWrap: {
    width: '100%',
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 12,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 4,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  sheetDesc: {
    fontSize: 13,
    lineHeight: 19,
  },
  sheetList: {
    gap: 4,
  },
  sheetOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 11,
  },
  sheetOptionText: {
    fontSize: 15,
    fontWeight: '500',
  },
  diagBox: {
    borderRadius: 12,
    padding: 14,
    gap: 4,
  },
  diagLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  diagValue: {
    fontSize: 13,
    lineHeight: 19,
  },
  mono: {
    fontSize: 11,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
    lineHeight: 16,
  },
  serverInput: {
    height: 44,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  resetUrlBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 2,
  },
  resetUrlText: {
    fontSize: 12,
    fontWeight: '600',
  },
  sheetBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  sheetActionBtn: {
    flex: 1,
    height: 44,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  sheetActionText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
