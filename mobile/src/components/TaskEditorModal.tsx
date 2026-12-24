import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import {
  formatLunarDay,
  isTaskActive,
  isTaskActiveStatus,
  isTaskClosed,
  lunarDateAt,
  PRIORITY_LABELS,
  RECURRENCE_LABELS,
  repeatDescription,
  repeatRuleFor,
  resolveDefaultTaskKind,
  resolveTaskKind,
  TASK_ACTIVE_STATUSES,
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  type RepeatFrequency,
  type TaskChecklistItem,
  type TaskCreateInput,
  type TaskKind,
  type TaskPriority,
  type TaskRecord,
  type TaskRecurrence,
  type TaskRepeatRule,
  type TaskStatus,
  type TaskUpdateInput,
} from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import { endOfDay, formatDueLabel, startOfDay } from '../utils/taskHelpers';
import IconBadge from './IconBadge';

export interface TaskEditorSeed {
  title?: string;
  note?: string;
  priority?: TaskPriority;
  startAt?: number | null;
  dueAt?: number | null;
  projectId?: string | null;
  recurrence?: TaskRecurrence;
  repeatRule?: TaskRepeatRule | null;
  reminderTimes?: number[];
  checklist?: { title: string }[];
}

interface TaskEditorModalProps {
  visible: boolean;
  task: TaskRecord | null;
  seed?: TaskEditorSeed | null;
  onClose: () => void;
}

const RECURRENCE_OPTIONS: TaskRecurrence[] = [
  'none',
  'daily',
  'weekdays',
  'weekends',
  'legalWorkdays',
  'legalHolidays',
  'weekly',
  'monthly',
  'yearly',
  'lunarMonthly',
  'lunarYearly',
  'ebbinghaus',
  'custom',
];

const MOBILE_REMIND_PRESETS: { label: string; offsetMs: number }[] = [
  { label: '截止时', offsetMs: 0 },
  { label: '提前 5 分', offsetMs: 5 * 60_000 },
  { label: '提前 10 分', offsetMs: 10 * 60_000 },
  { label: '提前 30 分', offsetMs: 30 * 60_000 },
  { label: '提前 1 小时', offsetMs: 60 * 60_000 },
  { label: '提前 1 天', offsetMs: 24 * 60 * 60_000 },
];

const CUSTOM_FREQUENCIES: { id: RepeatFrequency; label: string }[] = [
  { id: 'minutely', label: '分钟' },
  { id: 'hourly', label: '小时' },
  { id: 'daily', label: '天' },
  { id: 'weekly', label: '周' },
  { id: 'monthly', label: '月' },
  { id: 'yearly', label: '年' },
  { id: 'lunarMonthly', label: '农历月' },
  { id: 'lunarYearly', label: '农历年' },
];

const WEEKDAY_CHIPS = [
  { id: 1, label: '一' },
  { id: 2, label: '二' },
  { id: 3, label: '三' },
  { id: 4, label: '四' },
  { id: 5, label: '五' },
  { id: 6, label: '六' },
  { id: 0, label: '日' },
];

function extractReminderOffsets(dueAt: number | null, times: number[]): number[] {
  if (dueAt == null || !times.length) return [];
  return [...new Set(times.map(t => Math.round(dueAt - t)))].slice(0, 5);
}

function formatRemindSummary(offsets: number[]): string {
  if (!offsets.length) return '不提醒';
  if (offsets.length === 1) {
    const match = MOBILE_REMIND_PRESETS.find(p => Math.abs(p.offsetMs - offsets[0]) < 30_000);
    if (match) return match.label;
    const mins = Math.round(offsets[0] / 60_000);
    return mins > 0 ? `提前 ${mins} 分钟` : '已设 1 个提醒';
  }
  return `已设 ${offsets.length} 个提醒`;
}

