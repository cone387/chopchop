import React, { useState } from 'react';
import {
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
import { Ionicons } from '@expo/vector-icons';
import { PRIORITY_LABELS, type TaskPriority } from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import { endOfDay } from '../utils/taskHelpers';

interface QuickAddModalProps {
  visible: boolean;
  defaultProjectId?: string | null;
  defaultDueToday?: boolean;
  onClose: () => void;
  onOpenFullEditor: (seed: { title: string; priority: TaskPriority; dueAt: number | null; projectId: string | null }) => void;
}

export default function QuickAddModal({
  visible,
  defaultProjectId = null,
  defaultDueToday = false,
  onClose,
  onOpenFullEditor,
}: QuickAddModalProps) {
  const { colors } = useTheme();
  const { createTask, projects } = useApp();

  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [duePreset, setDuePreset] = useState<'none' | 'today' | 'tomorrow' | 'nextWeek'>(
    defaultDueToday ? 'today' : 'none'
  );
  const [projectId, setProjectId] = useState<string | null>(defaultProjectId);
  const [submitting, setSubmitting] = useState(false);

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
      await createTask({
        title: trimmed,
        priority,
        dueAt: computeDueAt(),
        projectId,
      });
      resetAndClose();
    } finally {
      setSubmitting(false);
    }
  };

  const activeProjects = projects.filter(p => !p.archivedAt);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={resetAndClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={resetAndClose}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.sheetWrap}
        >
          <Pressable
            style={[styles.sheet, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
            onPress={e => e.stopPropagation()}
          >
            <TextInput
              style={[styles.input, { color: colors.textPrimary }]}
              placeholder="准备做什么？"
              placeholderTextColor={colors.textMuted}
              value={title}
              onChangeText={setTitle}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={handleSubmit}
            />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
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
                      <Ionicons
                        name="folder-outline"
                        size={12}
                        color={active ? colors.accent : colors.textMuted}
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
              <Pressable
                style={styles.detailBtn}
                onPress={() => {
                  const seed = { title: title.trim(), priority, dueAt: computeDueAt(), projectId };
                  resetAndClose();
                  onOpenFullEditor(seed);
                }}
              >
                <Ionicons name="options-outline" size={16} color={colors.textSecondary} />
                <Text style={[styles.detailText, { color: colors.textSecondary }]}>详细设置</Text>
              </Pressable>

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
    fontSize: 17,
    fontWeight: '500',
    paddingVertical: 6,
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
  submitBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
