import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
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
import { Ionicons } from '@expo/vector-icons';
import {
  PRIORITY_LABELS,
  parseTaskLocally,
  type TaskPriority,
  type TaskRecurrence,
} from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import { endOfDay } from '../utils/taskHelpers';
import IconBadge from './IconBadge';
import type { TaskEditorSeed } from './TaskEditorModal';

interface QuickAddModalProps {
  visible: boolean;
  defaultProjectId?: string | null;
  defaultDueToday?: boolean;
  onClose: () => void;
  onOpenFullEditor: (seed: TaskEditorSeed) => void;
}

export default function QuickAddModal({
  visible,
  defaultProjectId = null,
  defaultDueToday = false,
  onClose,
  onOpenFullEditor,
}: QuickAddModalProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { createTask, parseTaskText, projects, aiConfigured, isOffline } = useApp();

  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [duePreset, setDuePreset] = useState<'none' | 'today' | 'tomorrow' | 'nextWeek'>(
    defaultDueToday ? 'today' : 'none'
  );
  const [projectId, setProjectId] = useState<string | null>(defaultProjectId);
  const [smartEnabled, setSmartEnabled] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [aiParsing, setAiParsing] = useState(false);

  useEffect(() => {
    if (visible) {
      setDuePreset(defaultDueToday ? 'today' : 'none');
      setProjectId(defaultProjectId);
    }
  }, [visible, defaultDueToday, defaultProjectId]);

  const activeProjects = useMemo(() => projects.filter(p => !p.archivedAt), [projects]);

  const localPreview = useMemo(() => {
    if (!smartEnabled || !title.trim()) return null;
    const parsed = parseTaskLocally({
      text: title,
      defaultProjectId: projectId,
      projects: activeProjects.map(p => ({ id: p.id, name: p.name })),
    });
    const hasExtras = Boolean(
      parsed.dueAt != null ||
        parsed.priority ||
        (parsed.recurrence && parsed.recurrence !== 'none') ||
        (parsed.projectId && parsed.projectId !== projectId) ||
        parsed.checklist?.length ||
        parsed.reminderTimes?.length
    );
    return hasExtras ? parsed : null;
  }, [smartEnabled, title, projectId, activeProjects]);

  const computeDueAt = (): number | null => {
    const now = Date.now();
    if (duePreset === 'today') return endOfDay(now);
    if (duePreset === 'tomorrow') return endOfDay(now + 86_400_000);
    if (duePreset === 'nextWeek') return endOfDay(now + 7 * 86_400_000);
    return null;
  };

  const resetAndClose = () => {
    setTitle('');
    setPriority('medium');
    setDuePreset(defaultDueToday ? 'today' : 'none');
    setProjectId(defaultProjectId);
    onClose();
  };

  const handleSubmit = async () => {
    const trimmed = title.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      let finalTitle = trimmed;
      let finalNote: string | undefined;
      let finalPriority: TaskPriority = priority;
      let finalDueAt: number | null = computeDueAt();
      let finalProjectId: string | null = projectId;
      let finalRecurrence: TaskRecurrence = 'none';
      let finalRepeatRule = null as import('@chopchop/shared').TaskRepeatRule | null;
      let finalReminderTimes: number[] | undefined;
      let finalChecklist: { title: string }[] | undefined;

      if (smartEnabled && localPreview) {
        finalTitle = localPreview.title || trimmed;
        finalNote = localPreview.note;
        if (localPreview.priority) finalPriority = localPreview.priority;
        if (localPreview.dueAt !== undefined && localPreview.dueAt !== null) {
          finalDueAt = localPreview.dueAt;
        }
        if (localPreview.projectId !== undefined) finalProjectId = localPreview.projectId;
        if (localPreview.recurrence) finalRecurrence = localPreview.recurrence;
        if (localPreview.repeatRule) finalRepeatRule = localPreview.repeatRule;
        if (localPreview.reminderTimes?.length) finalReminderTimes = localPreview.reminderTimes;
        if (localPreview.checklist?.length) finalChecklist = localPreview.checklist;
      }

      await createTask({
        title: finalTitle,
        note: finalNote,
        priority: finalPriority,
        dueAt: finalDueAt,
        remindAt: finalReminderTimes?.[0] ?? null,
        reminderTimes: finalReminderTimes,
        recurrence: finalDueAt ? finalRecurrence : 'none',
        repeatRule: finalDueAt && finalRecurrence === 'custom' ? finalRepeatRule : null,
        projectId: finalProjectId,
        checklist: finalChecklist?.map((item, idx) => ({
          id: `item_${Date.now()}_${idx}`,
          title: item.title,
          done: false,
        })),
      });
      resetAndClose();
    } finally {
      setSubmitting(false);
    }
  };

  const handleAiParseToEditor = async () => {
    const trimmed = title.trim();
    if (!trimmed || aiParsing) return;
    setAiParsing(true);
    try {
      const parsed = await parseTaskText(trimmed, projectId);
      const seed: TaskEditorSeed = {
        title: parsed.title || trimmed,
        note: parsed.note,
        priority: parsed.priority ?? priority,
        dueAt: parsed.dueAt !== undefined ? parsed.dueAt : computeDueAt(),
        projectId: parsed.projectId !== undefined ? parsed.projectId : projectId,
        recurrence: parsed.recurrence,
        repeatRule: parsed.repeatRule ?? null,
        reminderTimes: parsed.reminderTimes,
        checklist: parsed.checklist,
      };
      resetAndClose();
      onOpenFullEditor(seed);
    } finally {
      setAiParsing(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={resetAndClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={resetAndClose}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.sheetWrap}
        >
          <Pressable
            style={[
              styles.sheet,
              {
                backgroundColor: colors.bgCard,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 22),
              },
            ]}
            onPress={e => e.stopPropagation()}
          >
            <TextInput
              style={[styles.input, { color: colors.textPrimary }]}
              placeholder="准备做什么？试试「明天下午3点开会 高优 #工作」"
              placeholderTextColor={colors.textMuted}
              value={title}
              onChangeText={setTitle}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={handleSubmit}
            />

            {/* Natural Language Preview Banner */}
            {localPreview?.summary ? (
              <View style={[styles.parsePreview, { backgroundColor: colors.accentSoft }]}>
                <Ionicons name="sparkles-outline" size={14} color={colors.accent} />
                <Text style={[styles.parsePreviewText, { color: colors.accent }]} numberOfLines={1}>
                  识别：{localPreview.title} · {localPreview.summary}
                </Text>
                <Pressable onPress={() => setSmartEnabled(false)} hitSlop={8}>
                  <Ionicons name="close" size={14} color={colors.accent} />
                </Pressable>
              </View>
            ) : null}

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              <Pressable
                style={[
                  styles.chip,
                  {
                    backgroundColor: smartEnabled ? colors.accentSoft : colors.bgSecondary,
                    borderColor: smartEnabled ? colors.accent : 'transparent',
                  },
                ]}
                onPress={() => setSmartEnabled(v => !v)}
              >
                <Ionicons
                  name="sparkles-outline"
                  size={12}
                  color={smartEnabled ? colors.accent : colors.textMuted}
                />
                <Text style={[styles.chipText, { color: smartEnabled ? colors.accent : colors.textSecondary }]}>
                  智能识别
                </Text>
              </Pressable>

              {(
                [
                  { id: 'today', label: '今天' },
                  { id: 'tomorrow', label: '明天' },
                  { id: 'nextWeek', label: '下周' },
                  { id: 'none', label: '无日期' },
                ] as const
              ).map(item => {
                const active = duePreset === item.id;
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
                    onPress={() => setDuePreset(item.id)}
                  >
                    <Text style={[styles.chipText, { color: active ? colors.accent : colors.textSecondary }]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}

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
                      {PRIORITY_LABELS[p]}优
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {activeProjects.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {activeProjects.map(proj => {
                  const active = projectId === proj.id;
                  return (
                    <Pressable
                      key={proj.id}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                          borderColor: active ? colors.accent : 'transparent',
                        },
                      ]}
                      onPress={() => setProjectId(active ? null : proj.id)}
                    >
                      <IconBadge
                        icon={proj.icon}
                        color={proj.color}
                        fallbackIcon="folder-outline"
                        fallbackColor={active ? colors.accent : colors.textMuted}
                        size={12}
                      />
                      <Text style={[styles.chipText, { color: active ? colors.accent : colors.textSecondary }]}>
                        {proj.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            <View style={[styles.footer, { borderTopColor: colors.divider }]}>
              <View style={styles.footerLeft}>
                <Pressable
                  style={styles.detailBtn}
                  onPress={() => {
                    const seed: TaskEditorSeed = {
                      title: localPreview?.title || title.trim(),
                      note: localPreview?.note,
                      priority: localPreview?.priority ?? priority,
                      dueAt: localPreview?.dueAt ?? computeDueAt(),
                      projectId: localPreview?.projectId !== undefined ? localPreview.projectId : projectId,
                      recurrence: localPreview?.recurrence,
                      reminderTimes: localPreview?.reminderTimes,
                      checklist: localPreview?.checklist,
                    };
                    resetAndClose();
                    onOpenFullEditor(seed);
                  }}
                >
                  <Ionicons name="options-outline" size={16} color={colors.textSecondary} />
                  <Text style={[styles.detailText, { color: colors.textSecondary }]}>详细设置</Text>
                </Pressable>

                {aiConfigured && !isOffline && title.trim().length > 0 ? (
                  <Pressable
                    style={[styles.aiBtn, { backgroundColor: colors.accentSoft }]}
                    disabled={aiParsing}
                    onPress={() => void handleAiParseToEditor()}
                  >
                    {aiParsing ? (
                      <ActivityIndicator size="small" color={colors.accent} />
                    ) : (
                      <Ionicons name="sparkles" size={13} color={colors.accent} />
                    )}
                    <Text style={[styles.aiBtnText, { color: colors.accent }]}>
                      {aiParsing ? '解析中…' : 'AI 拆解'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              <Pressable
                style={[
                  styles.submitBtn,
                  {
                    backgroundColor: title.trim() ? colors.accent : colors.bgSecondary,
                  },
                ]}
                disabled={!title.trim() || submitting}
                onPress={handleSubmit}
              >
                <Ionicons
                  name="arrow-up"
                  size={18}
                  color={title.trim() ? colors.onAccent : colors.textMuted}
                />
              </Pressable>
            </View>
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheetWrap: {
    width: '100%',
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    borderBottomWidth: 0,
    padding: 16,
    gap: 12,
    paddingBottom: 28,
  },
  input: {
    fontSize: 16,
    fontWeight: '500',
    paddingVertical: 6,
  },
  parsePreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
  },
  parsePreviewText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '500',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: 12,
  },
  footerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  detailBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  detailText: {
    fontSize: 13,
    fontWeight: '500',
  },
  aiBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  aiBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  submitBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