export default function TaskEditorModal({ visible, task, seed, onClose }: TaskEditorModalProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { projects, groups, fields, createTask, updateTask, completeTask, reopenTask, setTaskStatus, deleteTask } = useApp();
  const kindTouchedRef = useRef(false);

  const [kind, setKind] = useState<TaskKind>('todo');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [status, setStatus] = useState<TaskStatus>('open');
  const [projectId, setProjectId] = useState<string | null>(null);
  const [startAt, setStartAt] = useState<number | null>(null);
  const [dueAt, setDueAt] = useState<number | null>(null);
  const [reminderOffsets, setReminderOffsets] = useState<number[]>([]);
  const [recurrence, setRecurrence] = useState<TaskRecurrence>('none');
  const [repeatRule, setRepeatRule] = useState<TaskRepeatRule | null>(null);
  const [preserveAnchor, setPreserveAnchor] = useState(false);
  const [checklist, setChecklist] = useState<TaskChecklistItem[]>([]);
  const [newChecklistText, setNewChecklistText] = useState('');
  const [customFields, setCustomFields] = useState<Record<string, string | null>>({});

  const [pickerMode, setPickerMode] = useState<'date' | 'time' | null>(null);
  const [pickerTarget, setPickerTarget] = useState<'due' | 'start'>('due');
  const [expandedScheduleRow, setExpandedScheduleRow] = useState<'start' | 'remind' | 'repeat' | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    kindTouchedRef.current = false;
    if (task) {
      setKind(resolveTaskKind(task));
      setTitle(task.title);
      setNote(task.note);
      setPriority(task.priority);
      setStatus(task.status);
      setProjectId(task.projectId);
      setStartAt(task.startAt ?? null);
      setDueAt(task.dueAt);
      const existingTimes = task.reminders?.length
        ? task.reminders.map(r => r.at)
        : task.remindAt != null
        ? [task.remindAt]
        : [];
      setReminderOffsets(extractReminderOffsets(task.dueAt, existingTimes));
      setRecurrence(task.recurrence ?? 'none');
      setRepeatRule(task.repeatRule ?? null);
      setPreserveAnchor(false);
      setChecklist(task.checklist ? task.checklist.map(i => ({ ...i })) : []);
      setCustomFields({ ...(task.customFields ?? {}) });
    } else {
      const seedProjectId = seed?.projectId ?? null;
      const seedHasRecurrence = Boolean((seed?.recurrence && seed.recurrence !== 'none') || seed?.repeatRule);
      const initialKind: TaskKind = seedHasRecurrence
        ? resolveTaskKind({ recurrence: seed?.recurrence ?? 'none', repeatRule: seed?.repeatRule ?? null })
        : resolveDefaultTaskKind(seedProjectId, projects, groups);
      setKind(initialKind);
      setTitle(seed?.title ?? '');
      setNote(seed?.note ?? '');
      setPriority(seed?.priority ?? 'medium');
      setStatus('open');
      setProjectId(seedProjectId);
      if (initialKind === 'idea') {
        setStartAt(null);
        setDueAt(null);
        setReminderOffsets([]);
        setRecurrence('none');
        setRepeatRule(null);
      } else if (initialKind === 'habit' && !seedHasRecurrence) {
        setStartAt(null);
        setDueAt(seed?.dueAt ?? endOfDay(Date.now()));
        setReminderOffsets(extractReminderOffsets(seed?.dueAt ?? null, seed?.reminderTimes ?? []));
        setRecurrence('daily');
        setRepeatRule({ frequency: 'daily', interval: 1, basis: 'scheduled', missPolicy: 'expire' });
      } else if (initialKind === 'routine' && !seedHasRecurrence) {
        setStartAt(seed?.startAt ?? null);
        setDueAt(seed?.dueAt ?? endOfDay(Date.now()));
        setReminderOffsets(extractReminderOffsets(seed?.dueAt ?? null, seed?.reminderTimes ?? []));
        setRecurrence('weekly');
        setRepeatRule(null);
      } else {
        setStartAt(seed?.startAt ?? null);
        setDueAt(seed?.dueAt ?? null);
        setReminderOffsets(extractReminderOffsets(seed?.dueAt ?? null, seed?.reminderTimes ?? []));
        setRecurrence(seed?.recurrence ?? 'none');
        setRepeatRule(seed?.repeatRule ?? null);
      }
      setPreserveAnchor(false);
      setChecklist(
        seed?.checklist
          ? seed.checklist.map((item, idx) => ({
              id: `seed_${Date.now()}_${idx}`,
              title: item.title,
              done: false,
            }))
          : []
      );
      setCustomFields({});
    }
    setNewChecklistText('');
    setPickerMode(null);
    setExpandedScheduleRow(null);
  }, [visible, task, seed]);

  const activeProjects = projects.filter(p => !p.archivedAt);

  const ensureCustomRule = (): TaskRepeatRule => {
    if (repeatRule) return repeatRule;
    const base = repeatRuleFor(recurrence === 'none' || recurrence === 'custom' ? 'daily' : recurrence);
    return base ?? { frequency: 'daily', interval: 1, basis: 'scheduled' };
  };

  const patchCustomRule = (patch: Partial<TaskRepeatRule>) => {
    const next: TaskRepeatRule = { ...ensureCustomRule(), ...patch };
    setRecurrence('custom');
    setRepeatRule(next);
  };

  const toggleRemindPreset = (offsetMs: number) => {
    void Haptics.selectionAsync();
    setReminderOffsets(prev => {
      const exists = prev.some(o => Math.abs(o - offsetMs) < 30_000);
      if (exists) return prev.filter(o => Math.abs(o - offsetMs) >= 30_000);
      if (prev.length >= 5) {
        Alert.alert('提示', '最多设置 5 个提醒');
        return prev;
      }
      return [...prev, offsetMs];
    });
  };

  const handleDateChange = (event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === 'android') setPickerMode(null);
    if (event.type !== 'set' || !selected) return;
    if (pickerTarget === 'start') {
      const base = startAt ? new Date(startAt) : new Date();
      if (pickerMode === 'date') {
        base.setFullYear(selected.getFullYear(), selected.getMonth(), selected.getDate());
        if (!startAt) base.setHours(9, 0, 0, 0);
      } else if (pickerMode === 'time') {
        base.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
      }
      setStartAt(base.getTime());
      return;
    }
    const base = dueAt ? new Date(dueAt) : new Date();
    if (pickerMode === 'date') {
      base.setFullYear(selected.getFullYear(), selected.getMonth(), selected.getDate());
      if (!dueAt) base.setHours(23, 59, 0, 0);
    } else if (pickerMode === 'time') {
      base.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
    }
    setDueAt(base.getTime());
  };

  const addChecklistItem = () => {
    const text = newChecklistText.trim();
    if (!text) return;
    setChecklist(prev => [
      ...prev,
      { id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, title: text, done: false },
    ]);
    setNewChecklistText('');
  };

  const applyKindPreset = (nextKind: TaskKind) => {
    setKind(nextKind);
    if (nextKind === 'idea') {
      setStartAt(null);
      setDueAt(null);
      setReminderOffsets([]);
      setRecurrence('none');
      setRepeatRule(null);
      setPickerMode(null);
      setExpandedScheduleRow(null);
      return;
    }
    if (nextKind === 'todo') {
      setRecurrence('none');
      setRepeatRule(null);
      if (expandedScheduleRow === 'repeat') setExpandedScheduleRow(null);
      return;
    }
    if (nextKind === 'habit') {
      setStartAt(null);
      const nextDue = dueAt ?? endOfDay(Date.now());
      if (dueAt == null) setDueAt(nextDue);
      const nextRec: TaskRecurrence = recurrence === 'none' ? 'daily' : recurrence;
      setRecurrence(nextRec);
      const base = repeatRuleFor(nextRec, repeatRule) ?? { frequency: 'daily', interval: 1, basis: 'scheduled' as const };
      setRepeatRule({ ...base, missPolicy: 'expire' });
      return;
    }
    const nextDue = dueAt ?? endOfDay(Date.now());
    if (dueAt == null) setDueAt(nextDue);
    const nextRec: TaskRecurrence = recurrence === 'none' ? 'weekly' : recurrence;
    setRecurrence(nextRec);
    setRepeatRule(
      nextRec === 'custom' && repeatRule ? { ...repeatRule, missPolicy: undefined } : null
    );
  };

  const switchKind = (nextKind: TaskKind) => {
    if (nextKind === kind) return;
    kindTouchedRef.current = true;
    void Haptics.selectionAsync();
    applyKindPreset(nextKind);
  };

  const selectProjectId = (nextProjectId: string | null) => {
    void Haptics.selectionAsync();
    setProjectId(nextProjectId);
    if (!task && !kindTouchedRef.current) {
      const inherited = resolveDefaultTaskKind(nextProjectId, projects, groups);
      if (inherited !== kind) applyKindPreset(inherited);
    }
  };

  const handleSave = async () => {
    const trimmed = title.trim();
    if (!trimmed) {
      Alert.alert('提示', '请输入任务标题');
      return;
    }
    if (kind !== 'idea' && startAt != null && dueAt != null && startAt > dueAt) {
      Alert.alert('提示', '开始时间不能晚于截止时间');
      return;
    }
    setSaving(true);
    try {
      const effectiveDueAt = kind === 'idea' ? null : dueAt;
      const effectiveStartAt = kind === 'idea' || kind === 'habit' ? null : startAt;
      const reminderTimes = effectiveDueAt != null
        ? [...new Set(reminderOffsets.map(offset => Math.round(effectiveDueAt - offset)))].sort((a, b) => a - b)
        : [];
      const computedRemindAt = reminderTimes[0] ?? null;
      const finalRecurrence: TaskRecurrence =
        kind === 'idea' || kind === 'todo' ? 'none' : effectiveDueAt ? recurrence : 'none';
      const finalRepeatRule: TaskRepeatRule | null =
        finalRecurrence === 'none'
          ? null
          : finalRecurrence === 'custom'
            ? { ...ensureCustomRule(), ...(kind === 'habit' ? { missPolicy: 'expire' as const } : { missPolicy: undefined }) }
            : kind === 'habit'
              ? repeatRuleFor(finalRecurrence, { frequency: 'daily', interval: 1, basis: 'scheduled', missPolicy: 'expire' })
              : null;
      if (task) {
        const input: TaskUpdateInput = {
          kind,
          title: trimmed,
          note,
          priority,
          projectId,
          startAt: effectiveStartAt,
          dueAt: effectiveDueAt,
          remindAt: computedRemindAt,
          reminderTimes,
          recurrence: finalRecurrence,
          repeatRule: finalRepeatRule,
          ...(preserveAnchor ? { preserveAnchor: true } : {}),
          checklist,
          customFields,
        };
        await updateTask(task.id, input);
        if (status !== task.status) {
          const isRecurringStop =
            task.recurrence !== 'none' &&
            isTaskActive(task) &&
            (status === 'abandoned' || status === 'cancelled');
          if (isRecurringStop) {
            const actionLabel = status === 'abandoned' ? '放弃' : '取消';
            setSaving(false);
            Alert.alert(`${actionLabel}重复任务`, `请选择${actionLabel}「${trimmed}」的方式`, [
              { text: '取消操作', style: 'cancel' },
              {
                text: `仅${actionLabel}这一次`,
                onPress: async () => {
                  await setTaskStatus(task.id, status, 'single');
                  onClose();
                },
              },
              {
                text: `${actionLabel}整个系列`,
                style: 'destructive',
                onPress: async () => {
                  await setTaskStatus(task.id, status, 'series');
                  onClose();
                },
              },
            ]);
            return;
          }
          await setTaskStatus(task.id, status, 'single');
        }
      } else {
        const input: TaskCreateInput = {
          kind,
          title: trimmed,
          note: note || undefined,
          priority,
          ...(isTaskActiveStatus(status) ? { status } : {}),
          projectId,
          startAt: effectiveStartAt ?? undefined,
          dueAt: effectiveDueAt,
          remindAt: computedRemindAt,
          reminderTimes: reminderTimes.length ? reminderTimes : undefined,
          recurrence: finalRecurrence,
          repeatRule: finalRepeatRule,
          checklist: checklist.length ? checklist : undefined,
          customFields: Object.keys(customFields).length ? customFields : undefined,
        };
        await createTask(input);
      }
      onClose();
    } catch (err) {
      Alert.alert('保存失败', err instanceof Error ? err.message : '请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (!task) return;
    if (task.recurrence !== 'none' && isTaskActive(task)) {
      Alert.alert('删除重复任务', `请选择删除「${task.title}」的方式`, [
        { text: '取消', style: 'cancel' },
        {
          text: '仅删除这一次',
          onPress: async () => {
            await deleteTask(task.id, 'single');
            onClose();
          },
        },
        {
          text: '删除整个系列',
          style: 'destructive',
          onPress: async () => {
            await deleteTask(task.id, 'series');
            onClose();
          },
        },
      ]);
      return;
    }
    Alert.alert('删除任务', `确定将「${task.title}」移入回收站吗？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: async () => {
          await deleteTask(task.id);
          onClose();
        },
      },
    ]);
  };

  const dueSummary = formatDueLabel(dueAt);
  const activeRemindLabel = formatRemindSummary(reminderOffsets);
  const activeRecurrenceLabel = (() => {
    try {
      return recurrence === 'none' ? '不重复' : repeatDescription(recurrence, recurrence === 'custom' ? repeatRule : null);
    } catch {
      return RECURRENCE_LABELS[recurrence] ?? '不重复';
    }
  })();
  const activeCustomRule = ensureCustomRule();
  const dueLunar = dueAt != null ? lunarDateAt(dueAt) : { month: 1, day: 1 };
  const androidTopPad = Platform.OS === 'android' ? insets.top : 0;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[styles.container, { backgroundColor: colors.bgPrimary, paddingTop: androidTopPad }]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={[styles.header, { backgroundColor: colors.bgCard, borderBottomColor: colors.border }]}>
          <Pressable onPress={onClose} hitSlop={10} style={({ pressed }) => pressed && { opacity: 0.6 }}>
            <Text style={[styles.headerBtn, { color: colors.textSecondary }]}>取消</Text>
          </Pressable>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
            {task ? '编辑任务' : '新建任务'}
          </Text>
          <Pressable
            onPress={handleSave}
            disabled={saving}
            hitSlop={10}
            style={({ pressed }) => (pressed || saving) && { opacity: 0.6 }}
          >
            <Text style={[styles.headerBtn, styles.headerSave, { color: colors.accent }]}>
              {saving ? '保存中…' : '保存'}
            </Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(insets.bottom + 28, 44) }]}
          keyboardShouldPersistTaps="handled"
        >
          {/* Task Kind Mode Switcher */}
          <View style={[styles.section, { backgroundColor: colors.bgCard, borderColor: colors.border, paddingVertical: 10, gap: 6 }]}>
            <View style={{ flexDirection: 'row', backgroundColor: colors.bgSecondary, borderRadius: 10, padding: 3, gap: 3 }}>
              {(
                [
                  { id: 'todo', label: '待办' },
                  { id: 'habit', label: '习惯' },
                  { id: 'routine', label: '周期必办' },
                  { id: 'idea', label: '愿望' },
                ] as { id: TaskKind; label: string }[]
              ).map(opt => {
                const active = kind === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    style={{
                      flex: 1,
                      paddingVertical: 7,
                      borderRadius: 8,
                      alignItems: 'center',
                      backgroundColor: active ? colors.bgCard : 'transparent',
                    }}
                    onPress={() => switchKind(opt.id)}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: active ? '700' : '500',
                        color: active ? colors.accent : colors.textSecondary,
                      }}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={{ fontSize: 11, color: colors.textMuted, lineHeight: 15 }}>
              {kind === 'habit'
                ? '自动按周期生成，过了当天记为未完成并计入习惯统计，不触发超时提醒。'
                : kind === 'routine'
                  ? '周期性必办事项，过期将保留在「已超时」提醒补办。'
                  : kind === 'idea'
                    ? '随手记录的愿望或想法，不排期、不计入「未规划」。'
                    : '普通单次待办，可按需排期或留在未规划中。'}
            </Text>
          </View>

          {/* Title & Note */}
          <View style={[styles.section, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            <TextInput
              style={[styles.titleInput, { color: colors.textPrimary }]}
              placeholder={
                kind === 'habit'
                  ? '例如：每日必读、冥想、晚间总结…'
                  : kind === 'idea'
                    ? '记录一个想法或愿望…'
                    : '任务标题'
              }
              placeholderTextColor={colors.textMuted}
              value={title}
              onChangeText={setTitle}
              multiline
            />
            <View style={[styles.sep, { backgroundColor: colors.divider }]} />
            <TextInput
              style={[styles.noteInput, { color: colors.textPrimary }]}
              placeholder="添加备注…"
              placeholderTextColor={colors.textMuted}
              value={note}
              onChangeText={setNote}
              multiline
              textAlignVertical="top"
            />
          </View>

          {/* Priority (hidden for idea & habit to keep form minimal) */}
          {kind !== 'idea' && kind !== 'habit' ? (
          <View style={[styles.section, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textMuted }]}>优先级</Text>
            <View style={styles.priorityRow}>
              {(['high', 'medium', 'low'] as TaskPriority[]).map(p => {
                const active = priority === p;
                const pColor =
                  p === 'high' ? colors.priorityHigh : p === 'medium' ? colors.priorityMedium : colors.priorityLow;
                return (
                  <Pressable
                    key={p}
                    style={({ pressed }) => [
                      styles.priorityBtn,
                      {
                        backgroundColor: active ? `${pColor}1E` : colors.bgSecondary,
                        borderColor: active ? pColor : 'transparent',
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setPriority(p);
                    }}
                  >
                    <View style={[styles.priorityDot, { backgroundColor: pColor }]} />
                    <Text
                      style={[
                        styles.chipText,
                        { color: active ? pColor : colors.textSecondary },
                        active && { fontWeight: '700' },
                      ]}
                    >
                      {PRIORITY_LABELS[p]}优先级
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          ) : null}

          {/* Status */}
          <View style={[styles.section, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textMuted }]}>状态</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalChips}
            >
              {(task ? TASK_STATUSES : TASK_ACTIVE_STATUSES).map(st => {
                const active = status === st;
                const toneColor =
                  st === 'done'
                    ? colors.success
                    : st === 'abandoned'
                      ? colors.danger
                      : st === 'in_progress'
                        ? colors.accent
                        : st === 'waiting'
                          ? colors.warning
                          : colors.textSecondary;
                return (
                  <Pressable
                    key={st}
                    style={({ pressed }) => [
                      styles.chip,
                      {
                        backgroundColor: active ? `${toneColor}1E` : colors.bgSecondary,
                        borderColor: active ? toneColor : 'transparent',
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setStatus(st);
                    }}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: active ? toneColor : colors.textSecondary },
                        active && { fontWeight: '700' },
                      ]}
                    >
                      {TASK_STATUS_LABELS[st]}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {/* Project (compact single-row horizontal scroll) */}
          <View style={[styles.section, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textMuted }]}>所属项目</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalChips}
            >
              <Pressable
                style={({ pressed }) => [
                  styles.chip,
                  {
                    backgroundColor: projectId === null ? colors.accentSoft : colors.bgSecondary,
                    borderColor: projectId === null ? colors.accent : 'transparent',
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
                onPress={() => selectProjectId(null)}
              >
                <Text style={[styles.chipText, { color: projectId === null ? colors.accent : colors.textSecondary }]}>
                  收件箱
                </Text>
              </Pressable>
              {activeProjects.map(p => {
                const active = projectId === p.id;
                return (
                  <Pressable
                    key={p.id}
                    style={({ pressed }) => [
                      styles.chip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                        borderColor: active ? colors.accent : 'transparent',
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                    onPress={() => selectProjectId(p.id)}
                  >
                    <IconBadge
                      icon={p.icon}
                      color={p.color}
                      fallbackIcon="folder-outline"
                      fallbackColor={active ? colors.accent : colors.textMuted}
                      size={13}
                    />
                    <Text style={[styles.chipText, { color: active ? colors.accent : colors.textSecondary }]}>
                      {p.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {/* Due Date & Time (hidden for idea) */}
          {kind !== 'idea' ? (
          <View style={[styles.section, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.label, { color: colors.textMuted }]}>{kind === 'habit' ? '打卡时间' : '截止时间'}</Text>
              {dueSummary ? (
                <Text style={[styles.valueText, { color: dueSummary.isOverdue ? colors.danger : colors.accent }]}>
                  {dueSummary.text}
                </Text>
              ) : (
                <Text style={[styles.valueText, { color: colors.textMuted }]}>未设置</Text>
              )}
            </View>
            <View style={styles.chipWrap}>
              <Pressable
                style={[styles.chip, { backgroundColor: colors.bgSecondary }]}
                onPress={() => setDueAt(endOfDay(Date.now()))}
              >
                <Text style={[styles.chipText, { color: colors.textSecondary }]}>今天</Text>
              </Pressable>
              <Pressable
                style={[styles.chip, { backgroundColor: colors.bgSecondary }]}
                onPress={() => setDueAt(endOfDay(Date.now() + 86_400_000))}
              >
                <Text style={[styles.chipText, { color: colors.textSecondary }]}>明天</Text>
              </Pressable>
              <Pressable
                style={[styles.chip, { backgroundColor: colors.bgSecondary }]}
                onPress={() => setDueAt(endOfDay(Date.now() + 7 * 86_400_000))}
              >
                <Text style={[styles.chipText, { color: colors.textSecondary }]}>下周</Text>
              </Pressable>
              <Pressable
                style={[styles.chip, { backgroundColor: colors.accentSoft }]}
                onPress={() => {
                  setPickerTarget('due');
                  setPickerMode(m => (pickerTarget === 'due' && m === 'date' ? null : 'date'));
                }}
              >
                <Ionicons name="calendar-outline" size={13} color={colors.accent} />
                <Text style={[styles.chipText, { color: colors.accent }]}>选日期</Text>
              </Pressable>
              <Pressable
                style={[styles.chip, { backgroundColor: colors.accentSoft }]}
                onPress={() => {
                  setPickerTarget('due');
                  setPickerMode(m => (pickerTarget === 'due' && m === 'time' ? null : 'time'));
                }}
              >
                <Ionicons name="time-outline" size={13} color={colors.accent} />
                <Text style={[styles.chipText, { color: colors.accent }]}>选时间</Text>
              </Pressable>
              {dueAt != null ? (
                <Pressable
                  style={[styles.chip, { backgroundColor: colors.dangerSoft }]}
                  onPress={() => {
                    setDueAt(null);
                    setReminderOffsets([]);
                    setRecurrence('none');
                    setRepeatRule(null);
                    if (pickerTarget === 'due') setPickerMode(null);
                  }}
                >
                  <Text style={[styles.chipText, { color: colors.danger }]}>清除</Text>
                </Pressable>
              ) : null}
            </View>

            {pickerMode && pickerTarget === 'due' ? (
              <View style={styles.pickerWrap}>
                <DateTimePicker
                  value={dueAt ? new Date(dueAt) : new Date()}
                  mode={pickerMode}
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  onChange={handleDateChange}
                />
                {Platform.OS === 'ios' ? (
                  <Pressable style={styles.pickerDone} onPress={() => setPickerMode(null)}>
                    <Text style={{ color: colors.accent, fontWeight: '600' }}>完成选择</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {/* Optional Start Date/Time for multi-day tasks (hidden for habit) */}
            {kind !== 'habit' ? (
            <>
            <View style={[styles.sep, { backgroundColor: colors.divider, marginTop: 10, marginBottom: 8 }]} />
            <Pressable
              style={styles.rowBetween}
              onPress={() => {
                void Haptics.selectionAsync();
                setExpandedScheduleRow(curr => (curr === 'start' ? null : 'start'));
              }}
            >
              <Text style={[styles.label, { color: colors.textMuted, marginBottom: 0 }]}>开始时间（跨天任务）</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text style={[styles.valueText, { color: startAt != null ? colors.accent : colors.textMuted }]}>
                  {startAt != null ? (formatDueLabel(startAt)?.text ?? '已设置') : '未设置'}
                </Text>
                <Ionicons
                  name={expandedScheduleRow === 'start' ? 'chevron-up' : 'chevron-down'}
                  size={14}
                  color={colors.textMuted}
                />
              </View>
            </Pressable>

            {expandedScheduleRow === 'start' ? (
              <View style={{ marginTop: 8, gap: 8 }}>
                <View style={styles.chipWrap}>
                  <Pressable
                    style={[styles.chip, { backgroundColor: colors.bgSecondary }]}
                    onPress={() => setStartAt(startOfDay(Date.now()) + 9 * 3600_000)}
                  >
                    <Text style={[styles.chipText, { color: colors.textSecondary }]}>今天开始</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.chip, { backgroundColor: colors.bgSecondary }]}
                    onPress={() => setStartAt(startOfDay(Date.now() + 86_400_000) + 9 * 3600_000)}
                  >
                    <Text style={[styles.chipText, { color: colors.textSecondary }]}>明天开始</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.chip, { backgroundColor: colors.accentSoft }]}
                    onPress={() => {
                      setPickerTarget('start');
                      setPickerMode(m => (pickerTarget === 'start' && m === 'date' ? null : 'date'));
                    }}
                  >
                    <Ionicons name="calendar-outline" size={13} color={colors.accent} />
                    <Text style={[styles.chipText, { color: colors.accent }]}>选日期</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.chip, { backgroundColor: colors.accentSoft }]}
                    onPress={() => {
                      setPickerTarget('start');
                      setPickerMode(m => (pickerTarget === 'start' && m === 'time' ? null : 'time'));
                    }}
                  >
                    <Ionicons name="time-outline" size={13} color={colors.accent} />
                    <Text style={[styles.chipText, { color: colors.accent }]}>选时间</Text>
                  </Pressable>
                  {startAt != null ? (
                    <Pressable
                      style={[styles.chip, { backgroundColor: colors.dangerSoft }]}
                      onPress={() => {
                        setStartAt(null);
                        if (pickerTarget === 'start') setPickerMode(null);
                      }}
                    >
                      <Text style={[styles.chipText, { color: colors.danger }]}>清除</Text>
                    </Pressable>
                  ) : null}
                </View>

                {pickerMode && pickerTarget === 'start' ? (
                  <View style={styles.pickerWrap}>
                    <DateTimePicker
                      value={startAt ? new Date(startAt) : new Date()}
                      mode={pickerMode}
                      display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                      onChange={handleDateChange}
                    />
                    {Platform.OS === 'ios' ? (
                      <Pressable style={styles.pickerDone} onPress={() => setPickerMode(null)}>
                        <Text style={{ color: colors.accent, fontWeight: '600' }}>完成选择</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}
            </>
            ) : null}
          </View>
          ) : null}

          {/* Reminder & Recurrence (collapsible grouped rows instead of chip wall) */}
          {kind !== 'idea' && dueAt != null ? (
            <View style={[styles.groupedCard, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
              <Pressable
                style={styles.scheduleRow}
                onPress={() => setExpandedScheduleRow(curr => (curr === 'remind' ? null : 'remind'))}
              >
                <View style={[styles.scheduleIcon, { backgroundColor: colors.warningSoft }]}>
                  <Ionicons name="notifications-outline" size={16} color={colors.warning} />
                </View>
                <Text style={[styles.scheduleRowTitle, { color: colors.textPrimary }]}>持续提醒</Text>
                <Text
                  style={[
                    styles.scheduleRowValue,
                    { color: reminderOffsets.length === 0 ? colors.textMuted : colors.warning },
                  ]}
                >
                  {activeRemindLabel}
                </Text>
                <Ionicons
                  name={expandedScheduleRow === 'remind' ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={colors.textMuted}
                />
              </Pressable>

              {expandedScheduleRow === 'remind' ? (
                <View style={[styles.scheduleExpanded, { borderTopColor: colors.divider }]}>
                  <View style={styles.chipWrap}>
                    <Pressable
                      style={[
                        styles.chip,
                        {
                          backgroundColor: reminderOffsets.length === 0 ? colors.warningSoft : colors.bgSecondary,
                          borderColor: reminderOffsets.length === 0 ? colors.warning : 'transparent',
                        },
                      ]}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        setReminderOffsets([]);
                      }}
                    >
                      <Text style={[styles.chipText, { color: reminderOffsets.length === 0 ? colors.warning : colors.textSecondary }]}>
                        不提醒
                      </Text>
                    </Pressable>
                    {MOBILE_REMIND_PRESETS.map(choice => {
                      const active = reminderOffsets.some(o => Math.abs(o - choice.offsetMs) < 30_000);
                      return (
                        <Pressable
                          key={choice.label}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? colors.warningSoft : colors.bgSecondary,
                              borderColor: active ? colors.warning : 'transparent',
                            },
                          ]}
                          onPress={() => toggleRemindPreset(choice.offsetMs)}
                        >
                          <Text style={[styles.chipText, { color: active ? colors.warning : colors.textSecondary }]}>
                            {choice.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {kind === 'habit' || kind === 'routine' ? (
              <>
              <View style={[styles.scheduleDivider, { backgroundColor: colors.divider }]} />

              <Pressable
                style={styles.scheduleRow}
                onPress={() => setExpandedScheduleRow(curr => (curr === 'repeat' ? null : 'repeat'))}
              >
                <View style={[styles.scheduleIcon, { backgroundColor: colors.accentSoft }]}>
                  <Ionicons name="repeat-outline" size={16} color={colors.accent} />
                </View>
                <Text style={[styles.scheduleRowTitle, { color: colors.textPrimary }]}>
                  {kind === 'habit' ? '打卡频率' : '重复规则'}
                </Text>
                <Text
                  style={[
                    styles.scheduleRowValue,
                    { color: recurrence === 'none' ? colors.textMuted : colors.accent },
                  ]}
                  numberOfLines={1}
                >
                  {activeRecurrenceLabel}
                </Text>
                <Ionicons
                  name={expandedScheduleRow === 'repeat' ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={colors.textMuted}
                />
              </Pressable>

              {expandedScheduleRow === 'repeat' ? (
                <View style={[styles.scheduleExpanded, { borderTopColor: colors.divider, gap: 10 }]}>
                  <View style={styles.chipWrap}>
                    {RECURRENCE_OPTIONS.map(opt => {
                      const active = recurrence === opt;
                      return (
                        <Pressable
                          key={opt}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                              borderColor: active ? colors.accent : 'transparent',
                            },
                          ]}
                          onPress={() => {
                            void Haptics.selectionAsync();
                            setRecurrence(opt);
                            if (opt === 'custom') {
                              if (!repeatRule) setRepeatRule(ensureCustomRule());
                            } else if (opt === 'none') {
                              setRepeatRule(null);
                              setExpandedScheduleRow(null);
                            } else {
                              const keepExpire = repeatRule?.missPolicy === 'expire';
                              setRepeatRule(
                                keepExpire
                                  ? repeatRuleFor(opt, { frequency: 'daily', interval: 1, basis: 'scheduled', missPolicy: 'expire' })
                                  : null
                              );
                            }
                          }}
                        >
                          <Text style={[styles.chipText, { color: active ? colors.accent : colors.textSecondary }]}>
                            {RECURRENCE_LABELS[opt]}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {recurrence === 'custom' ? (
                    <View style={{ gap: 10, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }}>
                      <View style={styles.chipWrap}>
                        {(['scheduled', 'completed'] as const).map(basis => {
                          const active = activeCustomRule.basis === basis;
                          return (
                            <Pressable
                              key={basis}
                              style={[styles.chip, { backgroundColor: active ? colors.accentSoft : colors.bgSecondary, borderColor: active ? colors.accent : 'transparent' }]}
                              onPress={() => patchCustomRule({
                                basis,
                                weekdays: undefined,
                                monthDays: undefined,
                                monthlyMode: undefined,
                                nthWeekday: undefined,
                                monthWorkday: undefined,
                                lunarDays: undefined,
                                ...(basis === 'completed' && (activeCustomRule.frequency === 'lunarMonthly' || activeCustomRule.frequency === 'lunarYearly' || activeCustomRule.frequency === 'dates') ? { frequency: 'daily' } : {}),
                              })}
                            >
                              <Text style={[styles.chipText, { color: active ? colors.accent : colors.textSecondary }]}>
                                {basis === 'scheduled' ? '按计划（严格）' : '完成后（相对）'}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>

                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text style={{ fontSize: 13, color: colors.textSecondary }}>{activeCustomRule.basis === 'completed' ? '完成后每' : '每'}</Text>
                        <TextInput
                          style={{
                            minWidth: 54,
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: colors.border,
                            color: colors.textPrimary,
                            textAlign: 'center',
                          }}
                          keyboardType="number-pad"
                          value={String(activeCustomRule.interval)}
                          onChangeText={t => {
                            const max = activeCustomRule.frequency === 'minutely' ? 1440 : activeCustomRule.frequency === 'hourly' ? 720 : 365;
                            const n = Math.max(1, Math.min(max, parseInt(t, 10) || 1));
                            patchCustomRule({ interval: n });
                          }}
                        />
                        <View style={[styles.chipWrap, { flex: 1 }]}>
                          {CUSTOM_FREQUENCIES.filter(f => activeCustomRule.basis === 'scheduled' || !['lunarMonthly', 'lunarYearly'].includes(f.id)).map(f => {
                            const active = activeCustomRule.frequency === f.id;
                            return (
                              <Pressable
                                key={f.id}
                                style={[styles.chip, { backgroundColor: active ? colors.accentSoft : colors.bgSecondary, borderColor: active ? colors.accent : 'transparent' }]}
                                onPress={() => patchCustomRule({
                                  frequency: f.id,
                                  weekdays: f.id === 'weekly' && activeCustomRule.basis === 'scheduled' ? [new Date(dueAt).getDay()] : undefined,
                                  monthDays: f.id === 'monthly' && activeCustomRule.basis === 'scheduled' ? [new Date(dueAt).getDate()] : undefined,
                                  monthlyMode: f.id === 'monthly' && activeCustomRule.basis === 'scheduled' ? 'date' : undefined,
                                  nthWeekday: undefined,
                                  monthWorkday: undefined,
                                  lunarDay: f.id === 'lunarMonthly' || f.id === 'lunarYearly' ? dueLunar.day : undefined,
                                  lunarMonth: f.id === 'lunarYearly' ? dueLunar.month : undefined,
                                  lunarDays: undefined,
                                })}
                              >
                                <Text style={[styles.chipText, { color: active ? colors.accent : colors.textSecondary }]}>{f.label}</Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>

                      {activeCustomRule.basis === 'scheduled' && activeCustomRule.frequency === 'weekly' ? (
                        <View style={styles.chipWrap}>
                          {WEEKDAY_CHIPS.map(w => {
                            const days = activeCustomRule.weekdays ?? [new Date(dueAt).getDay()];
                            const active = days.includes(w.id);
                            return (
                              <Pressable
                                key={w.id}
                                style={[styles.chip, { backgroundColor: active ? colors.accentSoft : colors.bgSecondary, borderColor: active ? colors.accent : 'transparent' }]}
                                onPress={() => {
                                  const next = active ? days.filter(d => d !== w.id) : [...days, w.id];
                                  if (next.length > 0) patchCustomRule({ weekdays: next });
                                }}
                              >
                                <Text style={[styles.chipText, { color: active ? colors.accent : colors.textSecondary }]}>周{w.label}</Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      ) : null}

                      {activeCustomRule.basis === 'scheduled' && activeCustomRule.frequency === 'monthly' ? (
                        <View style={styles.chipWrap}>
                          {([
                            { label: '按当月日期', patch: { monthlyMode: 'date' as const, monthDays: [new Date(dueAt).getDate()], monthWorkday: undefined } },
                            { label: '月末最后一天', patch: { monthlyMode: 'date' as const, monthDays: [-1], monthWorkday: undefined } },
                            { label: '首个工作日', patch: { monthlyMode: 'workday' as const, monthWorkday: 'first' as const, monthDays: undefined } },
                            { label: '末个工作日', patch: { monthlyMode: 'workday' as const, monthWorkday: 'last' as const, monthDays: undefined } },
                          ]).map(opt => (
                            <Pressable
                              key={opt.label}
                              style={[styles.chip, { backgroundColor: colors.bgSecondary }]}
                              onPress={() => patchCustomRule(opt.patch)}
                            >
                              <Text style={[styles.chipText, { color: colors.textSecondary }]}>{opt.label}</Text>
                            </Pressable>
                          ))}
                        </View>
                      ) : null}

                      {activeCustomRule.basis === 'scheduled' && activeCustomRule.frequency === 'lunarMonthly' ? (
                        <View style={styles.chipWrap}>
                          {[1, 15, 30].map(day => {
                            const days = activeCustomRule.lunarDays?.length ? activeCustomRule.lunarDays : [activeCustomRule.lunarDay ?? dueLunar.day];
                            const active = days.includes(day);
                            return (
                              <Pressable
                                key={day}
                                style={[styles.chip, { backgroundColor: active ? colors.accentSoft : colors.bgSecondary, borderColor: active ? colors.accent : 'transparent' }]}
                                onPress={() => {
                                  const next = active ? days.filter(d => d !== day) : [...days, day].sort((a, b) => a - b);
                                  if (next.length > 0) {
                                    patchCustomRule(next.length === 1 ? { lunarDay: next[0], lunarDays: undefined } : { lunarDay: undefined, lunarDays: next });
                                  }
                                }}
                              >
                                <Text style={[styles.chipText, { color: active ? colors.accent : colors.textSecondary }]}>农历{formatLunarDay(day)}</Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      ) : null}

                      <View style={styles.chipWrap}>
                        <Pressable
                          style={[styles.chip, { backgroundColor: activeCustomRule.skipWeekends ? colors.accentSoft : colors.bgSecondary, borderColor: activeCustomRule.skipWeekends ? colors.accent : 'transparent' }]}
                          onPress={() => patchCustomRule({ skipWeekends: !activeCustomRule.skipWeekends || undefined })}
                        >
                          <Text style={[styles.chipText, { color: activeCustomRule.skipWeekends ? colors.accent : colors.textSecondary }]}>跳过双休日</Text>
                        </Pressable>
                        <Pressable
                          style={[styles.chip, { backgroundColor: activeCustomRule.skipHolidays ? colors.accentSoft : colors.bgSecondary, borderColor: activeCustomRule.skipHolidays ? colors.accent : 'transparent' }]}
                          onPress={() => patchCustomRule({ skipHolidays: !activeCustomRule.skipHolidays || undefined })}
                        >
                          <Text style={[styles.chipText, { color: activeCustomRule.skipHolidays ? colors.accent : colors.textSecondary }]}>跳过法定节假日</Text>
                        </Pressable>
                        {activeCustomRule.basis === 'scheduled' && (activeCustomRule.skipWeekends || activeCustomRule.skipHolidays) ? (
                          <Pressable
                            style={[styles.chip, { backgroundColor: activeCustomRule.skipPolicy === 'postpone' ? colors.accentSoft : colors.bgSecondary, borderColor: activeCustomRule.skipPolicy === 'postpone' ? colors.accent : 'transparent' }]}
                            onPress={() => patchCustomRule({ skipPolicy: activeCustomRule.skipPolicy === 'postpone' ? undefined : 'postpone' })}
                          >
                            <Text style={[styles.chipText, { color: activeCustomRule.skipPolicy === 'postpone' ? colors.accent : colors.textSecondary }]}>遇休顺延</Text>
                          </Pressable>
                        ) : null}
                      </View>

                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text style={{ fontSize: 13, color: colors.textSecondary }}>结束：</Text>
                        <Pressable
                          style={[styles.chip, { backgroundColor: activeCustomRule.count === undefined ? colors.accentSoft : colors.bgSecondary }]}
                          onPress={() => patchCustomRule({ count: undefined, until: undefined })}
                        >
                          <Text style={[styles.chipText, { color: activeCustomRule.count === undefined ? colors.accent : colors.textSecondary }]}>不结束</Text>
                        </Pressable>
                        <Pressable
                          style={[styles.chip, { backgroundColor: activeCustomRule.count !== undefined ? colors.accentSoft : colors.bgSecondary }]}
                          onPress={() => patchCustomRule({ count: activeCustomRule.count ?? 5, until: undefined })}
                        >
                          <Text style={[styles.chipText, { color: activeCustomRule.count !== undefined ? colors.accent : colors.textSecondary }]}>按次数</Text>
                        </Pressable>
                        {activeCustomRule.count !== undefined ? (
                          <TextInput
                            style={{ minWidth: 50, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: colors.border, color: colors.textPrimary, textAlign: 'center' }}
                            keyboardType="number-pad"
                            value={String(activeCustomRule.count)}
                            onChangeText={t => patchCustomRule({ count: Math.max(1, Math.min(10000, parseInt(t, 10) || 1)) })}
                          />
                        ) : null}
                      </View>
                    </View>
                  ) : null}

                  {recurrence !== 'none' && (recurrence !== 'custom' || activeCustomRule.basis === 'scheduled') ? (
                    <Pressable
                      style={{
                        flexDirection: 'row',
                        alignItems: 'flex-start',
                        gap: 8,
                        paddingTop: 8,
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: colors.divider,
                      }}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        const currentlyExpire = repeatRule?.missPolicy === 'expire';
                        if (recurrence === 'custom') {
                          patchCustomRule({ missPolicy: currentlyExpire ? undefined : 'expire' });
                        } else {
                          setRepeatRule(
                            currentlyExpire
                              ? null
                              : repeatRuleFor(recurrence, { frequency: 'daily', interval: 1, basis: 'scheduled', missPolicy: 'expire' })
                          );
                        }
                      }}
                    >
                      <Ionicons
                        name={repeatRule?.missPolicy === 'expire' ? 'checkbox' : 'square-outline'}
                        size={19}
                        color={repeatRule?.missPolicy === 'expire' ? colors.accent : colors.textMuted}
                        style={{ marginTop: 1 }}
                      />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ fontSize: 13, fontWeight: '600', color: colors.textPrimary }}>
                          仅当期有效（习惯模式）
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textMuted, lineHeight: 15 }}>
                          过期自动记为未完成，不计入超时提醒，可在统计中查看达成率
                        </Text>
                      </View>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
              </>
              ) : null}

              {task && recurrence !== 'none' && dueAt !== task.dueAt ? (
                <>
                  <View style={[styles.scheduleDivider, { backgroundColor: colors.divider }]} />
                  <Pressable
                    style={styles.scheduleRow}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setPreserveAnchor(v => !v);
                    }}
                  >
                    <Ionicons
                      name={preserveAnchor ? 'checkbox' : 'square-outline'}
                      size={18}
                      color={preserveAnchor ? colors.accent : colors.textMuted}
                    />
                    <Text style={[styles.scheduleRowTitle, { color: colors.textSecondary, fontSize: 13 }]}>
                      仅修改本次时间（不影响后续重复计划）
                    </Text>
                  </Pressable>
                </>
              ) : null}
            </View>
          ) : null}

          {/* Checklist */}
          <View style={[styles.section, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textMuted }]}>
              子任务清单（{checklist.filter(i => i.done).length}/{checklist.length}）
            </Text>
            {checklist.map(item => (
              <View key={item.id} style={styles.checklistItem}>
                <Pressable
                  onPress={() =>
                    setChecklist(prev =>
                      prev.map(x => (x.id === item.id ? { ...x, done: !x.done } : x))
                    )
                  }
                >
                  <Ionicons
                    name={item.done ? 'checkbox' : 'square-outline'}
                    size={20}
                    color={item.done ? colors.success : colors.textMuted}
                  />
                </Pressable>
                <Text
                  style={[
                    styles.checklistItemText,
                    { color: item.done ? colors.textMuted : colors.textPrimary },
                    item.done && { textDecorationLine: 'line-through' },
                  ]}
                >
                  {item.title}
                </Text>
                <Pressable
                  hitSlop={8}
                  onPress={() => setChecklist(prev => prev.filter(x => x.id !== item.id))}
                >
                  <Ionicons name="close-circle-outline" size={18} color={colors.textMuted} />
                </Pressable>
              </View>
            ))}
            <View style={styles.checklistAddRow}>
              <TextInput
                style={[
                  styles.checklistInput,
                  { backgroundColor: colors.bgInput, color: colors.textPrimary, borderColor: colors.border },
                ]}
                placeholder="添加子项…"
                placeholderTextColor={colors.textMuted}
                value={newChecklistText}
                onChangeText={setNewChecklistText}
                returnKeyType="done"
                onSubmitEditing={addChecklistItem}
              />
              <Pressable
                style={[styles.checklistAddBtn, { backgroundColor: colors.accent }]}
                onPress={addChecklistItem}
              >
                <Ionicons name="add" size={20} color={colors.onAccent} />
              </Pressable>
            </View>
          </View>

          {/* Custom Fields */}
          {fields.length > 0 ? (
            <View style={[styles.section, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
              <Text style={[styles.label, { color: colors.textMuted }]}>自定义字段</Text>
              {fields.map(field => (
                <View key={field.id} style={styles.fieldBlock}>
                  <Text style={[styles.fieldName, { color: colors.textSecondary }]}>{field.name}</Text>
                  <View style={styles.chipWrap}>
                    {field.options.map(opt => {
                      const active = customFields[field.id] === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                              borderColor: active ? colors.accent : 'transparent',
                            },
                          ]}
                          onPress={() =>
                            setCustomFields(prev => ({
                              ...prev,
                              [field.id]: active ? null : opt.id,
                            }))
                          }
                        >
                          <Text style={[styles.chipText, { color: active ? colors.accent : colors.textSecondary }]}>
                            {opt.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {/* Danger / Quick status actions for existing task */}
          {task ? (
            <View style={styles.actionRow}>
              <Pressable
                style={[styles.actionBtn, { backgroundColor: colors.successSoft }]}
                onPress={async () => {
                  if (isTaskClosed(task)) await reopenTask(task.id);
                  else await completeTask(task.id);
                  onClose();
                }}
              >
                <Ionicons
                  name={isTaskClosed(task) ? 'refresh-outline' : 'checkmark-circle-outline'}
                  size={18}
                  color={colors.success}
                />
                <Text style={[styles.actionBtnText, { color: colors.success }]}>
                  {isTaskClosed(task) ? '重新打开' : '标记完成'}
                </Text>
              </Pressable>

              <Pressable
                style={[styles.actionBtn, { backgroundColor: colors.dangerSoft }]}
                onPress={handleDelete}
              >
                <Ionicons name="trash-outline" size={18} color={colors.danger} />
                <Text style={[styles.actionBtnText, { color: colors.danger }]}>移入回收站</Text>
              </Pressable>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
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
  headerTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  headerBtn: {
    fontSize: 15,
  },
  headerSave: {
    fontWeight: '600',
  },
  scroll: {
    padding: 16,
    gap: 12,
    paddingBottom: 40,
  },
  section: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  titleInput: {
    fontSize: 17,
    fontWeight: '600',
    minHeight: 32,
  },
  sep: {
    height: 1,
  },
  noteInput: {
    fontSize: 14,
    minHeight: 72,
    lineHeight: 20,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  valueText: {
    fontSize: 13,
    fontWeight: '500',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  priorityRow: {
    flexDirection: 'row',
    gap: 8,
  },
  priorityBtn: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  priorityDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  horizontalChips: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 1,
  },
  groupedCard: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  scheduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 50,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  scheduleIcon: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scheduleRowTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
  },
  scheduleRowValue: {
    fontSize: 13,
    fontWeight: '600',
  },
  scheduleDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 52,
  },
  scheduleExpanded: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '500',
  },
  pickerWrap: {
    marginTop: 4,
    alignItems: 'center',
  },
  pickerDone: {
    paddingVertical: 8,
  },
  checklistItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  checklistItemText: {
    flex: 1,
    fontSize: 14,
  },
  checklistAddRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  checklistInput: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  checklistAddBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldBlock: {
    gap: 6,
    marginTop: 4,
  },
  fieldName: {
    fontSize: 13,
    fontWeight: '500',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  actionBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  actionBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
