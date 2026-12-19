import React, { useEffect, useState } from 'react';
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
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import {
  PRIORITY_LABELS,
  RECURRENCE_LABELS,
  REMIND_CHOICES,
  remindAtFromChoice,
  type RemindChoiceId,
  type TaskChecklistItem,
  type TaskCreateInput,
  type TaskPriority,
  type TaskRecord,
  type TaskRecurrence,
  type TaskUpdateInput,
} from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import { endOfDay, formatDueLabel } from '../utils/taskHelpers';
import IconBadge from './IconBadge';

export interface TaskEditorSeed {
  title?: string;
  note?: string;
  priority?: TaskPriority;
  dueAt?: number | null;
  projectId?: string | null;
  recurrence?: TaskRecurrence;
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
];

function inferRemindChoice(dueAt: number | null, remindAt: number | null): RemindChoiceId {
  if (dueAt == null || remindAt == null) return 'none';
  const diff = dueAt - remindAt;
  const match = REMIND_CHOICES.find(c => c.offsetMs !== null && Math.abs(c.offsetMs - diff) < 30_000);
  return match ? match.id : 'due';
}

export default function TaskEditorModal({ visible, task, seed, onClose }: TaskEditorModalProps) {
  const { colors } = useTheme();
  const { projects, fields, createTask, updateTask, completeTask, reopenTask, deleteTask } = useApp();

  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [projectId, setProjectId] = useState<string | null>(null);
  const [dueAt, setDueAt] = useState<number | null>(null);
  const [remindChoice, setRemindChoice] = useState<RemindChoiceId>('none');
  const [recurrence, setRecurrence] = useState<TaskRecurrence>('none');
  const [checklist, setChecklist] = useState<TaskChecklistItem[]>([]);
  const [newChecklistText, setNewChecklistText] = useState('');
  const [customFields, setCustomFields] = useState<Record<string, string | null>>({});

  const [pickerMode, setPickerMode] = useState<'date' | 'time' | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    if (task) {
      setTitle(task.title);
      setNote(task.note);
      setPriority(task.priority);
      setProjectId(task.projectId);
      setDueAt(task.dueAt);
      setRemindChoice(inferRemindChoice(task.dueAt, task.remindAt));
      setRecurrence(task.recurrence ?? 'none');
      setChecklist(task.checklist ? task.checklist.map(i => ({ ...i })) : []);
      setCustomFields({ ...(task.customFields ?? {}) });
    } else {
      setTitle(seed?.title ?? '');
      setNote(seed?.note ?? '');
      setPriority(seed?.priority ?? 'medium');
      setProjectId(seed?.projectId ?? null);
      setDueAt(seed?.dueAt ?? null);
      setRemindChoice(inferRemindChoice(seed?.dueAt ?? null, seed?.reminderTimes?.[0] ?? null));
      setRecurrence(seed?.recurrence ?? 'none');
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
  }, [visible, task, seed]);

  const activeProjects = projects.filter(p => !p.archivedAt);

  const handleDateChange = (event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === 'android') setPickerMode(null);
    if (event.type !== 'set' || !selected) return;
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

  const handleSave = async () => {
    const trimmed = title.trim();
    if (!trimmed) {
      Alert.alert('提示', '请输入任务标题');
      return;
    }
    setSaving(true);
    try {
      const computedRemindAt = remindAtFromChoice(remindChoice, dueAt);
      const reminderTimes = computedRemindAt != null ? [computedRemindAt] : [];
      if (task) {
        const input: TaskUpdateInput = {
          title: trimmed,
          note,
          priority,
          projectId,
          dueAt,
          remindAt: computedRemindAt,
          reminderTimes,
          recurrence: dueAt ? recurrence : 'none',
          checklist,
          customFields,
        };
        await updateTask(task.id, input);
      } else {
        const input: TaskCreateInput = {
          title: trimmed,
          note: note || undefined,
          priority,
          projectId,
          dueAt,
          remindAt: computedRemindAt,
          reminderTimes: reminderTimes.length ? reminderTimes : undefined,
          recurrence: dueAt ? recurrence : 'none',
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

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[styles.container, { backgroundColor: colors.bgPrimary }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[styles.header, { backgroundColor: colors.bgCard, borderBottomColor: colors.border }]}>
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={[styles.headerBtn, { color: colors.textSecondary }]}>取消</Text>
          </Pressable>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
            {task ? '编辑任务' : '新建任务'}
          </Text>
          <Pressable onPress={handleSave} disabled={saving} hitSlop={10}>
            <Text style={[styles.headerBtn, styles.headerSave, { color: colors.accent }]}>
              {saving ? '保存中…' : '保存'}
            </Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {/* Title & Note */}
          <View style={[styles.section, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            <TextInput
              style={[styles.titleInput, { color: colors.textPrimary }]}
              placeholder="任务标题"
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

          {/* Priority */}
          <View style={[styles.section, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textMuted }]}>优先级</Text>
            <View style={styles.chipWrap}>
              {(['high', 'medium', 'low'] as TaskPriority[]).map(p => {
                const active = priority === p;
                const pColor =
                  p === 'high' ? colors.priorityHigh : p === 'medium' ? colors.priorityMedium : colors.priorityLow;
                return (
                  <Pressable
                    key={p}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? `${pColor}22` : colors.bgSecondary,
                        borderColor: active ? pColor : 'transparent',
                      },
                    ]}
                    onPress={() => setPriority(p)}
                  >
                    <Text style={[styles.chipText, { color: active ? pColor : colors.textSecondary }]}>
                      {PRIORITY_LABELS[p]}优先级
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Project */}
          <View style={[styles.section, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textMuted }]}>所属项目</Text>
            <View style={styles.chipWrap}>
              <Pressable
                style={[
                  styles.chip,
                  {
                    backgroundColor: projectId === null ? colors.accentSoft : colors.bgSecondary,
                    borderColor: projectId === null ? colors.accent : 'transparent',
                  },
                ]}
                onPress={() => setProjectId(null)}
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
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                        borderColor: active ? colors.accent : 'transparent',
                      },
                    ]}
                    onPress={() => setProjectId(p.id)}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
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
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Due Date & Time */}
          <View style={[styles.section, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.label, { color: colors.textMuted }]}>截止时间</Text>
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
                onPress={() => setPickerMode(m => (m === 'date' ? null : 'date'))}
              >
                <Ionicons name="calendar-outline" size={13} color={colors.accent} />
                <Text style={[styles.chipText, { color: colors.accent }]}>选日期</Text>
              </Pressable>
              <Pressable
                style={[styles.chip, { backgroundColor: colors.accentSoft }]}
                onPress={() => setPickerMode(m => (m === 'time' ? null : 'time'))}
              >
                <Ionicons name="time-outline" size={13} color={colors.accent} />
                <Text style={[styles.chipText, { color: colors.accent }]}>选时间</Text>
              </Pressable>
              {dueAt != null ? (
                <Pressable
                  style={[styles.chip, { backgroundColor: colors.dangerSoft }]}
                  onPress={() => {
                    setDueAt(null);
                    setRemindChoice('none');
                    setRecurrence('none');
                    setPickerMode(null);
                  }}
                >
                  <Text style={[styles.chipText, { color: colors.danger }]}>清除</Text>
                </Pressable>
              ) : null}
            </View>

            {pickerMode ? (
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
          </View>

          {/* Reminder & Recurrence (enabled when dueAt is set) */}
          {dueAt != null ? (
            <>
              <View style={[styles.section, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
                <Text style={[styles.label, { color: colors.textMuted }]}>持续提醒</Text>
                <View style={styles.chipWrap}>
                  {REMIND_CHOICES.map(choice => {
                    const active = remindChoice === choice.id;
                    return (
                      <Pressable
                        key={choice.id}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? colors.warningSoft : colors.bgSecondary,
                            borderColor: active ? colors.warning : 'transparent',
                          },
                        ]}
                        onPress={() => setRemindChoice(choice.id)}
                      >
                        <Text style={[styles.chipText, { color: active ? colors.warning : colors.textSecondary }]}>
                          {choice.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={[styles.section, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
                <Text style={[styles.label, { color: colors.textMuted }]}>重复规则</Text>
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
                        onPress={() => setRecurrence(opt)}
                      >
                        <Text style={[styles.chipText, { color: active ? colors.accent : colors.textSecondary }]}>
                          {RECURRENCE_LABELS[opt]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </>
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
                  if (task.status === 'done') await reopenTask(task.id);
                  else await completeTask(task.id);
                  onClose();
                }}
              >
                <Ionicons
                  name={task.status === 'done' ? 'refresh-outline' : 'checkmark-circle-outline'}
                  size={18}
                  color={colors.success}
                />
                <Text style={[styles.actionBtnText, { color: colors.success }]}>
                  {task.status === 'done' ? '重新打开' : '标记完成'}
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
