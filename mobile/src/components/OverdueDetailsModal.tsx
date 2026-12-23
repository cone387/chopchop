import React, { useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import type { TaskRecord } from '@chopchop/shared';
import { useTheme } from '../theme/theme';

interface OverdueDetailsModalProps {
  visible: boolean;
  seriesId: string | null;
  members: TaskRecord[];
  onClose: () => void;
  onEdit: (task: TaskRecord) => void;
  onComplete: (task: TaskRecord) => void;
  onDelete: (task: TaskRecord) => void;
  onCompleteAll: (seriesId: string, ids: string[]) => Promise<void>;
  onDeleteAll: (seriesId: string, ids: string[]) => Promise<void>;
}

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function formatMonthHeader(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}年${d.getMonth() + 1}月`;
}

function formatDateRange(oldestTs: number, newestTs: number): string {
  const a = new Date(oldestTs);
  const b = new Date(newestTs);
  const fmt = (d: Date, includeYear: boolean) =>
    includeYear
      ? `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
      : `${d.getMonth() + 1}月${d.getDate()}日`;
  const sameYear = a.getFullYear() === b.getFullYear();
  return `${fmt(a, !sameYear)} — ${fmt(b, !sameYear)}`;
}

function formatTimePart(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function OverdueDetailsModal({
  visible,
  seriesId,
  members,
  onClose,
  onEdit,
  onComplete,
  onDelete,
  onCompleteAll,
  onDeleteAll,
}: OverdueDetailsModalProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);

  const ordered = useMemo(
    () => [...members].sort((a, b) => (b.dueAt ?? 0) - (a.dueAt ?? 0)),
    [members]
  );

  const monthGroups = useMemo(() => {
    const map = new Map<string, TaskRecord[]>();
    for (const task of ordered) {
      if (task.dueAt == null) continue;
      const key = formatMonthHeader(task.dueAt);
      const list = map.get(key);
      if (list) list.push(task);
      else map.set(key, [task]);
    }
    return Array.from(map.entries());
  }, [ordered]);

  if (!visible || !seriesId || ordered.length === 0) return null;

  const title = ordered[0].title;
  const oldestDue = ordered[ordered.length - 1].dueAt;
  const newestDue = ordered[0].dueAt;
  const allIds = ordered.map(t => t.id);

  const handleCompleteAll = () => {
    if (busy) return;
    Alert.alert('批量完成', `确定将这 ${ordered.length} 期逾期任务全部标记完成吗？`, [
      { text: '取消', style: 'cancel' },
      {
        text: `完成全部 ${ordered.length} 期`,
        onPress: async () => {
          setBusy(true);
          try {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            await onCompleteAll(seriesId, allIds);
            onClose();
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const handleDeleteAll = () => {
    if (busy) return;
    Alert.alert('批量删除', `确定删除这 ${ordered.length} 期逾期任务吗？移入回收站后不计入完成统计。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除全部',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            await onDeleteAll(seriesId, allIds);
            onClose();
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        style={[styles.backdrop, { backgroundColor: colors.overlay }]}
        onPress={busy ? undefined : onClose}
      >
        <Pressable
          style={[
            styles.sheet,
            {
              backgroundColor: colors.bgCard,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom + 16, 24),
            },
          ]}
          onPress={e => e.stopPropagation()}
        >
          <View style={[styles.handle, { backgroundColor: colors.border }]} />

          {/* Header */}
          <View style={styles.header}>
            <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>逾期明细</Text>
            <Pressable
              style={[styles.closeBtn, { backgroundColor: colors.bgSecondary }]}
              onPress={onClose}
              disabled={busy}
              hitSlop={8}
              accessibilityLabel="关闭逾期明细"
            >
              <Ionicons name="close" size={18} color={colors.textSecondary} />
            </Pressable>
          </View>

          {/* Series Summary Card */}
          <View style={[styles.summaryCard, { backgroundColor: colors.bgSecondary, borderColor: colors.border }]}>
            <View style={styles.summaryTop}>
              <View style={[styles.symbolBadge, { backgroundColor: colors.dangerSoft }]}>
                <Ionicons name="repeat" size={16} color={colors.danger} />
              </View>
              <View style={styles.summaryCopy}>
                <View style={styles.summaryTitleRow}>
                  <Text style={[styles.summaryTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                    {title}
                  </Text>
                  <View style={[styles.countPill, { backgroundColor: colors.dangerSoft }]}>
                    <Text style={[styles.countPillText, { color: colors.danger }]}>
                      {ordered.length} 期未完成
                    </Text>
                  </View>
                </View>
                {oldestDue != null && newestDue != null ? (
                  <Text style={[styles.summaryRange, { color: colors.textMuted }]}>
                    {formatDateRange(oldestDue, newestDue)}
                  </Text>
                ) : null}
              </View>
            </View>

            <View style={styles.bulkActions}>
              <Pressable
                style={[styles.bulkBtn, { backgroundColor: colors.successSoft, opacity: busy ? 0.6 : 1 }]}
                onPress={handleCompleteAll}
                disabled={busy}
              >
                <Ionicons name="checkmark-done-outline" size={15} color={colors.success} />
                <Text style={[styles.bulkBtnText, { color: colors.success }]}>
                  完成全部 {ordered.length} 期
                </Text>
              </Pressable>
              <Pressable
                style={[styles.bulkBtn, { backgroundColor: colors.dangerSoft, opacity: busy ? 0.6 : 1 }]}
                onPress={handleDeleteAll}
                disabled={busy}
              >
                <Ionicons name="trash-outline" size={15} color={colors.danger} />
                <Text style={[styles.bulkBtnText, { color: colors.danger }]}>删除全部</Text>
              </Pressable>
            </View>
          </View>

          {/* Monthly Occurrence List */}
          <ScrollView style={styles.listScroll} showsVerticalScrollIndicator={false}>
            {monthGroups.map(([month, list]) => (
              <View key={month} style={styles.monthSection}>
                <View style={styles.monthHeader}>
                  <Text style={[styles.monthTitle, { color: colors.textSecondary }]}>{month}</Text>
                  <Text style={[styles.monthCount, { color: colors.textMuted }]}>{list.length} 期</Text>
                </View>

                <View style={[styles.monthCard, { backgroundColor: colors.bgPrimary, borderColor: colors.border }]}>
                  {list.map((task, idx) => {
                    const due = new Date(task.dueAt!);
                    const priorityColor =
                      task.priority === 'high'
                        ? colors.priorityHigh
                        : task.priority === 'medium'
                          ? colors.priorityMedium
                          : colors.priorityLow;
                    return (
                      <View
                        key={task.id}
                        style={[
                          styles.occRow,
                          idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
                        ]}
                      >
                        <Pressable
                          hitSlop={10}
                          disabled={busy}
                          onPress={() => {
                            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            onComplete(task);
                          }}
                          accessibilityRole="checkbox"
                          accessibilityLabel={`完成 ${due.getMonth() + 1}月${due.getDate()}日 的任务`}
                        >
                          <View style={[styles.occCheckbox, { borderColor: priorityColor }]} />
                        </Pressable>

                        <View style={styles.occInfo}>
                          <View style={styles.occDateRow}>
                            <Text style={[styles.occDay, { color: colors.textPrimary }]}>
                              {due.getDate()}日
                            </Text>
                            <Text style={[styles.occSub, { color: colors.textSecondary }]}>
                              {WEEKDAY_NAMES[due.getDay()]}
                            </Text>
                            <Text style={[styles.occSub, { color: colors.danger }]}>
                              {formatTimePart(task.dueAt!)} 截止
                            </Text>
                          </View>
                          {task.title !== title ? (
                            <Text style={[styles.occTitleOverride, { color: colors.textMuted }]} numberOfLines={1}>
                              {task.title}
                            </Text>
                          ) : null}
                        </View>

                        <View style={styles.occActions}>
                          <Pressable
                            style={[styles.occIconBtn, { backgroundColor: colors.bgSecondary }]}
                            disabled={busy}
                            onPress={() => {
                              void Haptics.selectionAsync();
                              onClose();
                              onEdit(task);
                            }}
                            hitSlop={6}
                            accessibilityLabel="编辑这期任务"
                          >
                            <Ionicons name="create-outline" size={16} color={colors.textSecondary} />
                          </Pressable>
                          <Pressable
                            style={[styles.occIconBtn, { backgroundColor: colors.dangerSoft }]}
                            disabled={busy}
                            onPress={() => {
                              void Haptics.selectionAsync();
                              onDelete(task);
                            }}
                            hitSlop={6}
                            accessibilityLabel="删除这期任务"
                          >
                            <Ionicons name="trash-outline" size={16} color={colors.danger} />
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
    maxHeight: '82%',
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 10,
    marginBottom: 12,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  symbolBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryCopy: {
    flex: 1,
    gap: 3,
  },
  summaryTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  summaryTitle: {
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
  },
  countPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  countPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  summaryRange: {
    fontSize: 12,
  },
  bulkActions: {
    flexDirection: 'row',
    gap: 8,
  },
  bulkBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  bulkBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  listScroll: {
    flexGrow: 0,
  },
  monthSection: {
    marginBottom: 12,
  },
  monthHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginBottom: 6,
  },
  monthTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  monthCount: {
    fontSize: 12,
    fontWeight: '500',
  },
  monthCard: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  occRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  occCheckbox: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
  },
  occInfo: {
    flex: 1,
    gap: 2,
  },
  occDateRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 7,
  },
  occDay: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  occSub: {
    fontSize: 12,
    fontWeight: '500',
  },
  occTitleOverride: {
    fontSize: 12,
  },
  occActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  occIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
