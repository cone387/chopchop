import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  LayoutAnimation,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  UIManager,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import {
  isTaskClosed,
  RECURRENCE_LABELS,
  repeatDescription,
  resolveTaskKind,
  TASK_STATUS_LABELS,
  type TaskProject,
  type TaskRecord,
  type TaskSelectField,
} from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { formatTaskScheduleLabel } from '../utils/taskHelpers';
import IconBadge from './IconBadge';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  try {
    UIManager.setLayoutAnimationEnabledExperimental(true);
  } catch {
    // No-op on New Architecture (Fabric)
  }
}

interface TaskRowProps {
  task: TaskRecord;
  project?: TaskProject | null;
  fields: TaskSelectField[];
  compact?: boolean;
  overdueCount?: number;
  onPressOverdueCount?: () => void;
  onPress: () => void;
  onLongPress?: () => void;
  onToggleComplete: () => void;
  onToggleChecklistItem: (itemId: string, done: boolean) => void;
}

const BURST_DOTS = [
  { x: 0, y: -18, color: '#10B981', size: 4.5 },
  { x: 16, y: -9, color: '#E5484D', size: 4 },
  { x: 16, y: 9, color: '#F59E0B', size: 4.5 },
  { x: 0, y: 18, color: '#10B981', size: 4 },
  { x: -16, y: 9, color: '#E5484D', size: 4.5 },
  { x: -16, y: -9, color: '#3B82F6', size: 4 },
];

