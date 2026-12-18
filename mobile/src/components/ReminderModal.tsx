import React, { useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { PersistentReminder } from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import { formatDueLabel } from '../utils/taskHelpers';

const SNOOZE_PRESETS = [
  { label: '5 分钟', minutes: 5 },
  { label: '15 分钟', minutes: 15 },
  { label: '1 小时', minutes: 60 },
  { label: '明天', minutes: 1440 },
];

export default function ReminderModal() {
  const { colors } = useTheme();
  const {
    reminders,
    activeReminderCount,
    reminderModalOpen,
    setReminderModalOpen,
    tasks,
    setEditingTask,
    actOnReminder,
    ackAllReminders,
  } = useApp();

  const [busyId, setBusyId] = useState<string | null>(null);
  const [snoozeTargetId, setSnoozeTargetId] = useState<string | null>(null);

  const handleAction = async (
    reminder: PersistentReminder,
    action: 'ack' | 'done' | 'snooze',
    minutes?: number
  ) => {
    setBusyId(reminder.id);
    try {
      await actOnReminder(reminder.id, {
        action,
        revision: reminder.revision,
        ...(minutes !== undefined ? { minutes } : {}),
      });
      setSnoozeTargetId(null);
    } catch (err) {
      Alert.alert('操作失败', err instanceof Error ? err.message : '请稍后重试');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenTask = (reminder: PersistentReminder) => {
    const task = tasks.find(t => t.id === reminder.taskId);
    setReminderModalOpen(false);
    if (task) setEditingTask(task);
  };

  return (
    <Modal
      visible={reminderModalOpen}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={() => setReminderModalOpen(false)}
    >
      <View style={[styles.container, { backgroundColor: colors.bgPrimary }]}>
        <View style={[styles.header, { backgroundColor: colors.bgCard, borderBottomColor: colors.border }]}>
          <View style={styles.headerLeft}>
            <Ionicons name="notifications" size={20} color={colors.danger} />
            <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
              持续提醒（{activeReminderCount}）
            </Text>
          </View>
          <View style={styles.headerRight}>
            {reminders.length > 0 ? (
              <Pressable
                style={[styles.ackAllBtn, { backgroundColor: colors.bgSecondary }]}
                onPress={() => void ackAllReminders()}
              >
                <Text style={[styles.ackAllText, { color: colors.textSecondary }]}>全部知道了</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => setReminderModalOpen(false)} hitSlop={10}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </Pressable>
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.list}>
          {reminders.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="notifications-off-outline" size={44} color={colors.textMuted} />
              <Text style={[styles.emptyTitle, { color: colors.textSecondary }]}>
                当前没有待处理的持续提醒
              </Text>
              <Text style={[styles.emptySub, { color: colors.textMuted }]}>
                已设置的任务提醒到点后会持续推送，直到你确认或完成
              </Text>
            </View>
          ) : (
            reminders.map(reminder => {
              const due = formatDueLabel(reminder.dueAt);
              const isBusy = busyId === reminder.id;
              const isSnoozeOpen = snoozeTargetId === reminder.id;
              return (
                <View
                  key={reminder.id}
                  style={[
                    styles.card,
                    {
                      backgroundColor: colors.bgCard,
                      borderColor: reminder.status === 'pending' ? colors.danger : colors.border,
                    },
                  ]}
                >
                  <Pressable onPress={() => handleOpenTask(reminder)} style={styles.cardTop}>
                    <View style={styles.titleRow}>
                      <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2}>
                        {reminder.title}
                      </Text>
                      {reminder.notifyCount > 0 ? (
                        <View style={[styles.countPill, { backgroundColor: colors.dangerSoft }]}>
                          <Text style={[styles.countText, { color: colors.danger }]}>
                            第 {reminder.notifyCount} 次
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    {reminder.subtitle ? (
                      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                        子项：{reminder.subtitle}
                      </Text>
                    ) : null}
                    <View style={styles.metaRow}>
                      {due ? (
                        <Text style={[styles.metaText, { color: due.isOverdue ? colors.danger : colors.textMuted }]}>
                          截止：{due.text}
                        </Text>
                      ) : null}
                      <Text style={[styles.metaText, { color: colors.textMuted }]}>
                        间隔：每 {reminder.intervalMinutes} 分钟
                      </Text>
                      {reminder.status === 'snoozed' ? (
                        <Text style={[styles.metaText, { color: colors.warning }]}>已延后</Text>
                      ) : null}
                    </View>
                  </Pressable>

                  <View style={[styles.actions, { borderTopColor: colors.divider }]}>
                    <Pressable
                      style={[styles.actBtn, { backgroundColor: colors.successSoft }]}
                      disabled={isBusy}
                      onPress={() => void handleAction(reminder, 'done')}
                    >
                      <Ionicons name="checkmark-circle-outline" size={16} color={colors.success} />
                      <Text style={[styles.actText, { color: colors.success }]}>完成</Text>
                    </Pressable>

                    <Pressable
                      style={[styles.actBtn, { backgroundColor: colors.accentSoft }]}
                      disabled={isBusy}
                      onPress={() => void handleAction(reminder, 'ack')}
                    >
                      <Ionicons name="checkmark-outline" size={16} color={colors.accent} />
                      <Text style={[styles.actText, { color: colors.accent }]}>知道了</Text>
                    </Pressable>

                    <Pressable
                      style={[styles.actBtn, { backgroundColor: colors.warningSoft }]}
                      disabled={isBusy}
                      onPress={() => setSnoozeTargetId(isSnoozeOpen ? null : reminder.id)}
                    >
                      <Ionicons name="time-outline" size={16} color={colors.warning} />
                      <Text style={[styles.actText, { color: colors.warning }]}>延后</Text>
                    </Pressable>
                  </View>

                  {isSnoozeOpen ? (
                    <View style={[styles.snoozeRow, { borderTopColor: colors.divider }]}>
                      {SNOOZE_PRESETS.map(p => (
                        <Pressable
                          key={p.minutes}
                          style={[styles.snoozeChip, { backgroundColor: colors.bgSecondary }]}
                          disabled={isBusy}
                          onPress={() => void handleAction(reminder, 'snooze', p.minutes)}
                        >
                          <Text style={[styles.snoozeText, { color: colors.textPrimary }]}>
                            {p.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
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
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  ackAllBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  ackAllText: {
    fontSize: 12,
    fontWeight: '600',
  },
  list: {
    padding: 16,
    gap: 12,
    paddingBottom: 40,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 72,
    paddingHorizontal: 24,
    gap: 10,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  cardTop: {
    padding: 14,
    gap: 6,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 21,
  },
  countPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  countText: {
    fontSize: 11,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 13,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metaText: {
    fontSize: 12,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    padding: 10,
    borderTopWidth: 1,
  },
  actBtn: {
    flex: 1,
    height: 36,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  actText: {
    fontSize: 13,
    fontWeight: '600',
  },
  snoozeRow: {
    flexDirection: 'row',
    gap: 8,
    padding: 10,
    borderTopWidth: 1,
  },
  snoozeChip: {
    flex: 1,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  snoozeText: {
    fontSize: 12,
    fontWeight: '500',
  },
});
