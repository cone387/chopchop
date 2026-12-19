import React, { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';
import { MOBILE_PALETTES, useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import { sendTestLocalNotification } from '../services/notifications';
import type { ThemePreference } from '../services/storage';

const INTERVAL_PRESETS = [1, 3, 5, 10, 15, 30, 60];

export default function SettingsScreen() {
  const { colors, preference, palette, setPreference, setPalette } = useTheme();
  const {
    user,
    serverUrl,
    wsConnected,
    isOffline,
    pendingSyncCount,
    syncIssues,
    setSyncIssuesOpen,
    setWelcomeGuideOpen,
    pushStatus,
    cloudSettings,
    refreshAll,
    updateServerUrl,
    updateCloudSettings,
    refreshPushRegistration,
    logout,
  } = useApp();

  const [urlDraft, setUrlDraft] = useState(serverUrl);
  const [savingUrl, setSavingUrl] = useState(false);
  const [testingPush, setTestingPush] = useState(false);

  const handleSaveServer = async () => {
    setSavingUrl(true);
    try {
      await updateServerUrl(urlDraft);
      Alert.alert('已保存', '服务器地址已更新并重新连接。');
    } catch (err) {
      Alert.alert('连接失败', err instanceof Error ? err.message : '请检查地址是否正确');
    } finally {
      setSavingUrl(false);
    }
  };

  const handleIntervalChange = async (minutes: number) => {
    try {
      await updateCloudSettings({ defaultReminderIntervalMinutes: minutes });
    } catch (err) {
      Alert.alert('保存失败', err instanceof Error ? err.message : '无法同步云端设置');
    }
  };

  const handleReregisterPush = async () => {
    setTestingPush(true);
    try {
      const status = await refreshPushRegistration();
      if (status.registeredWithServer) {
        Alert.alert('推送已注册', `Token 已绑定到服务器：\n${status.expoPushToken}`);
      } else {
        Alert.alert('推送未就绪', status.error || '请确认已开启通知权限并在真机 Development Build 中运行。');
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
    Alert.alert('退出登录', '退出后将清除本机登录状态并注销本机推送，确定继续吗？', [
      { text: '取消', style: 'cancel' },
      { text: '退出登录', style: 'destructive', onPress: () => void logout() },
    ]);
  };

  const version = Constants.expoConfig?.version ?? '0.1.0';

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bgPrimary }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: colors.divider }]}>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>设置</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Account */}
        <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
          <View style={styles.accountRow}>
            <View style={[styles.avatar, { backgroundColor: colors.accentSoft }]}>
              <Ionicons name="person" size={22} color={colors.accent} />
            </View>
            <View style={styles.flex}>
              <Text style={[styles.accountName, { color: colors.textPrimary }]}>
                {user?.name || user?.preferredUsername || 'ChopChop 用户'}
              </Text>
              <Text style={[styles.accountSub, { color: colors.textMuted }]}>
                {user?.email || user?.id}
              </Text>
            </View>
            <View
              style={[
                styles.statusBadge,
                { backgroundColor: wsConnected ? colors.successSoft : colors.warningSoft },
              ]}
            >
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: wsConnected ? colors.success : colors.warning },
                ]}
              />
              <Text
                style={[
                  styles.statusText,
                  { color: wsConnected ? colors.success : colors.warning },
                ]}
              >
                {wsConnected ? '实时已连接' : '重连中'}
              </Text>
            </View>
          </View>
        </View>

        {/* Theme */}
        <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>外观与显示</Text>
          <View style={styles.chipRow}>
            {(
              [
                { id: 'system', label: '跟随系统' },
                { id: 'light', label: '浅色' },
                { id: 'dark', label: '深色' },
              ] as { id: ThemePreference; label: string }[]
            ).map(item => {
              const active = preference === item.id;
              return (
                <Pressable
                  key={item.id}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                      borderColor: active ? colors.accent : 'transparent',
                    },
                  ]}
                  onPress={() => setPreference(item.id)}
                >
                  <Text style={{ color: active ? colors.accent : colors.textSecondary, fontWeight: '600', fontSize: 13 }}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={[styles.subLabel, { color: colors.textMuted }]}>界面强调色</Text>
          <View style={styles.chipRow}>
            {MOBILE_PALETTES.map(item => {
              const active = palette === item.id;
              return (
                <Pressable
                  key={item.id}
                  style={[
                    styles.paletteChip,
                    {
                      backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                      borderColor: active ? colors.accent : 'transparent',
                    },
                  ]}
                  onPress={() => setPalette(item.id)}
                >
                  <View style={[styles.paletteDot, { backgroundColor: item.swatch }]} />
                  <Text style={{ color: active ? colors.accent : colors.textSecondary, fontWeight: active ? '700' : '500', fontSize: 12 }}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Cloud Reminder Interval */}
        <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
            默认持续提醒间隔（云端同步）
          </Text>
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            未确认的提醒每隔以下时间会再次向你的 iPhone 和桌面端推送
          </Text>
          <View style={styles.chipRow}>
            {INTERVAL_PRESETS.map(mins => {
              const active = cloudSettings.defaultReminderIntervalMinutes === mins;
              return (
                <Pressable
                  key={mins}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                      borderColor: active ? colors.accent : 'transparent',
                    },
                  ]}
                  onPress={() => void handleIntervalChange(mins)}
                >
                  <Text style={{ color: active ? colors.accent : colors.textSecondary, fontWeight: '600', fontSize: 13 }}>
                    {mins} 分钟
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Offline Sync & Queue Status */}
        <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>同步与离线缓存</Text>
          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            状态：{isOffline ? '当前处于离线模式' : wsConnected ? '实时在线同步中' : '在线（等待实时通道重连）'}
            {pendingSyncCount > 0 ? ` · ${pendingSyncCount} 条本地更改待同步` : ''}
          </Text>
          <View style={styles.btnRow}>
            <Pressable
              style={[styles.actionBtn, { backgroundColor: colors.accentSoft }]}
              onPress={() => void refreshAll(false)}
            >
              <Ionicons name="sync-outline" size={16} color={colors.accent} />
              <Text style={[styles.actionBtnText, { color: colors.accent }]}>立即同步</Text>
            </Pressable>
            <Pressable
              style={[
                styles.actionBtn,
                { backgroundColor: syncIssues.length > 0 ? colors.dangerSoft : colors.bgSecondary },
              ]}
              onPress={() => setSyncIssuesOpen(true)}
            >
              <Ionicons
                name="alert-circle-outline"
                size={16}
                color={syncIssues.length > 0 ? colors.danger : colors.textPrimary}
              />
              <Text
                style={[
                  styles.actionBtnText,
                  { color: syncIssues.length > 0 ? colors.danger : colors.textPrimary },
                ]}
              >
                同步异常（{syncIssues.length}）
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Push Notifications Diagnostic */}
        <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>推送通知（APNs / Expo Push）</Text>
          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            状态：
            {pushStatus?.registeredWithServer
              ? '已绑定本机推送通道'
              : pushStatus?.error || '尚未注册（真机打包后自动激活）'}
          </Text>
          {pushStatus?.expoPushToken ? (
            <Text style={[styles.mono, { color: colors.textMuted }]} selectable numberOfLines={2}>
              {pushStatus.expoPushToken}
            </Text>
          ) : null}
          <View style={styles.btnRow}>
            <Pressable
              style={[styles.actionBtn, { backgroundColor: colors.accentSoft }]}
              onPress={handleReregisterPush}
              disabled={testingPush}
            >
              <Ionicons name="refresh-outline" size={16} color={colors.accent} />
              <Text style={[styles.actionBtnText, { color: colors.accent }]}>重新注册推送</Text>
            </Pressable>
            <Pressable
              style={[styles.actionBtn, { backgroundColor: colors.bgSecondary }]}
              onPress={handleTestLocal}
            >
              <Ionicons name="notifications-outline" size={16} color={colors.textPrimary} />
              <Text style={[styles.actionBtnText, { color: colors.textPrimary }]}>发一条测试通知</Text>
            </Pressable>
          </View>
        </View>

        {/* Server URL */}
        <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>服务器地址</Text>
          <View style={styles.serverRow}>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.bgInput, color: colors.textPrimary, borderColor: colors.border },
              ]}
              value={urlDraft}
              onChangeText={setUrlDraft}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
            <Pressable
              style={[styles.saveBtn, { backgroundColor: colors.accent }]}
              onPress={handleSaveServer}
              disabled={savingUrl}
            >
              <Text style={{ color: colors.onAccent, fontWeight: '600', fontSize: 13 }}>保存</Text>
            </Pressable>
          </View>
        </View>

        {/* Version & Logout */}
        <View style={styles.footerBlock}>
          <Pressable
            style={[styles.guideBtn, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
            onPress={() => setWelcomeGuideOpen(true)}
          >
            <Ionicons name="compass-outline" size={17} color={colors.accent} />
            <Text style={[styles.guideText, { color: colors.textPrimary }]}>查看新手使用引导</Text>
          </Pressable>
          <Text style={[styles.versionText, { color: colors.textMuted }]}>
            ChopChop Mobile v{version} · top.cone387.chopchop
          </Text>
          <Pressable
            style={[styles.logoutBtn, { backgroundColor: colors.dangerSoft }]}
            onPress={handleLogout}
          >
            <Ionicons name="log-out-outline" size={18} color={colors.danger} />
            <Text style={[styles.logoutText, { color: colors.danger }]}>退出登录</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '700',
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 40,
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 15,
    gap: 10,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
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
  sectionTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  hint: {
    fontSize: 12,
    lineHeight: 18,
  },
  mono: {
    fontSize: 11,
    fontFamily: 'Courier',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
  },
  subLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
  },
  paletteChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  paletteDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  actionBtn: {
    flex: 1,
    height: 38,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  serverRow: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13,
  },
  saveBtn: {
    paddingHorizontal: 16,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerBlock: {
    alignItems: 'center',
    gap: 12,
    marginTop: 8,
  },
  guideBtn: {
    width: '100%',
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  guideText: {
    fontSize: 14,
    fontWeight: '600',
  },
  versionText: {
    fontSize: 12,
  },
  logoutBtn: {
    width: '100%',
    height: 46,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  logoutText: {
    fontSize: 15,
    fontWeight: '600',
  },
});