export default function TaskRow({
  task,
  project,
  fields,
  compact = false,
  overdueCount,
  onPressOverdueCount,
  onPress,
  onLongPress,
  onToggleComplete,
  onToggleChecklistItem,
}: TaskRowProps) {
  const { colors } = useTheme();
  const [checklistExpanded, setChecklistExpanded] = useState(false);
  const [localCompleting, setLocalCompleting] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  const checkScale = useRef(new Animated.Value(1)).current;
  const burstProgress = useRef(new Animated.Value(0)).current;
  const cardExitOpacity = useRef(new Animated.Value(1)).current;
  const cardPressScale = useRef(new Animated.Value(1)).current;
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

  const isClosed = isTaskClosed(task);
  const effectiveDone = isClosed || localCompleting;
  const effectiveStatus = localCompleting ? 'done' : task.status;

  const triggerCompleteWithAnimation = () => {
    if (localCompleting) return;
    if (reduceMotion || isClosed) {
      onToggleComplete();
      return;
    }
    setLocalCompleting(true);
    burstProgress.setValue(0);
    cardExitOpacity.setValue(1);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    Animated.parallel([
      Animated.sequence([
        Animated.timing(checkScale, { toValue: 0.78, duration: 70, useNativeDriver: true }),
        Animated.spring(checkScale, { toValue: 1, friction: 4, tension: 190, useNativeDriver: true }),
      ]),
      Animated.timing(burstProgress, {
        toValue: 1,
        duration: 320,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.delay(140),
        Animated.timing(cardExitOpacity, {
          toValue: 0.45,
          duration: 180,
          useNativeDriver: true,
        }),
      ]),
    ]).start();

    completeTimerRef.current = setTimeout(() => {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setLocalCompleting(false);
      cardExitOpacity.setValue(1);
      burstProgress.setValue(0);
      onToggleComplete();
    }, 310);
  };

  const priorityColor =
    task.priority === 'high'
      ? colors.priorityHigh
      : task.priority === 'medium'
        ? colors.priorityMedium
        : colors.priorityLow;

  const dueInfo = formatTaskScheduleLabel(task.startAt, task.dueAt);
  const checklist = task.checklist ?? [];
  const checklistDone = checklist.filter(i => i.done).length;
  const hasReminder = Boolean(task.remindAt || (task.reminders && task.reminders.length > 0));
  const hasRecurrence = task.recurrence && task.recurrence !== 'none';
  const taskKind = resolveTaskKind(task);

  const fieldBadges = fields
    .map(f => {
      const optId = task.customFields?.[f.id];
      if (!optId) return null;
      const opt = f.options.find(o => o.id === optId);
      return opt ? { id: f.id, label: `${f.name}: ${opt.name}` } : null;
    })
    .filter((b): b is { id: string; label: string } => Boolean(b));

  const ringScale = burstProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.75, 1.9],
  });
  const ringOpacity = burstProgress.interpolate({
    inputRange: [0, 0.25, 1],
    outputRange: [0, 0.75, 0],
  });

  const toggleChecklist = () => {
    if (!reduceMotion) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
    void Haptics.selectionAsync();
    setChecklistExpanded(v => !v);
  };

  return (
    <Animated.View
      style={[
        styles.rowWrap,
        compact && styles.cardCompact,
        { transform: [{ scale: cardPressScale }] },
      ]}
    >
      <Animated.View
        style={[
          styles.cardSurface,
          {
            backgroundColor: colors.bgCard,
            borderColor: localCompleting ? colors.success : colors.border,
            opacity: localCompleting ? cardExitOpacity : effectiveDone ? 0.65 : 1,
          },
        ]}
      >
        <Pressable
          style={({ pressed }) => [
            styles.mainRow,
            pressed && { backgroundColor: colors.bgSecondary },
          ]}
          onPressIn={() => {
            if (!reduceMotion && onLongPress) {
              Animated.spring(cardPressScale, {
                toValue: 0.985,
                friction: 8,
                tension: 240,
                useNativeDriver: true,
              }).start();
            }
          }}
          onPressOut={() => {
            if (!reduceMotion && onLongPress) {
              Animated.spring(cardPressScale, {
                toValue: 1,
                friction: 6,
                tension: 200,
                useNativeDriver: true,
              }).start();
            }
          }}
          onPress={onPress}
          onLongPress={
            onLongPress
              ? () => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  onLongPress();
                }
              : undefined
          }
          delayLongPress={300}
        >
          <View style={styles.checkboxAnchor}>
            {localCompleting && !reduceMotion ? (
              <View style={styles.burstLayer} pointerEvents="none">
                <Animated.View
                  style={[
                    styles.burstRing,
                    {
                      borderColor: colors.success,
                      opacity: ringOpacity,
                      transform: [{ scale: ringScale }],
                    },
                  ]}
                />
                {BURST_DOTS.map((dot, idx) => {
                  const dx = burstProgress.interpolate({ inputRange: [0, 1], outputRange: [0, dot.x] });
                  const dy = burstProgress.interpolate({ inputRange: [0, 1], outputRange: [0, dot.y] });
                  const dotOpacity = burstProgress.interpolate({
                    inputRange: [0, 0.2, 0.8, 1],
                    outputRange: [0, 1, 0.9, 0],
                  });
                  const dotScale = burstProgress.interpolate({
                    inputRange: [0, 0.3, 1],
                    outputRange: [0.4, 1.15, 0.3],
                  });
                  return (
                    <Animated.View
                      key={idx}
                      style={[
                        styles.burstDot,
                        {
                          width: dot.size,
                          height: dot.size,
                          borderRadius: dot.size / 2,
                          backgroundColor: dot.color,
                          opacity: dotOpacity,
                          transform: [{ translateX: dx }, { translateY: dy }, { scale: dotScale }],
                        },
                      ]}
                    />
                  );
                })}
              </View>
            ) : null}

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
                    borderColor:
                      effectiveStatus === 'done'
                        ? colors.success
                        : effectiveStatus === 'abandoned'
                          ? colors.danger
                          : effectiveStatus === 'cancelled'
                            ? colors.textMuted
                            : effectiveStatus === 'in_progress'
                              ? colors.accent
                              : effectiveStatus === 'waiting'
                                ? colors.warning
                                : priorityColor,
                    backgroundColor:
                      effectiveStatus === 'done'
                        ? colors.success
                        : effectiveStatus === 'abandoned'
                          ? colors.danger
                          : effectiveStatus === 'cancelled'
                            ? colors.textMuted
                            : effectiveStatus === 'waiting'
                              ? colors.warningSoft
                              : 'transparent',
                    borderStyle: effectiveStatus === 'waiting' ? 'dashed' : 'solid',
                    transform: [{ scale: checkScale }],
                  },
                ]}
              >
                {effectiveStatus === 'done' ? (
                  <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                ) : effectiveStatus === 'abandoned' ? (
                  <Ionicons name="close" size={14} color="#FFFFFF" />
                ) : effectiveStatus === 'cancelled' ? (
                  <Ionicons name="remove" size={14} color="#FFFFFF" />
                ) : effectiveStatus === 'in_progress' ? (
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent }} />
                ) : null}
              </Animated.View>
            </Pressable>
          </View>

          <View style={styles.content}>
            <View style={styles.titleRow}>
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
              {overdueCount != null && overdueCount >= 2 && onPressOverdueCount ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.overdueCountPill,
                    { backgroundColor: colors.dangerSoft, borderColor: colors.danger },
                    pressed && { opacity: 0.72 },
                  ]}
                  onPress={e => {
                    e.stopPropagation();
                    void Haptics.selectionAsync();
                    onPressOverdueCount();
                  }}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`查看 ${overdueCount} 次逾期记录`}
                >
                  <Text style={[styles.overdueCountText, { color: colors.danger }]}>
                    ×{overdueCount}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {!compact && task.note.trim().length > 0 ? (
              <Text style={[styles.note, { color: colors.textMuted }]} numberOfLines={1}>
                {task.note.trim()}
              </Text>
            ) : null}

            <View style={styles.metaRow}>
              {task.status === 'in_progress' ? (
                <View style={[styles.pill, { backgroundColor: colors.accentSoft }]}>
                  <Text style={[styles.pillText, { color: colors.accent, fontWeight: '700' }]}>
                    {TASK_STATUS_LABELS.in_progress}
                  </Text>
                </View>
              ) : task.status === 'waiting' ? (
                <View style={[styles.pill, { backgroundColor: colors.warningSoft }]}>
                  <Text style={[styles.pillText, { color: colors.warning, fontWeight: '700' }]}>
                    {TASK_STATUS_LABELS.waiting}
                  </Text>
                </View>
              ) : task.status === 'abandoned' ? (
                <View style={[styles.pill, { backgroundColor: colors.dangerSoft }]}>
                  <Text style={[styles.pillText, { color: colors.danger, fontWeight: '700' }]}>
                    {TASK_STATUS_LABELS.abandoned}
                  </Text>
                </View>
              ) : task.status === 'cancelled' ? (
                <View style={[styles.pill, { backgroundColor: colors.bgSecondary }]}>
                  <Text style={[styles.pillText, { color: colors.textMuted, fontWeight: '700' }]}>
                    {TASK_STATUS_LABELS.cancelled}
                  </Text>
                </View>
              ) : null}
              {taskKind === 'habit' ? (
                <View style={[styles.pill, { backgroundColor: colors.successSoft }]}>
                  <Text style={[styles.pillText, { color: colors.success, fontWeight: '700' }]}>习惯</Text>
                </View>
              ) : taskKind === 'idea' ? (
                <View style={[styles.pill, { backgroundColor: colors.warningSoft }]}>
                  <Text style={[styles.pillText, { color: colors.warning, fontWeight: '700' }]}>愿望</Text>
                </View>
              ) : null}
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
                  <Text style={[styles.pillText, { color: colors.textSecondary }]} numberOfLines={1}>
                    {(() => {
                      try {
                        return repeatDescription(task.recurrence, task.repeatRule);
                      } catch {
                        return RECURRENCE_LABELS[task.recurrence] ?? '重复';
                      }
                    })()}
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
                    toggleChecklist();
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
                onPress={() => {
                  void Haptics.selectionAsync();
                  onToggleChecklistItem(item.id, !item.done);
                }}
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
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  rowWrap: {
    marginBottom: 8,
    borderRadius: 14,
  },
  cardSurface: {
    borderRadius: 14,
    borderWidth: 1,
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
  checkboxAnchor: {
    position: 'relative',
    width: 22,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  burstLayer: {
    position: 'absolute',
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  burstRing: {
    position: 'absolute',
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
  },
  burstDot: {
    position: 'absolute',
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
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 21,
  },
  overdueCountPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
    marginTop: 1,
  },
  overdueCountText: {
    fontSize: 11,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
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
