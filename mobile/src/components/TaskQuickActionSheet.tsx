import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  isTaskClosed,
  PRIORITY_LABELS,
  TASK_ACTIVE_STATUSES,
  TASK_STATUS_LABELS,
  type TaskPriority,
  type TaskRecord,
  type TaskStatus,
} from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { formatDueLabel } from '../utils/taskHelpers';

interface TaskQuickActionSheetProps {
  task: TaskRecord | null;
  onClose: () => void;
  onToggleComplete: (task: TaskRecord) => void;
  onSetStatus?: (task: TaskRecord, status: TaskStatus) => void;
  onPostponeTomorrow: (task: TaskRecord) => void;
  onSetPriority: (task: TaskRecord, priority: TaskPriority) => void;
  onDuplicate?: (task: TaskRecord) => void;
  onEdit: (task: TaskRecord) => void;
  onDelete: (task: TaskRecord) => void;
}

export default function TaskQuickActionSheet({
  task,
  onClose,
  onToggleComplete,
  onSetStatus,
  onPostponeTomorrow,
  onSetPriority,
  onDuplicate,
  onEdit,
  onDelete,
}: TaskQuickActionSheetProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  if (!task) return null;

  const isClosed = isTaskClosed(task);
  const dueInfo = formatDueLabel(task.dueAt);

  return (
    <Modal visible={Boolean(task)} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={onClose}>
        <Pressable
          style={[
            styles.sheet,
            {
              backgroundColor: colors.bgCard,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom + 14, 24),
            },
          ]}
          onPress={e => e.stopPropagation()}
        >
          <View style={[styles.grabHandle, { backgroundColor: colors.border }]} />

          <View style={[styles.taskHeader, { borderBottomColor: colors.divider }]}>
            <Text style={[styles.taskTitle, { color: colors.textPrimary }]} numberOfLines={2}>
              {task.title}
            </Text>
            {dueInfo ? (
              <Text
                style={[
                  styles.taskMeta,
                  { color: dueInfo.isOverdue && !isClosed ? colors.danger : colors.textMuted },
                ]}
              >
                截止：{dueInfo.text}
              </Text>
            ) : null}
          </View>

          {/* Inline Priority Switcher */}
          <View style={styles.priorityBlock}>
            <Text style={[styles.priorityLabel, { color: colors.textMuted }]}>优先级</Text>
            <View style={styles.priorityRow}>
              {(['high', 'medium', 'low'] as const).map(p => {
                const active = task.priority === p;
                const dotColor =
                  p === 'high'
                    ? colors.priorityHigh
                    : p === 'medium'
                      ? colors.priorityMedium
                      : colors.priorityLow;
                return (
                  <Pressable
                    key={p}
                    style={[
                      styles.priorityPill,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                        borderColor: active ? colors.accent : 'transparent',
                      },
                    ]}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      onClose();
                      onSetPriority(task, p);
                    }}
                  >
                    <View style={[styles.priorityDot, { backgroundColor: dotColor }]} />
                    <Text
                      style={[
                        styles.priorityText,
                        { color: active ? colors.accent : colors.textPrimary },
                        active && styles.bold,
                      ]}
                    >
                      {PRIORITY_LABELS[p]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Inline Active Status Switcher */}
          {onSetStatus ? (
            <View style={styles.priorityBlock}>
              <Text style={[styles.priorityLabel, { color: colors.textMuted }]}>推进状态</Text>
              <View style={styles.priorityRow}>
                {TASK_ACTIVE_STATUSES.map(st => {
                  const active = task.status === st;
                  const toneColor =
                    st === 'in_progress'
                      ? colors.accent
                      : st === 'waiting'
                        ? colors.warning
                        : colors.textSecondary;
                  return (
                    <Pressable
                      key={st}
                      style={[
                        styles.priorityPill,
                        {
                          backgroundColor: active
                            ? st === 'waiting'
                              ? colors.warningSoft
                              : colors.accentSoft
                            : colors.bgSecondary,
                          borderColor: active ? toneColor : 'transparent',
                        },
                      ]}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        onClose();
                        onSetStatus(task, st);
                      }}
                    >
                      <Text
                        style={[
                          styles.priorityText,
                          { color: active ? toneColor : colors.textPrimary },
                          active && styles.bold,
                        ]}
                      >
                        {TASK_STATUS_LABELS[st]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          <View style={styles.actionsList}>
            <Pressable
              style={({ pressed }) => [
                styles.actionRow,
                pressed && { backgroundColor: colors.bgSecondary },
              ]}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                onClose();
                onToggleComplete(task);
              }}
            >
              <Ionicons
                name={isClosed ? 'arrow-undo-outline' : 'checkmark-circle-outline'}
                size={20}
                color={colors.success}
              />
              <Text style={[styles.actionText, { color: colors.textPrimary }]}>
                {isClosed ? '恢复为待办' : '标记为已完成'}
              </Text>
            </Pressable>

            {onSetStatus && task.status !== 'abandoned' ? (
              <Pressable
                style={({ pressed }) => [
                  styles.actionRow,
                  pressed && { backgroundColor: colors.bgSecondary },
                ]}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  onClose();
                  onSetStatus(task, 'abandoned');
                }}
              >
                <Ionicons name="close-circle-outline" size={20} color={colors.danger} />
                <Text style={[styles.actionText, { color: colors.textPrimary }]}>放弃任务（不想做）</Text>
              </Pressable>
            ) : null}

            {onSetStatus && task.status !== 'cancelled' ? (
              <Pressable
                style={({ pressed }) => [
                  styles.actionRow,
                  pressed && { backgroundColor: colors.bgSecondary },
                ]}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  onClose();
                  onSetStatus(task, 'cancelled');
                }}
              >
                <Ionicons name="remove-circle-outline" size={20} color={colors.textSecondary} />
                <Text style={[styles.actionText, { color: colors.textPrimary }]}>取消任务（不需要）</Text>
              </Pressable>
            ) : null}

            {onSetStatus && isClosed && task.status !== 'done' ? (
              <Pressable
                style={({ pressed }) => [
                  styles.actionRow,
                  pressed && { backgroundColor: colors.bgSecondary },
                ]}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  onClose();
                  onSetStatus(task, 'done');
                }}
              >
                <Ionicons name="checkmark-circle-outline" size={20} color={colors.success} />
                <Text style={[styles.actionText, { color: colors.textPrimary }]}>改为已完成</Text>
              </Pressable>
            ) : null}

            {!isClosed ? (
              <Pressable
                style={({ pressed }) => [
                  styles.actionRow,
                  pressed && { backgroundColor: colors.bgSecondary },
                ]}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  onClose();
                  onPostponeTomorrow(task);
                }}
              >
                <Ionicons name="sunny-outline" size={20} color={colors.warning} />
                <Text style={[styles.actionText, { color: colors.textPrimary }]}>推迟到明天</Text>
              </Pressable>
            ) : null}

            {onDuplicate ? (
              <Pressable
                style={({ pressed }) => [
                  styles.actionRow,
                  pressed && { backgroundColor: colors.bgSecondary },
                ]}
                onPress={() => {
                  void Haptics.selectionAsync();
                  onClose();
                  onDuplicate(task);
                }}
              >
                <Ionicons name="copy-outline" size={20} color={colors.textPrimary} />
                <Text style={[styles.actionText, { color: colors.textPrimary }]}>复制任务</Text>
              </Pressable>
            ) : null}

            <Pressable
              style={({ pressed }) => [
                styles.actionRow,
                pressed && { backgroundColor: colors.bgSecondary },
              ]}
              onPress={() => {
                void Haptics.selectionAsync();
                onClose();
                onEdit(task);
              }}
            >
              <Ionicons name="create-outline" size={20} color={colors.accent} />
              <Text style={[styles.actionText, { color: colors.textPrimary }]}>编辑任务详情</Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.actionRow,
                pressed && { backgroundColor: colors.dangerSoft },
              ]}
              onPress={() => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                onClose();
                onDelete(task);
              }}
            >
              <Ionicons name="trash-outline" size={20} color={colors.danger} />
              <Text style={[styles.actionText, { color: colors.danger }]}>移入回收站</Text>
            </Pressable>
          </View>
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
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  grabHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 12,
  },
  taskHeader: {
    paddingHorizontal: 4,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 4,
  },
  taskTitle: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 22,
  },
  taskMeta: {
    fontSize: 12,
    fontWeight: '500',
  },
  priorityBlock: {
    paddingTop: 12,
    paddingBottom: 8,
    gap: 8,
  },
  priorityLabel: {
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 4,
  },
  priorityRow: {
    flexDirection: 'row',
    gap: 8,
  },
  priorityPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  priorityDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  priorityText: {
    fontSize: 13,
    fontWeight: '500',
  },
  bold: {
    fontWeight: '700',
  },
  actionsList: {
    marginTop: 4,
    gap: 2,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 10,
    borderRadius: 11,
  },
  actionText: {
    fontSize: 15,
    fontWeight: '600',
  },
});
