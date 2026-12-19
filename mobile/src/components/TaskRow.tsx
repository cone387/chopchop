import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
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
  onPostponeTomorrow?: () => void;
  onDelete?: () => void;
}

const COMPLETE_SWIPE_THRESHOLD = 68;
const OPEN_ACTIONS_THRESHOLD = -52;

export default function TaskRow({
  task,
  project,
  fields,
  compact = false,
  onPress,
  onToggleComplete,
  onToggleChecklistItem,
  onPostponeTomorrow,
  onDelete,
}: TaskRowProps) {
  const { colors } = useTheme();
  const [checklistExpanded, setChecklistExpanded] = useState(false);
  const [localCompleting, setLocalCompleting] = useState(false);
  const [actionsRevealed, setActionsRevealed] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  const checkScale = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const swipeOffsetRef = useRef(0);
  const crossedThresholdRef = useRef(false);
  const completeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(enabled => {
        if (mounted) setReduceMotion(Boolean(enabled));
      })
      .catch(() => {});
    return () => {
      mounted = false;
      if (completeTimerRef.current) clearTimeout(completeTimerRef.current);
    };
  }, []);

  const isDone = task.status === 'done';
  const effectiveDone = isDone || localCompleting;
  const leftTrayWidth = !isDone && onPostponeTomorrow && onDelete ? 140 : onDelete || (!isDone && onPostponeTomorrow) ? 72 : 0;
  const swipeEnabled = !compact && (Boolean(onToggleComplete) || leftTrayWidth > 0);

  const animateSwipeTo = (toValue: number) => {
    swipeOffsetRef.current = toValue;
    setActionsRevealed(toValue < 0);
    if (reduceMotion) {
      translateX.setValue(toValue);
      return;
    }
    Animated.spring(translateX, {
      toValue,
      useNativeDriver: true,
      bounciness: 4,
      speed: 20,
    }).start();
  };

  const closeSwipeActions = () => {
    if (swipeOffsetRef.current !== 0) animateSwipeTo(0);
  };

  const triggerCompleteWithAnimation = () => {
    if (localCompleting) return;
    closeSwipeActions();
    if (reduceMotion || isDone) {
      onToggleComplete();
      return;
    }
    setLocalCompleting(true);
    Animated.sequence([
      Animated.timing(checkScale, { toValue: 0.82, duration: 75, useNativeDriver: true }),
      Animated.spring(checkScale, { toValue: 1, friction: 4, tension: 180, useNativeDriver: true }),
    ]).start();
    completeTimerRef.current = setTimeout(() => {
      setLocalCompleting(false);
      onToggleComplete();
    }, 220);
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) => {
          if (!swipeEnabled || localCompleting) return false;
          return Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.45;
        },
        onPanResponderGrant: () => {
          crossedThresholdRef.current = false;
        },
        onPanResponderMove: (_, gesture) => {
          const raw = swipeOffsetRef.current + gesture.dx;
          const maxRight = 96;
          const minLeft = leftTrayWidth > 0 ? -(leftTrayWidth + 18) : 0;
          const clamped = Math.max(minLeft, Math.min(maxRight, raw));
          translateX.setValue(clamped);

          if (clamped >= COMPLETE_SWIPE_THRESHOLD && !crossedThresholdRef.current) {
            crossedThresholdRef.current = true;
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          } else if (clamped < COMPLETE_SWIPE_THRESHOLD && crossedThresholdRef.current) {
            crossedThresholdRef.current = false;
          }
        },
        onPanResponderRelease: (_, gesture) => {
          const finalX = swipeOffsetRef.current + gesture.dx;
          if (finalX >= COMPLETE_SWIPE_THRESHOLD) {
            animateSwipeTo(0);
            triggerCompleteWithAnimation();
            return;
          }
          if (leftTrayWidth > 0 && finalX <= OPEN_ACTIONS_THRESHOLD) {
            animateSwipeTo(-leftTrayWidth);
            return;
          }
          animateSwipeTo(0);
        },
        onPanResponderTerminate: () => {
          animateSwipeTo(0);
        },
      }),
    [swipeEnabled, localCompleting, leftTrayWidth, reduceMotion, isDone]
  );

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

  const cardInner = (
    <Animated.View
      {...(swipeEnabled ? panResponder.panHandlers : {})}
      style={[
        styles.cardSurface,
        {
          backgroundColor: colors.bgCard,
          borderColor: localCompleting ? colors.success : colors.border,
          opacity: effectiveDone ? 0.65 : 1,
          transform: [{ translateX }],
        },
      ]}
    >
      <Pressable
        style={styles.mainRow}
        onPress={() => {
          if (actionsRevealed) {
            closeSwipeActions();
            return;
          }
          onPress();
        }}
      >
        <Pressable
          hitSlop={10}
          onPress={e => {
            e.stopPropagation();
            triggerCompleteWithAnimation();
          }}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: effectiveDone }}
          accessibilityLabel={effectiveDone ? '重新打开任务' : '完成任务'}
        >
          <Animated.View
            style={[
              styles.checkbox,
              {
                borderColor: effectiveDone ? colors.success : priorityColor,
                backgroundColor: effectiveDone ? colors.success : 'transparent',
                transform: [{ scale: checkScale }],
              },
            ]}
          >
            {effectiveDone ? <Ionicons name="checkmark" size={14} color="#FFFFFF" /> : null}
          </Animated.View>
        </Pressable>

        <View style={styles.content}>
          <Text
            style={[
              styles.title,
              { color: effectiveDone ? colors.textMuted : colors.textPrimary },
              effectiveDone && styles.titleDone,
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
                      dueInfo.isOverdue && !effectiveDone
                        ? colors.dangerSoft
                        : dueInfo.isToday && !effectiveDone
                          ? colors.accentSoft
                          : colors.bgSecondary,
                  },
                ]}
              >
                <Ionicons
                  name="calendar-outline"
                  size={12}
                  color={
                    dueInfo.isOverdue && !effectiveDone
                      ? colors.danger
                      : dueInfo.isToday && !effectiveDone
                        ? colors.accent
                        : colors.textSecondary
                  }
                />
                <Text
                  style={[
                    styles.pillText,
                    {
                      color:
                        dueInfo.isOverdue && !effectiveDone
                          ? colors.danger
                          : dueInfo.isToday && !effectiveDone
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
                style={[
                  styles.pill,
                  {
                    backgroundColor:
                      checklistDone === checklist.length ? colors.successSoft : colors.bgSecondary,
                  },
                ]}
                onPress={e => {
                  e.stopPropagation();
                  setChecklistExpanded(v => !v);
                }}
              >
                <Ionicons
                  name="list-outline"
                  size={12}
                  color={checklistDone === checklist.length ? colors.success : colors.textSecondary}
                />
                <Text
                  style={[
                    styles.pillText,
                    {
                      color:
                        checklistDone === checklist.length ? colors.success : colors.textSecondary,
                    },
                  ]}
                >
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
    </Animated.View>
  );

  if (!swipeEnabled) {
    return <View style={[styles.rowWrap, compact && styles.cardCompact]}>{cardInner}</View>;
  }

  return (
    <View style={styles.rowWrap}>
      {/* Background swipe rails */}
      <View style={styles.swipeBackdrop} pointerEvents="box-none">
        <View style={[styles.swipeLeftRail, { backgroundColor: colors.successSoft }]}>
          <Ionicons
            name={isDone ? 'arrow-undo-outline' : 'checkmark-circle'}
            size={18}
            color={colors.success}
          />
          <Text style={[styles.swipeRailText, { color: colors.success }]}>
            {isDone ? '恢复' : '完成'}
          </Text>
        </View>

        {leftTrayWidth > 0 ? (
          <View style={styles.swipeRightTray}>
            {!isDone && onPostponeTomorrow ? (
              <Pressable
                style={[styles.swipeActionBtn, { backgroundColor: colors.warning }]}
                onPress={() => {
                  closeSwipeActions();
                  onPostponeTomorrow();
                }}
                accessibilityRole="button"
                accessibilityLabel={`将 ${task.title} 推迟到明天`}
              >
                <Ionicons name="sunny-outline" size={16} color="#FFFFFF" />
                <Text style={styles.swipeActionText}>明天</Text>
              </Pressable>
            ) : null}
            {onDelete ? (
              <Pressable
                style={[styles.swipeActionBtn, { backgroundColor: colors.danger }]}
                onPress={() => {
                  closeSwipeActions();
                  onDelete();
                }}
                accessibilityRole="button"
                accessibilityLabel={`删除 ${task.title}`}
              >
                <Ionicons name="trash-outline" size={16} color="#FFFFFF" />
                <Text style={styles.swipeActionText}>删除</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>

      {cardInner}
    </View>
  );
}

const styles = StyleSheet.create({
  rowWrap: {
    position: 'relative',
    marginBottom: 8,
    borderRadius: 14,
    overflow: 'hidden',
  },
  cardSurface: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  cardCompact: {
    marginBottom: 8,
  },
  swipeBackdrop: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'space-between',
    borderRadius: 14,
  },
  swipeLeftRail: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 16,
  },
  swipeRailText: {
    fontSize: 13,
    fontWeight: '700',
  },
  swipeRightTray: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  swipeActionBtn: {
    width: 70,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  swipeActionText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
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
