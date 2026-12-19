import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  RECURRENCE_LABELS,
  type TaskProject,
  type TaskRecord,
  type TaskSelectField,
} from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { formatDueLabel } from '../utils/taskHelpers';
import IconBadge from './IconBadge';

interface TaskRowProps {
  task: TaskRecord;
  project?: TaskProject | null;
  fields: TaskSelectField[];
  compact?: boolean;
  onPress: () => void;
  onToggleComplete: () => void;
  onToggleChecklistItem: (itemId: string, done: boolean) => void;
}

export default function TaskRow({
  task,
  project,
  fields,
  compact = false,
  onPress,
  onToggleComplete,
  onToggleChecklistItem,
}: TaskRowProps) {
  const { colors } = useTheme();
  const [checklistExpanded, setChecklistExpanded] = useState(false);

  const isDone = task.status === 'done';
  const priorityColor =
    task.priority === 'high'
      ? colors.priorityHigh
      : task.priority === 'medium'
        ? colors.priorityMedium
        : colors.priorityLow;

  const dueInfo = formatDueLabel(task.dueAt);
  const checklist = task.checklist ?? [];
  const checklistDone = checklist.filter(i => i.done).length;
  const hasReminder = Boolean(task.remindAt || (task.reminders && task.reminders.length > 0));
  const hasRecurrence = task.recurrence && task.recurrence !== 'none';

  const fieldBadges = fields
    .map(f => {
      const optId = task.customFields?.[f.id];
      if (!optId) return null;
      const opt = f.options.find(o => o.id === optId);
      return opt ? { id: f.id, label: `${f.name}: ${opt.name}` } : null;
    })
    .filter((b): b is { id: string; label: string } => Boolean(b));

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.bgCard,
          borderColor: colors.border,
          opacity: isDone ? 0.65 : 1,
        },
        compact && styles.cardCompact,
      ]}
    >
      <Pressable style={styles.mainRow} onPress={onPress}>
        <Pressable
          style={[
            styles.checkbox,
            {
              borderColor: isDone ? colors.success : priorityColor,
              backgroundColor: isDone ? colors.success : 'transparent',
            },
          ]}
          hitSlop={10}
          onPress={e => {
            e.stopPropagation();
            onToggleComplete();
          }}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isDone }}
          accessibilityLabel={isDone ? '重新打开任务' : '完成任务'}
        >
          {isDone ? <Ionicons name="checkmark" size={14} color="#FFFFFF" /> : null}
        </Pressable>

        <View style={styles.content}>
          <Text
            style={[
              styles.title,
              { color: colors.textPrimary },
              isDone && styles.titleDone,
            ]}
            numberOfLines={compact ? 2 : 3}
          >
            {task.title}
          </Text>

          {!compact && task.note.trim().length > 0 ? (
            <Text style={[styles.note, { color: colors.textMuted }]} numberOfLines={1}>
              {task.note.trim()}
            </Text>
          ) : null}

          <View style={styles.metaRow}>
            {dueInfo ? (
              <View
                style={[
                  styles.pill,
                  {
                    backgroundColor:
                      dueInfo.isOverdue && !isDone
                        ? colors.dangerSoft
                        : dueInfo.isToday && !isDone
                          ? colors.accentSoft
                          : colors.bgSecondary,
                  },
                ]}
              >
                <Ionicons
                  name="calendar-outline"
                  size={12}
                  color={
                    dueInfo.isOverdue && !isDone
                      ? colors.danger
                      : dueInfo.isToday && !isDone
                        ? colors.accent
                        : colors.textSecondary
                  }
                />
                <Text
                  style={[
                    styles.pillText,
                    {
                      color:
                        dueInfo.isOverdue && !isDone
                          ? colors.danger
                          : dueInfo.isToday && !isDone
                            ? colors.accent
                            : colors.textSecondary,
                    },
                  ]}
                >
                  {dueInfo.text}
                </Text>
              </View>
            ) : null}

            {hasReminder ? (
              <View style={[styles.iconBadge, { backgroundColor: colors.warningSoft }]}>
                <Ionicons name="notifications-outline" size={12} color={colors.warning} />
              </View>
            ) : null}

            {hasRecurrence ? (
              <View style={[styles.pill, { backgroundColor: colors.bgSecondary }]}>
                <Ionicons name="repeat-outline" size={12} color={colors.textSecondary} />
                <Text style={[styles.pillText, { color: colors.textSecondary }]}>
                  {RECURRENCE_LABELS[task.recurrence] ?? '重复'}
                </Text>
              </View>
            ) : null}

            {project && !project.isDefault ? (
              <View style={[styles.pill, { backgroundColor: colors.bgSecondary }]}>
                <IconBadge
                  icon={project.icon}
                  color={project.color}
                  fallbackIcon="folder-outline"
                  fallbackColor={colors.textMuted}
                  size={11}
                />
                <Text style={[styles.pillText, { color: colors.textSecondary }]} numberOfLines={1}>
                  {project.name}
                </Text>
              </View>
            ) : null}

            {checklist.length > 0 ? (
              <Pressable
                style={[styles.pill, { backgroundColor: colors.bgSecondary }]}
                onPress={e => {
                  e.stopPropagation();
                  setChecklistExpanded(v => !v);
                }}
              >
                <Ionicons name="list-outline" size={12} color={colors.textSecondary} />
                <Text style={[styles.pillText, { color: colors.textSecondary }]}>
                  {checklistDone}/{checklist.length}
                </Text>
                <Ionicons
                  name={checklistExpanded ? 'chevron-up' : 'chevron-down'}
                  size={11}
                  color={colors.textMuted}
                />
              </Pressable>
            ) : null}

            {!compact
              ? fieldBadges.map(b => (
                  <View key={b.id} style={[styles.pill, { backgroundColor: colors.accentSoft }]}>
                    <Text style={[styles.pillText, { color: colors.accent }]} numberOfLines={1}>
                      {b.label}
                    </Text>
                  </View>
                ))
              : null}
          </View>
        </View>
      </Pressable>

      {checklistExpanded && checklist.length > 0 ? (
        <View style={[styles.checklistWrap, { borderTopColor: colors.divider }]}>
          {checklist.map(item => (
            <Pressable
              key={item.id}
              style={styles.checklistRow}
              onPress={() => onToggleChecklistItem(item.id, !item.done)}
            >
              <Ionicons
                name={item.done ? 'checkbox' : 'square-outline'}
                size={18}
                color={item.done ? colors.success : colors.textMuted}
              />
              <Text
                style={[
                  styles.checklistText,
                  { color: item.done ? colors.textMuted : colors.textPrimary },
                  item.done && styles.titleDone,
                ]}
              >
                {item.title}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 8,
    overflow: 'hidden',
  },
  cardCompact: {
    marginBottom: 8,
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  content: {
    flex: 1,
    gap: 5,
  },
  title: {
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 21,
  },
  titleDone: {
    textDecorationLine: 'line-through',
  },
  note: {
    fontSize: 13,
    lineHeight: 18,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    maxWidth: 160,
  },
  iconBadge: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
  },
  pillText: {
    fontSize: 11,
    fontWeight: '500',
  },
  checklistWrap: {
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 8,
  },
  checklistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  checklistText: {
    flex: 1,
    fontSize: 13,
  },
});
