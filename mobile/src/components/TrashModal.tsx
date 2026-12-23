import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import type { TaskTrashEntry } from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import { apiClient } from '../services/api';

interface TrashModalProps {
  visible: boolean;
  onClose: () => void;
}

function formatDeletedTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (sameYear) {
    return `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`;
  }
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

export default function TrashModal({ visible, onClose }: TrashModalProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { refreshAll, isOffline } = useApp();

  const [entries, setEntries] = useState<TaskTrashEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTrash = useCallback(async () => {
    if (isOffline) {
      setError('当前处于离线模式，联网后可查看与恢复回收站。');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await apiClient.listTrash();
      setEntries(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载回收站失败');
    } finally {
      setLoading(false);
    }
  }, [isOffline]);

  useEffect(() => {
    if (visible) {
      void loadTrash();
    }
  }, [visible, loadTrash]);

  const handleRestore = async (entry: TaskTrashEntry) => {
    setBusyId(entry.id);
    try {
      await apiClient.restoreTrash(entry.id);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setEntries(prev => prev.filter(item => item.id !== entry.id));
      void refreshAll(true);
    } catch (err) {
      Alert.alert('恢复失败', err instanceof Error ? err.message : '请稍后重试');
    } finally {
      setBusyId(null);
    }
  };

  const handlePurge = (entry: TaskTrashEntry) => {
    Alert.alert(
      '彻底删除',
      `确定永久删除「${entry.name}」吗？删除后无法恢复。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '彻底删除',
          style: 'destructive',
          onPress: async () => {
            setBusyId(entry.id);
            try {
              await apiClient.purgeTrash(entry.id);
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              setEntries(prev => prev.filter(item => item.id !== entry.id));
            } catch (err) {
              Alert.alert('删除失败', err instanceof Error ? err.message : '请稍后重试');
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.container, { backgroundColor: colors.bgPrimary, paddingTop: Math.max(insets.top, 12) }]}>
        <View style={[styles.header, { borderBottomColor: colors.divider }]}>
          <View style={styles.headerTitleRow}>
            <Ionicons name="trash-outline" size={20} color={colors.textPrimary} />
            <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>回收站</Text>
            {entries.length > 0 ? (
              <View style={[styles.countBadge, { backgroundColor: colors.bgSecondary }]}>
                <Text style={[styles.countText, { color: colors.textSecondary }]}>{entries.length}</Text>
              </View>
            ) : null}
          </View>
          <Pressable
            style={[styles.closeBtn, { backgroundColor: colors.bgSecondary }]}
            onPress={onClose}
            hitSlop={8}
            accessibilityLabel="关闭回收站"
          >
            <Ionicons name="close" size={18} color={colors.textSecondary} />
          </Pressable>
        </View>

        {error ? (
          <View style={[styles.errorBanner, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
          </View>
        ) : null}

        <ScrollView
          contentContainerStyle={[styles.list, { paddingBottom: Math.max(insets.bottom + 24, 36) }]}
          refreshControl={
            <RefreshControl refreshing={loading} onRefresh={() => void loadTrash()} tintColor={colors.accent} />
          }
        >
          {loading && entries.length === 0 ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={[styles.emptySub, { color: colors.textMuted }]}>正在加载回收站…</Text>
            </View>
          ) : entries.length === 0 ? (
            <View style={styles.centerBox}>
              <Ionicons name="checkmark-done-circle-outline" size={44} color={colors.textMuted} />
              <Text style={[styles.emptyTitle, { color: colors.textSecondary }]}>回收站为空</Text>
              <Text style={[styles.emptySub, { color: colors.textMuted }]}>
                删除的任务会暂存在这里，随时可以恢复
              </Text>
            </View>
          ) : (
            entries.map(entry => {
              const isBusy = busyId === entry.id;
              const kindLabel =
                entry.kind === 'project' ? '清单' : entry.kind === 'group' ? '分组' : '任务';
              return (
                <View
                  key={entry.id}
                  style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
                >
                  <View style={styles.cardBody}>
                    <View style={styles.titleRow}>
                      <View style={[styles.kindPill, { backgroundColor: colors.bgSecondary }]}>
                        <Text style={[styles.kindPillText, { color: colors.textSecondary }]}>
                          {kindLabel}
                        </Text>
                      </View>
                      <Text style={[styles.cardTitle, { color: colors.textPrimary }]} numberOfLines={2}>
                        {entry.name}
                      </Text>
                    </View>
                    <Text style={[styles.cardMeta, { color: colors.textMuted }]}>
                      删除于 {formatDeletedTime(entry.deletedAt)}
                      {entry.kind !== 'task' && entry.taskCount > 0 ? ` · 包含 ${entry.taskCount} 条任务` : ''}
                    </Text>
                  </View>

                  <View style={styles.cardActions}>
                    <Pressable
                      style={[
                        styles.actionBtn,
                        { backgroundColor: colors.accentSoft, opacity: isBusy ? 0.55 : 1 },
                      ]}
                      disabled={isBusy}
                      onPress={() => void handleRestore(entry)}
                    >
                      <Ionicons name="arrow-undo-outline" size={14} color={colors.accent} />
                      <Text style={[styles.actionBtnText, { color: colors.accent }]}>恢复</Text>
                    </Pressable>
                    <Pressable
                      style={[
                        styles.actionBtn,
                        { backgroundColor: colors.dangerSoft, opacity: isBusy ? 0.55 : 1 },
                      ]}
                      disabled={isBusy}
                      onPress={() => handlePurge(entry)}
                    >
                      <Ionicons name="trash-outline" size={14} color={colors.danger} />
                      <Text style={[styles.actionBtnText, { color: colors.danger }]}>彻底删除</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  countBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  countText: {
    fontSize: 12,
    fontWeight: '700',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
  },
  list: {
    padding: 16,
    gap: 10,
  },
  centerBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 13,
    gap: 10,
  },
  cardBody: {
    gap: 5,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  kindPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  kindPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  cardTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  cardMeta: {
    fontSize: 11,
  },
  cardActions: {
    flexDirection: 'row',
    gap: 8,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: 10,
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
