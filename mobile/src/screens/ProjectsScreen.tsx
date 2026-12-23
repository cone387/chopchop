import React, { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  DUE_RANGE_LABELS,
  isOverdue,
  isUnplanned,
  PRIORITY_LABELS,
  resolveDefaultTaskKind,
  resolveEffectiveGroupId,
  TASK_KIND_LABELS,
  type TaskDueRange,
  type TaskGroup,
  type TaskKind,
  type TaskPriority,
  type TaskProject,
  type TaskSelectField,
  type TaskTrashEntry,
  type TaskView,
} from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import { apiClient } from '../services/api';
import IconBadge from '../components/IconBadge';
import AppearancePicker from '../components/AppearancePicker';

interface ProjectsScreenProps {
  onNavigateToTasks: () => void;
}

const DUE_RANGE_KEYS: TaskDueRange[] = ['any', 'today', 'tomorrow', 'week', 'nextWeek', 'overdue', 'none'];

export default function ProjectsScreen({ onNavigateToTasks }: ProjectsScreenProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const sheetBottomPad = Math.max(insets.bottom, 22);
  const androidTopPad = Platform.OS === 'android' ? insets.top : 0;
  const {
    tasks,
    projects,
    groups,
    views,
    fields,
    refreshing,
    setSelection,
    refreshAll,
    createProject,
    updateProject,
    deleteProject,
    applyProjectTaskKind,
    createGroup,
    updateGroup,
    applyGroupTaskKind,
    deleteGroup,
    createView,
    updateView,
    deleteView,
    createField,
    updateField,
    deleteField,
  } = useApp();

  // Dialog state for simple text creation/renaming
  const [promptModal, setPromptModal] = useState<{
    title: string;
    placeholder: string;
    initialValue: string;
    onSubmit: (value: string) => Promise<void>;
  } | null>(null);
  const [promptText, setPromptText] = useState('');

  // Project edit modal
  const [editingProject, setEditingProject] = useState<TaskProject | null>(null);
  const [projName, setProjName] = useState('');
  const [projGroupId, setProjGroupId] = useState<string | null>(null);
  const [projIcon, setProjIcon] = useState<string | null>(null);
  const [projColor, setProjColor] = useState<string | null>(null);
  const [projDefaultKind, setProjDefaultKind] = useState<TaskKind | null>(null);

  // Group edit modal
  const [editingGroup, setEditingGroup] = useState<TaskGroup | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupIcon, setGroupIcon] = useState<string | null>(null);
  const [groupColor, setGroupColor] = useState<string | null>(null);
  const [groupDefaultKind, setGroupDefaultKind] = useState<TaskKind | null>(null);

  // Custom View modal
  const [viewModalOpen, setViewModalOpen] = useState(false);
  const [editingView, setEditingView] = useState<TaskView | null>(null);
  const [viewName, setViewName] = useState('');
  const [viewPriorities, setViewPriorities] = useState<TaskPriority[]>([]);
  const [viewDueRange, setViewDueRange] = useState<TaskDueRange>('any');
  const [viewProjectIds, setViewProjectIds] = useState<string[]>([]);

  // Custom Field modal
  const [fieldModalOpen, setFieldModalOpen] = useState(false);
  const [editingField, setEditingField] = useState<TaskSelectField | null>(null);
  const [fieldName, setFieldName] = useState('');
  const [fieldOptionsText, setFieldOptionsText] = useState('');

  // Trash modal
  const [trashOpen, setTrashOpen] = useState(false);
  const [trashItems, setTrashItems] = useState<TaskTrashEntry[]>([]);
  const [trashLoading, setTrashLoading] = useState(false);

  const openPrompt = (
    title: string,
    placeholder: string,
    initialValue: string,
    onSubmit: (val: string) => Promise<void>
  ) => {
    setPromptText(initialValue);
    setPromptModal({ title, placeholder, initialValue, onSubmit });
  };

  const openProjectEditor = (proj: TaskProject) => {
    setEditingProject(proj);
    setProjName(proj.name);
    setProjGroupId(proj.groupId ?? null);
    setProjIcon(proj.icon ?? null);
    setProjColor(proj.color ?? null);
    setProjDefaultKind(proj.defaultTaskKind ?? null);
  };

  const openGroupEditor = (group: TaskGroup) => {
    setEditingGroup(group);
    setGroupName(group.name);
    setGroupIcon(group.icon ?? null);
    setGroupColor(group.color ?? null);
    setGroupDefaultKind(group.defaultTaskKind ?? null);
  };

  const openViewEditor = (view: TaskView | null) => {
    setEditingView(view);
    setViewName(view?.name ?? '');
    setViewPriorities(view?.priorities ?? []);
    setViewDueRange(view?.dueRange ?? 'any');
    setViewProjectIds(view?.projectIds ?? []);
    setViewModalOpen(true);
  };

  const openFieldEditor = (field: TaskSelectField | null) => {
    setEditingField(field);
    setFieldName(field?.name ?? '');
    setFieldOptionsText(field ? field.options.map(o => o.name).join('\n') : '');
    setFieldModalOpen(true);
  };

  const openTrash = async () => {
    setTrashOpen(true);
    setTrashLoading(true);
    try {
      setTrashItems(await apiClient.listTrash());
    } finally {
      setTrashLoading(false);
    }
  };

  const openSelection = (sel: `project:${string}` | `view:${string}`) => {
    setSelection(sel);
    onNavigateToTasks();
  };

  const getProjectStats = (proj: TaskProject) => {
    const now = Date.now();
    const isIdea = resolveDefaultTaskKind(proj.id, projects, groups) === 'idea';
    let open = 0;
    let overdue = 0;
    let unplanned = 0;
    for (const t of tasks) {
      const match = proj.isDefault ? (t.projectId === proj.id || t.projectId === null) : t.projectId === proj.id;
      if (!match) continue;
      open += 1;
      if (isOverdue(t, now)) overdue += 1;
      else if (!isIdea && isUnplanned(t)) unplanned += 1;
    }
    return { open, overdue, unplanned };
  };

  const activeProjects = projects.filter(p => !p.archivedAt);
  const archivedProjects = projects.filter(p => Boolean(p.archivedAt));

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bgPrimary }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: colors.divider }]}>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>整理</Text>
        <View style={styles.headerBtns}>
          <Pressable
            style={[styles.smallBtn, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
            onPress={() =>
              openPrompt('新建分组', '输入分组名称', '', async name => {
                await createGroup(name);
              })
            }
          >
            <Ionicons name="folder-open-outline" size={15} color={colors.textPrimary} />
            <Text style={[styles.smallBtnText, { color: colors.textPrimary }]}>新分组</Text>
          </Pressable>
          <Pressable
            style={[styles.smallBtn, { backgroundColor: colors.accent, borderColor: colors.accent }]}
            onPress={() =>
              openPrompt('新建项目', '输入项目名称', '', async name => {
                await createProject(name);
              })
            }
          >
            <Ionicons name="add" size={16} color={colors.onAccent} />
            <Text style={[styles.smallBtnText, { color: colors.onAccent }]}>新项目</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Platform.OS === 'ios' ? insets.bottom + 92 : 40 },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refreshAll(false)}
            tintColor={colors.accent}
          />
        }
      >
        {/* Groups & Projects */}
        {groups.map(group => {
          const groupProjects = activeProjects
            .filter(p => resolveEffectiveGroupId(p, groups) === group.id)
            .sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
          return (
            <View key={group.id} style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
              <View style={styles.cardHeader}>
                <View style={styles.groupTitleRow}>
                  <IconBadge
                    icon={group.icon}
                    color={group.color}
                    fallbackIcon="folder-open-outline"
                    fallbackColor={colors.textSecondary}
                    size={16}
                  />
                  <Text style={[styles.cardTitle, { color: colors.textSecondary }]}>{group.name}</Text>
                </View>
                <View style={styles.rowActions}>
                  <Pressable
                    hitSlop={8}
                    onPress={() =>
                      openPrompt(`在「${group.name}」下新建项目`, '项目名称', '', async name => {
                        await createProject(name, group.id);
                      })
                    }
                  >
                    <Ionicons name="add-circle-outline" size={19} color={colors.accent} />
                  </Pressable>
                  <Pressable hitSlop={8} onPress={() => openGroupEditor(group)}>
                    <Ionicons name="pencil-outline" size={17} color={colors.textMuted} />
                  </Pressable>
                  {!group.isDefault ? (
                    <Pressable
                      hitSlop={8}
                      onPress={() =>
                        Alert.alert('删除分组', `确定删除分组「${group.name}」吗？`, [
                          { text: '取消', style: 'cancel' },
                          {
                            text: '删除',
                            style: 'destructive',
                            onPress: () => void deleteGroup(group.id),
                          },
                        ])
                      }
                    >
                      <Ionicons name="trash-outline" size={17} color={colors.danger} />
                    </Pressable>
                  ) : null}
                </View>
              </View>

              {groupProjects.length === 0 ? (
                <Text style={[styles.emptyInline, { color: colors.textMuted }]}>暂无项目</Text>
              ) : (
                groupProjects.map(proj => (
                  <Pressable
                    key={proj.id}
                    style={[styles.itemRow, { borderTopColor: colors.divider }]}
                    onPress={() => openSelection(`project:${proj.id}`)}
                  >
                    <IconBadge
                      icon={proj.icon}
                      color={proj.color}
                      fallbackIcon={proj.isFavorite ? 'star' : 'folder-outline'}
                      fallbackColor={proj.isFavorite ? colors.warning : colors.accent}
                      size={18}
                    />
                    <View style={styles.flex}>
                      <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                        {proj.name}
                      </Text>
                      {resolveDefaultTaskKind(proj.id, projects, groups) === 'idea' ? (
                        <Text style={[styles.itemSub, { color: colors.textMuted }]}>
                          愿望模式 · 不计入待规划
                        </Text>
                      ) : null}
                    </View>
                    {(() => {
                      const stats = getProjectStats(proj);
                      if (stats.open === 0) return null;
                      if (stats.overdue > 0) {
                        return (
                          <View style={[styles.countPill, { backgroundColor: '#e5484d' }]}>
                            <Text style={[styles.countPillNum, { color: '#ffffff' }]}>
                              {stats.overdue > 99 ? '99+' : stats.overdue}
                            </Text>
                            <Text style={[styles.countPillDen, { color: '#ffffff' }]}>/{stats.open}</Text>
                          </View>
                        );
                      }
                      if (stats.unplanned > 0) {
                        return (
                          <View style={[styles.countPill, { backgroundColor: '#f59e0b' }]}>
                            <Text style={[styles.countPillNum, { color: '#ffffff' }]}>
                              {stats.unplanned > 99 ? '99+' : stats.unplanned}
                            </Text>
                            <Text style={[styles.countPillDen, { color: '#ffffff' }]}>/{stats.open}</Text>
                          </View>
                        );
                      }
                      return (
                        <Text style={[styles.countText, { color: colors.textMuted }]}>
                          {stats.open}
                        </Text>
                      );
                    })()}
                    <Pressable hitSlop={8} onPress={() => openProjectEditor(proj)}>
                      <Ionicons name="ellipsis-horizontal" size={18} color={colors.textMuted} />
                    </Pressable>
                  </Pressable>
                ))
              )}
            </View>
          );
        })}

        {/* Custom Views */}
        <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: colors.textSecondary }]}>自定义视图</Text>
            <Pressable hitSlop={8} onPress={() => openViewEditor(null)}>
              <Ionicons name="add-circle-outline" size={19} color={colors.accent} />
            </Pressable>
          </View>
          {views.length === 0 ? (
            <Text style={[styles.emptyInline, { color: colors.textMuted }]}>
              可按项目、优先级、截止范围组合常用筛选视图
            </Text>
          ) : (
            views.map(v => (
              <Pressable
                key={v.id}
                style={[styles.itemRow, { borderTopColor: colors.divider }]}
                onPress={() => openSelection(`view:${v.id}`)}
              >
                <Ionicons name="funnel-outline" size={17} color={colors.brandMint} />
                <View style={styles.flex}>
                  <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                    {v.name}
                  </Text>
                  <Text style={[styles.itemSub, { color: colors.textMuted }]}>
                    {DUE_RANGE_LABELS[v.dueRange]}
                    {v.priorities.length
                      ? ` · ${v.priorities.map(p => PRIORITY_LABELS[p]).join('/')}`
                      : ''}
                  </Text>
                </View>
                <Pressable hitSlop={8} onPress={() => openViewEditor(v)}>
                  <Ionicons name="pencil-outline" size={17} color={colors.textMuted} />
                </Pressable>
                <Pressable
                  hitSlop={8}
                  onPress={() =>
                    Alert.alert('删除视图', `确定删除「${v.name}」吗？`, [
                      { text: '取消', style: 'cancel' },
                      { text: '删除', style: 'destructive', onPress: () => void deleteView(v.id) },
                    ])
                  }
                >
                  <Ionicons name="trash-outline" size={17} color={colors.danger} />
                </Pressable>
              </Pressable>
            ))
          )}
        </View>

        {/* Custom Fields */}
        <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: colors.textSecondary }]}>自定义字段</Text>
            <Pressable hitSlop={8} onPress={() => openFieldEditor(null)}>
              <Ionicons name="add-circle-outline" size={19} color={colors.accent} />
            </Pressable>
          </View>
          {fields.length === 0 ? (
            <Text style={[styles.emptyInline, { color: colors.textMuted }]}>
              暂无单选自定义字段（如场景、精力等级、状态）
            </Text>
          ) : (
            fields.map(f => (
              <View key={f.id} style={[styles.itemRow, { borderTopColor: colors.divider }]}>
                <Ionicons name="pricetag-outline" size={17} color={colors.brandCoral} />
                <View style={styles.flex}>
                  <Text style={[styles.itemTitle, { color: colors.textPrimary }]}>{f.name}</Text>
                  <Text style={[styles.itemSub, { color: colors.textMuted }]} numberOfLines={1}>
                    {f.options.map(o => o.name).join(' / ') || '无选项'}
                  </Text>
                </View>
                <Pressable hitSlop={8} onPress={() => openFieldEditor(f)}>
                  <Ionicons name="pencil-outline" size={17} color={colors.textMuted} />
                </Pressable>
                <Pressable
                  hitSlop={8}
                  onPress={() =>
                    Alert.alert('删除字段', `确定删除字段「${f.name}」吗？`, [
                      { text: '取消', style: 'cancel' },
                      { text: '删除', style: 'destructive', onPress: () => void deleteField(f.id) },
                    ])
                  }
                >
                  <Ionicons name="trash-outline" size={17} color={colors.danger} />
                </Pressable>
              </View>
            ))
          )}
        </View>

        {/* Archived Projects */}
        {archivedProjects.length > 0 ? (
          <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            <Text style={[styles.cardTitle, { color: colors.textSecondary, marginBottom: 4 }]}>
              已归档项目（{archivedProjects.length}）
            </Text>
            {archivedProjects.map(proj => (
              <View key={proj.id} style={[styles.itemRow, { borderTopColor: colors.divider }]}>
                <Ionicons name="archive-outline" size={17} color={colors.textMuted} />
                <Text style={[styles.itemTitle, styles.flex, { color: colors.textMuted }]} numberOfLines={1}>
                  {proj.name}
                </Text>
                <Pressable onPress={() => void updateProject(proj.id, { archived: false })}>
                  <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '600' }}>取消归档</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        {/* Trash Entry */}
        <Pressable
          style={[styles.card, styles.trashBtn, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
          onPress={() => void openTrash()}
        >
          <Ionicons name="trash-outline" size={20} color={colors.danger} />
          <Text style={[styles.itemTitle, styles.flex, { color: colors.textPrimary }]}>回收站</Text>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </Pressable>
      </ScrollView>

      {/* Generic Prompt Modal */}
      <Modal visible={Boolean(promptModal)} transparent animationType="fade" onRequestClose={() => setPromptModal(null)}>
        <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={() => setPromptModal(null)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.keyboardFill}>
            <Pressable style={[styles.dialog, { backgroundColor: colors.bgCard, borderColor: colors.border }]} onPress={e => e.stopPropagation()}>
              <Text style={[styles.dialogTitle, { color: colors.textPrimary }]}>{promptModal?.title}</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.bgInput, color: colors.textPrimary, borderColor: colors.border }]}
                value={promptText}
                onChangeText={setPromptText}
                placeholder={promptModal?.placeholder}
                placeholderTextColor={colors.textMuted}
                autoFocus
                returnKeyType="done"
              />
              <View style={styles.dialogActions}>
                <Pressable style={styles.dialogBtn} onPress={() => setPromptModal(null)}>
                  <Text style={{ color: colors.textSecondary }}>取消</Text>
                </Pressable>
                <Pressable
                  style={[styles.dialogBtn, { backgroundColor: colors.accent }]}
                  onPress={async () => {
                    const val = promptText.trim();
                    if (!val || !promptModal) return;
                    try {
                      await promptModal.onSubmit(val);
                      setPromptModal(null);
                    } catch (err) {
                      Alert.alert('操作失败', err instanceof Error ? err.message : '请重试');
                    }
                  }}
                >
                  <Text style={{ color: colors.onAccent, fontWeight: '600' }}>确定</Text>
                </Pressable>
              </View>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>

      {/* Project Manage Modal */}
      <Modal visible={Boolean(editingProject)} transparent animationType="slide" onRequestClose={() => setEditingProject(null)}>
        <Pressable style={[styles.sheetBackdrop, { backgroundColor: colors.overlay }]} onPress={() => setEditingProject(null)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.sheetKeyboardWrap}>
            <Pressable
              style={[styles.sheet, { backgroundColor: colors.bgCard, borderColor: colors.border, paddingBottom: sheetBottomPad }]}
              onPress={e => e.stopPropagation()}
            >
              <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.sheetScrollContent}
              >
              <Text style={[styles.dialogTitle, { color: colors.textPrimary }]}>管理项目</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.bgInput, color: colors.textPrimary, borderColor: colors.border }]}
                value={projName}
                onChangeText={setProjName}
                placeholder="项目名称"
                placeholderTextColor={colors.textMuted}
              />

              <AppearancePicker
                icon={projIcon}
                color={projColor}
                onChangeIcon={setProjIcon}
                onChangeColor={setProjColor}
              />

              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>所属分组</Text>
              <View style={styles.chipWrap}>
                {groups.map(g => {
                  const active = projGroupId === g.id;
                  return (
                    <Pressable
                      key={g.id}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                          borderColor: active ? colors.accent : 'transparent',
                        },
                      ]}
                      onPress={() => setProjGroupId(g.id)}
                    >
                      <Text style={{ color: active ? colors.accent : colors.textPrimary, fontSize: 13 }}>{g.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={styles.fieldLabelRow}>
                <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>默认任务类型</Text>
                {editingProject ? (
                  <Pressable
                    style={[styles.applyKindBtn, { borderColor: colors.border, backgroundColor: colors.bgSecondary }]}
                    onPress={() => {
                      const parent = projGroupId ? groups.find(g => g.id === projGroupId) : undefined;
                      const effectiveKind: TaskKind = projDefaultKind ?? parent?.defaultTaskKind ?? 'todo';
                      const label = TASK_KIND_LABELS[effectiveKind];
                      const warn =
                        effectiveKind === 'idea'
                          ? '转为愿望模式会清空这些任务已有的截止时间、提醒与重复规则。'
                          : effectiveKind === 'habit'
                            ? '转为习惯模式会补齐每日打卡周期与今日截止时间。'
                            : effectiveKind === 'routine'
                              ? '转为周期必办模式会补齐重复周期与截止时间。'
                              : '转为待办模式会移除重复规则，保留已有日期与提醒。';
                      Alert.alert(
                        `应用「${label}」到现有任务`,
                        `将清单「${editingProject.name}」下所有未完成任务统一转换为「${label}」？${warn}`,
                        [
                          { text: '取消', style: 'cancel' },
                          {
                            text: '确认应用',
                            onPress: async () => {
                              try {
                                if (projDefaultKind !== (editingProject.defaultTaskKind ?? null)) {
                                  await updateProject(editingProject.id, { defaultTaskKind: projDefaultKind });
                                }
                                const res = await applyProjectTaskKind(editingProject.id, effectiveKind);
                                Alert.alert('已完成', `已将 ${res.updated} 条未完成任务转为「${label}」。`);
                              } catch (err) {
                                Alert.alert('应用失败', err instanceof Error ? err.message : String(err));
                              }
                            },
                          },
                        ]
                      );
                    }}
                  >
                    <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '600' }}>应用到现有任务</Text>
                  </Pressable>
                ) : null}
              </View>
              <View style={styles.chipWrap}>
                {([
                  {
                    id: null as TaskKind | null,
                    label: (() => {
                      const parent = projGroupId ? groups.find(g => g.id === projGroupId) : undefined;
                      const inherited = parent?.defaultTaskKind ?? 'todo';
                      return `跟随分组(${TASK_KIND_LABELS[inherited]})`;
                    })(),
                  },
                  { id: 'todo' as TaskKind, label: TASK_KIND_LABELS.todo },
                  { id: 'habit' as TaskKind, label: TASK_KIND_LABELS.habit },
                  { id: 'routine' as TaskKind, label: TASK_KIND_LABELS.routine },
                  { id: 'idea' as TaskKind, label: TASK_KIND_LABELS.idea },
                ]).map(opt => {
                  const active = projDefaultKind === opt.id;
                  return (
                    <Pressable
                      key={opt.id ?? 'inherit'}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                          borderColor: active ? colors.accent : 'transparent',
                        },
                      ]}
                      onPress={() => setProjDefaultKind(opt.id)}
                    >
                      <Text style={{ color: active ? colors.accent : colors.textPrimary, fontSize: 13 }}>
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {editingProject ? (
                <View style={styles.toggleList}>
                  <Pressable
                    style={styles.toggleRow}
                    onPress={async () => {
                      await updateProject(editingProject.id, { isFavorite: !editingProject.isFavorite });
                      setEditingProject({ ...editingProject, isFavorite: !editingProject.isFavorite });
                    }}
                  >
                    <Ionicons
                      name={editingProject.isFavorite ? 'star' : 'star-outline'}
                      size={18}
                      color={colors.warning}
                    />
                    <Text style={{ color: colors.textPrimary, flex: 1 }}>
                      {editingProject.isFavorite ? '取消收藏' : '设为收藏项目'}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
              <View style={styles.dialogActions}>
                {editingProject && !editingProject.isDefault ? (
                  <>
                    <Pressable
                      style={[styles.dialogBtn, { backgroundColor: colors.bgSecondary }]}
                      onPress={async () => {
                        await updateProject(editingProject.id, { archived: true });
                        setEditingProject(null);
                      }}
                    >
                      <Text style={{ color: colors.textSecondary }}>归档</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.dialogBtn, { backgroundColor: colors.dangerSoft }]}
                      onPress={() =>
                        Alert.alert('删除项目', `确定删除「${editingProject.name}」吗？`, [
                          { text: '取消', style: 'cancel' },
                          {
                            text: '删除',
                            style: 'destructive',
                            onPress: async () => {
                              await deleteProject(editingProject.id);
                              setEditingProject(null);
                            },
                          },
                        ])
                      }
                    >
                      <Text style={{ color: colors.danger, fontWeight: '600' }}>删除</Text>
                    </Pressable>
                  </>
                ) : null}
                <Pressable
                  style={[styles.dialogBtn, { backgroundColor: colors.accent }]}
                  onPress={async () => {
                    if (!editingProject || !projName.trim()) return;
                    await updateProject(editingProject.id, {
                      name: projName.trim(),
                      groupId: projGroupId,
                      icon: projIcon,
                      color: projColor,
                      defaultTaskKind: projDefaultKind,
                    });
                    setEditingProject(null);
                  }}
                >
                  <Text style={{ color: colors.onAccent, fontWeight: '600' }}>保存</Text>
                </Pressable>
              </View>
              </ScrollView>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>

      {/* Group Manage Modal */}
      <Modal visible={Boolean(editingGroup)} transparent animationType="slide" onRequestClose={() => setEditingGroup(null)}>
        <Pressable style={[styles.sheetBackdrop, { backgroundColor: colors.overlay }]} onPress={() => setEditingGroup(null)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.sheetKeyboardWrap}>
            <Pressable
              style={[styles.sheet, { backgroundColor: colors.bgCard, borderColor: colors.border, paddingBottom: sheetBottomPad }]}
              onPress={e => e.stopPropagation()}
            >
              <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.sheetScrollContent}
              >
              <Text style={[styles.dialogTitle, { color: colors.textPrimary }]}>编辑分组</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.bgInput, color: colors.textPrimary, borderColor: colors.border }]}
                value={groupName}
                onChangeText={setGroupName}
                placeholder="分组名称"
                placeholderTextColor={colors.textMuted}
                editable={!editingGroup?.isDefault}
              />
              <AppearancePicker
                icon={groupIcon}
                color={groupColor}
                onChangeIcon={setGroupIcon}
                onChangeColor={setGroupColor}
              />
              <View style={styles.fieldLabelRow}>
                <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>默认任务类型</Text>
                {editingGroup ? (
                  <Pressable
                    style={[styles.applyKindBtn, { borderColor: colors.border, backgroundColor: colors.bgSecondary }]}
                    onPress={() => {
                      const effectiveKind: TaskKind = groupDefaultKind ?? 'todo';
                      const label = TASK_KIND_LABELS[effectiveKind];
                      const warn =
                        effectiveKind === 'idea'
                          ? '转为愿望模式会清空这些任务已有的截止时间、提醒与重复规则。'
                          : effectiveKind === 'habit'
                            ? '转为习惯模式会补齐每日打卡周期与今日截止时间。'
                            : effectiveKind === 'routine'
                              ? '转为周期必办模式会补齐重复周期与截止时间。'
                              : '转为待办模式会移除重复规则，保留已有日期与提醒。';
                      Alert.alert(
                        `应用「${label}」到分组下现有任务`,
                        `将分组「${editingGroup.name}」下所有跟随分组默认的未完成任务统一转换为「${label}」（单独设置了其他模式的清单不受影响）？${warn}`,
                        [
                          { text: '取消', style: 'cancel' },
                          {
                            text: '确认应用',
                            onPress: async () => {
                              try {
                                if (groupDefaultKind !== (editingGroup.defaultTaskKind ?? null)) {
                                  await updateGroup(editingGroup.id, { defaultTaskKind: groupDefaultKind });
                                }
                                const res = await applyGroupTaskKind(editingGroup.id, effectiveKind);
                                Alert.alert('已完成', `已将 ${res.updated} 条未完成任务转为「${label}」。`);
                              } catch (err) {
                                Alert.alert('应用失败', err instanceof Error ? err.message : String(err));
                              }
                            },
                          },
                        ]
                      );
                    }}
                  >
                    <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '600' }}>应用到现有任务</Text>
                  </Pressable>
                ) : null}
              </View>
              <View style={styles.chipWrap}>
                {([
                  { id: null as TaskKind | null, label: '默认(待办)' },
                  { id: 'todo' as TaskKind, label: TASK_KIND_LABELS.todo },
                  { id: 'habit' as TaskKind, label: TASK_KIND_LABELS.habit },
                  { id: 'routine' as TaskKind, label: TASK_KIND_LABELS.routine },
                  { id: 'idea' as TaskKind, label: TASK_KIND_LABELS.idea },
                ]).map(opt => {
                  const active = groupDefaultKind === opt.id;
                  return (
                    <Pressable
                      key={opt.id ?? 'default'}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                          borderColor: active ? colors.accent : 'transparent',
                        },
                      ]}
                      onPress={() => setGroupDefaultKind(opt.id)}
                    >
                      <Text style={{ color: active ? colors.accent : colors.textPrimary, fontSize: 13 }}>
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={styles.dialogActions}>
                <Pressable style={styles.dialogBtn} onPress={() => setEditingGroup(null)}>
                  <Text style={{ color: colors.textSecondary }}>取消</Text>
                </Pressable>
                <Pressable
                  style={[styles.dialogBtn, { backgroundColor: colors.accent }]}
                  onPress={async () => {
                    if (!editingGroup) return;
                    const nameTrim = groupName.trim();
                    await updateGroup(editingGroup.id, {
                      ...(!editingGroup.isDefault && nameTrim ? { name: nameTrim } : {}),
                      icon: groupIcon,
                      color: groupColor,
                      defaultTaskKind: groupDefaultKind,
                    });
                    setEditingGroup(null);
                  }}
                >
                  <Text style={{ color: colors.onAccent, fontWeight: '600' }}>保存</Text>
                </Pressable>
              </View>
              </ScrollView>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>

      {/* Custom View Editor Modal */}
      <Modal visible={viewModalOpen} transparent animationType="slide" onRequestClose={() => setViewModalOpen(false)}>
        <Pressable style={[styles.sheetBackdrop, { backgroundColor: colors.overlay }]} onPress={() => setViewModalOpen(false)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.sheetKeyboardWrap}>
            <Pressable
              style={[styles.sheet, { backgroundColor: colors.bgCard, borderColor: colors.border, paddingBottom: sheetBottomPad }]}
              onPress={e => e.stopPropagation()}
            >
              <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetScrollContent}>
            <Text style={[styles.dialogTitle, { color: colors.textPrimary }]}>
              {editingView ? '编辑视图' : '新建视图'}
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.bgInput, color: colors.textPrimary, borderColor: colors.border }]}
              value={viewName}
              onChangeText={setViewName}
              placeholder="视图名称"
              placeholderTextColor={colors.textMuted}
            />
            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>截止范围</Text>
            <View style={styles.chipWrap}>
              {DUE_RANGE_KEYS.map(r => {
                const active = viewDueRange === r;
                return (
                  <Pressable
                    key={r}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                        borderColor: active ? colors.accent : 'transparent',
                      },
                    ]}
                    onPress={() => setViewDueRange(r)}
                  >
                    <Text style={{ color: active ? colors.accent : colors.textPrimary, fontSize: 12 }}>
                      {DUE_RANGE_LABELS[r]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>优先级（不选则全部）</Text>
            <View style={styles.chipWrap}>
              {(['high', 'medium', 'low'] as TaskPriority[]).map(p => {
                const active = viewPriorities.includes(p);
                return (
                  <Pressable
                    key={p}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                        borderColor: active ? colors.accent : 'transparent',
                      },
                    ]}
                    onPress={() =>
                      setViewPriorities(curr =>
                        curr.includes(p) ? curr.filter(x => x !== p) : [...curr, p]
                      )
                    }
                  >
                    <Text style={{ color: active ? colors.accent : colors.textPrimary, fontSize: 12 }}>
                      {PRIORITY_LABELS[p]}优先级
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.dialogActions}>
              <Pressable style={styles.dialogBtn} onPress={() => setViewModalOpen(false)}>
                <Text style={{ color: colors.textSecondary }}>取消</Text>
              </Pressable>
              <Pressable
                style={[styles.dialogBtn, { backgroundColor: colors.accent }]}
                onPress={async () => {
                  const name = viewName.trim();
                  if (!name) return;
                  const payload = {
                    name,
                    dueRange: viewDueRange,
                    priorities: viewPriorities,
                    projectIds: viewProjectIds,
                  };
                  if (editingView) await updateView(editingView.id, payload);
                  else await createView(payload);
                  setViewModalOpen(false);
                }}
              >
                <Text style={{ color: colors.onAccent, fontWeight: '600' }}>保存</Text>
              </Pressable>
            </View>
              </ScrollView>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>

      {/* Custom Field Editor Modal */}
      <Modal visible={fieldModalOpen} transparent animationType="slide" onRequestClose={() => setFieldModalOpen(false)}>
        <Pressable style={[styles.sheetBackdrop, { backgroundColor: colors.overlay }]} onPress={() => setFieldModalOpen(false)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.sheetKeyboardWrap}>
            <Pressable
              style={[styles.sheet, { backgroundColor: colors.bgCard, borderColor: colors.border, paddingBottom: sheetBottomPad }]}
              onPress={e => e.stopPropagation()}
            >
              <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetScrollContent}>
            <Text style={[styles.dialogTitle, { color: colors.textPrimary }]}>
              {editingField ? '编辑自定义字段' : '新建自定义字段'}
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.bgInput, color: colors.textPrimary, borderColor: colors.border }]}
              value={fieldName}
              onChangeText={setFieldName}
              placeholder="字段名称（如：场景、精力）"
              placeholderTextColor={colors.textMuted}
            />
            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>选项（每行一个）</Text>
            <TextInput
              style={[
                styles.input,
                styles.multilineInput,
                { backgroundColor: colors.bgInput, color: colors.textPrimary, borderColor: colors.border },
              ]}
              value={fieldOptionsText}
              onChangeText={setFieldOptionsText}
              placeholder={'高专注\n碎片时间\n外出'}
              placeholderTextColor={colors.textMuted}
              multiline
              textAlignVertical="top"
            />
            <View style={styles.dialogActions}>
              <Pressable style={styles.dialogBtn} onPress={() => setFieldModalOpen(false)}>
                <Text style={{ color: colors.textSecondary }}>取消</Text>
              </Pressable>
              <Pressable
                style={[styles.dialogBtn, { backgroundColor: colors.accent }]}
                onPress={async () => {
                  const name = fieldName.trim();
                  const options = fieldOptionsText
                    .split('\n')
                    .map(s => s.trim())
                    .filter(Boolean);
                  if (!name) return;
                  if (editingField) await updateField(editingField.id, { name, options });
                  else await createField({ name, options });
                  setFieldModalOpen(false);
                }}
              >
                <Text style={{ color: colors.onAccent, fontWeight: '600' }}>保存</Text>
              </Pressable>
            </View>
              </ScrollView>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>

      {/* Trash Modal */}
      <Modal visible={trashOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setTrashOpen(false)}>
        <View style={[styles.safe, { backgroundColor: colors.bgPrimary, paddingTop: androidTopPad }]}>
          <View style={[styles.header, { backgroundColor: colors.bgCard, borderBottomColor: colors.border }]}>
            <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>回收站</Text>
            <Pressable onPress={() => setTrashOpen(false)} hitSlop={10}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </Pressable>
          </View>
          <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Platform.OS === 'ios' ? insets.bottom + 92 : 40 },
        ]}
      >
            {trashLoading ? (
              <Text style={[styles.emptyInline, { color: colors.textMuted }]}>加载中…</Text>
            ) : trashItems.length === 0 ? (
              <Text style={[styles.emptyInline, { color: colors.textMuted, textAlign: 'center', marginTop: 40 }]}>
                回收站为空
              </Text>
            ) : (
              trashItems.map(item => (
                <View
                  key={item.id}
                  style={[styles.card, styles.trashRow, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
                >
                  <View style={styles.flex}>
                    <Text style={[styles.itemTitle, { color: colors.textPrimary }]}>{item.name}</Text>
                    <Text style={[styles.itemSub, { color: colors.textMuted }]}>
                      {item.kind === 'task' ? '任务' : item.kind === 'project' ? '项目' : '分组'}
                    </Text>
                  </View>
                  <Pressable
                    style={[styles.trashAction, { backgroundColor: colors.accentSoft }]}
                    onPress={async () => {
                      await apiClient.restoreTrash(item.id);
                      setTrashItems(curr => curr.filter(x => x.id !== item.id));
                      void refreshAll(true);
                    }}
                  >
                    <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '600' }}>恢复</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.trashAction, { backgroundColor: colors.dangerSoft }]}
                    onPress={async () => {
                      await apiClient.purgeTrash(item.id);
                      setTrashItems(curr => curr.filter(x => x.id !== item.id));
                    }}
                  >
                    <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '600' }}>彻底删除</Text>
                  </Pressable>
                </View>
              ))
            )}
          </ScrollView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '700',
  },
  headerBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
  },
  smallBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 40,
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 8,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  groupTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sheetScrollContent: {
    gap: 10,
  },
  cardTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '500',
  },
  itemSub: {
    fontSize: 12,
    marginTop: 2,
  },
  countText: {
    fontSize: 13,
    fontWeight: '600',
  },
  countPill: {
    flexDirection: 'row',
    alignItems: 'baseline',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  countPillNum: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  countPillDen: {
    fontSize: 11,
    fontWeight: '600',
    opacity: 0.82,
    fontVariant: ['tabular-nums'],
  },
  emptyInline: {
    fontSize: 13,
    paddingTop: 4,
  },
  trashBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  trashRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  trashAction: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  keyboardFill: {
    width: '100%',
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheetKeyboardWrap: {
    width: '100%',
    maxHeight: '88%',
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 4,
  },
  dialog: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 10,
    maxHeight: '100%',
  },
  dialogTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  applyKindBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 7,
    borderWidth: 1,
  },
  input: {
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  multilineInput: {
    height: 110,
    paddingTop: 10,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  toggleList: {
    gap: 10,
    paddingVertical: 4,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dialogActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 4,
  },
  dialogBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 9,
  },
});
