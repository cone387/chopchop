import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import TaskRow from '../components/TaskRow';
import QuickAddModal from '../components/QuickAddModal';
import TaskEditorModal, { type TaskEditorSeed } from '../components/TaskEditorModal';
import OverdueSeriesBanner from '../components/OverdueSeriesBanner';
import SearchModal from '../components/SearchModal';
import IconBadge from '../components/IconBadge';
import {
  endOfDay,
  getOverdueRecurringGroups,
  groupTasks,
  matchesSelection,
  selectionTitle,
  sortTasks,
  type TaskSelection,
} from '../utils/taskHelpers';
import type { TaskRecord } from '@chopchop/shared';

const BUILTIN_SELECTIONS: { key: TaskSelection; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'today', label: '今日', icon: 'sunny-outline' },
  { key: 'inbox', label: '收件箱', icon: 'file-tray-outline' },
  { key: 'upcoming', label: '即将到来', icon: 'calendar-outline' },
  { key: 'unplanned', label: '未规划', icon: 'albums-outline' },
  { key: 'all', label: '全部任务', icon: 'layers-outline' },
  { key: 'done', label: '已完成', icon: 'checkmark-done-outline' },
];

export default function TasksScreen() {
  const { colors } = useTheme();
  const {
    tasks,
    doneTasks,
    totalDone,
    projects,
    views,
    fields,
    activeReminderCount,
    wsConnected,
    isOffline,
    pendingSyncCount,
    syncIssues,
    setSyncIssuesOpen,
    refreshing,
    selection,
    setSelection,
    uiPrefs,
    updateUiPrefs,
    setReminderModalOpen,
    editingTask,
    setEditingTask,
    refreshAll,
    loadMoreDone,
    updateTask,
    completeTask,
    reopenTask,
    deleteTask,
    toggleChecklistItem,
    completeOverdueSeries,
    deleteOverdueSeries,
  } = useApp();

  const [searchOpen, setSearchOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [createSeed, setCreateSeed] = useState<TaskEditorSeed | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [todayCelebrated, setTodayCelebrated] = useState(false);
  const [undoToast, setUndoToast] = useState<{
    text: string;
    onUndo: () => void;
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showUndoToast = (text: string, onUndo: () => void) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoToast({ text, onUndo });
    undoTimerRef.current = setTimeout(() => {
      setUndoToast(null);
      undoTimerRef.current = null;
    }, 4200);
  };

  useEffect(() => () => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
  }, []);

  const projectMap = useMemo(() => new Map(projects.map(p => [p.id, p])), [projects]);

  const filteredTasks = useMemo(() => {
    const source =
      selection === 'done'
        ? doneTasks
        : uiPrefs.showDoneInLists
          ? [...tasks, ...doneTasks]
          : tasks;
    const matched = source.filter(t => matchesSelection(t, selection, projects, views));
    return sortTasks(matched, uiPrefs.sortMode);
  }, [tasks, doneTasks, selection, projects, views, uiPrefs.sortMode, uiPrefs.showDoneInLists]);

  const overdueSeries = useMemo(
    () => (selection === 'done' ? [] : getOverdueRecurringGroups(filteredTasks)),
    [filteredTasks, selection]
  );

  const listSections = useMemo(
    () => groupTasks(filteredTasks, uiPrefs.groupMode, projects, fields),
    [filteredTasks, uiPrefs.groupMode, projects, fields]
  );

  const boardSections = useMemo(
    () => groupTasks(filteredTasks, uiPrefs.boardGroupMode, projects, fields),
    [filteredTasks, uiPrefs.boardGroupMode, projects, fields]
  );

  const countForSelection = (sel: TaskSelection) => {
    if (sel === 'done') return totalDone;
    return tasks.filter(t => matchesSelection(t, sel, projects, views)).length;
  };

  const title = selectionTitle(selection, projects, views);
  const activeProjectId = selection.startsWith('project:') ? selection.slice('project:'.length) : null;

  const todayOpenCount = useMemo(
    () => tasks.filter(t => t.status === 'open' && matchesSelection(t, 'today', projects, views)).length,
    [tasks, projects, views]
  );

  useEffect(() => {
    if (selection !== 'today' || todayOpenCount > 0) {
      setTodayCelebrated(false);
    }
  }, [selection, todayOpenCount]);

  const handleToggleTask = (task: TaskRecord) => {
    if (task.status === 'done') {
      void reopenTask(task.id);
      return;
    }
    const wasLastToday =
      selection === 'today' &&
      todayOpenCount === 1 &&
      matchesSelection(task, 'today', projects, views);
    void completeTask(task.id);
    if (wasLastToday) setTodayCelebrated(true);
    showUndoToast(`已完成「${task.title}」`, () => {
      void reopenTask(task.id);
    });
  };

  const handlePostponeTomorrow = (task: TaskRecord) => {
    const prevDue = task.dueAt;
    const tomorrowBase = new Date(Date.now() + 86_400_000);
    let nextDue = endOfDay(tomorrowBase.getTime());
    if (prevDue != null) {
      const old = new Date(prevDue);
      tomorrowBase.setHours(old.getHours(), old.getMinutes(), 0, 0);
      nextDue = tomorrowBase.getTime();
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void updateTask(task.id, { dueAt: nextDue });
    showUndoToast(`已将「${task.title}」推迟到明天`, () => {
      void updateTask(task.id, { dueAt: prevDue });
    });
  };

  const handleConfirmDelete = (task: TaskRecord) => {
    Alert.alert('删除任务', `确定将「${task.title}」移入回收站吗？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => void deleteTask(task.id),
      },
    ]);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bgPrimary }]} edges={['top']}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.divider }]}>
        <Pressable style={styles.titleTrigger} onPress={() => setPickerOpen(true)}>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]} numberOfLines={1}>
            {title}
          </Text>
          <Ionicons name="chevron-down" size={18} color={colors.textSecondary} />
          <View
            style={[
              styles.wsDot,
              { backgroundColor: wsConnected ? colors.success : colors.textMuted },
            ]}
          />
        </Pressable>

        <View style={styles.headerActions}>
          <Pressable
            style={styles.iconBtn}
            onPress={() => setSearchOpen(true)}
            accessibilityLabel="全局搜索"
          >
            <Ionicons name="search-outline" size={21} color={colors.textPrimary} />
          </Pressable>

          <Pressable
            style={styles.iconBtn}
            onPress={() =>
              updateUiPrefs({ viewMode: uiPrefs.viewMode === 'list' ? 'board' : 'list' })
            }
            accessibilityLabel="切换列表与看板视图"
          >
            <Ionicons
              name={uiPrefs.viewMode === 'list' ? 'grid-outline' : 'list-outline'}
              size={21}
              color={colors.textPrimary}
            />
          </Pressable>

          <Pressable
            style={styles.iconBtn}
            onPress={() => setOptionsOpen(true)}
            accessibilityLabel="排序与分组"
          >
            <Ionicons name="options-outline" size={21} color={colors.textPrimary} />
          </Pressable>

          <Pressable
            style={styles.iconBtn}
            onPress={() => setReminderModalOpen(true)}
            accessibilityLabel="持续提醒中心"
          >
            <Ionicons
              name={activeReminderCount > 0 ? 'notifications' : 'notifications-outline'}
              size={21}
              color={activeReminderCount > 0 ? colors.danger : colors.textPrimary}
            />
            {activeReminderCount > 0 ? (
              <View style={[styles.badge, { backgroundColor: colors.danger }]}>
                <Text style={styles.badgeText}>
                  {activeReminderCount > 99 ? '99+' : activeReminderCount}
                </Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </View>

      {/* Quick view chips bar */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.quickNavScroll}
        contentContainerStyle={styles.quickNavContent}
      >
        {BUILTIN_SELECTIONS.map(item => {
          const active = selection === item.key;
          const count = countForSelection(item.key);
          return (
            <Pressable
              key={item.key}
              style={[
                styles.quickNavChip,
                {
                  backgroundColor: active ? colors.accent : colors.bgCard,
                  borderColor: active ? colors.accent : colors.border,
                },
              ]}
              onPress={() => setSelection(item.key)}
            >
              <Ionicons
                name={item.icon}
                size={14}
                color={active ? colors.onAccent : colors.textSecondary}
              />
              <Text
                style={[
                  styles.quickNavText,
                  { color: active ? colors.onAccent : colors.textPrimary },
                ]}
              >
                {item.label}
              </Text>
              {count > 0 ? (
                <Text
                  style={[
                    styles.quickNavCount,
                    { color: active ? colors.onAccent : colors.textMuted },
                  ]}
                >
                  {count}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Offline / Pending Sync / Sync Issues Banner */}
      {isOffline || pendingSyncCount > 0 || syncIssues.length > 0 ? (
        <Pressable
          style={[
            styles.syncBanner,
            {
              backgroundColor: syncIssues.length > 0 ? colors.dangerSoft : colors.warningSoft,
              borderColor: syncIssues.length > 0 ? colors.danger : colors.warning,
            },
          ]}
          onPress={() => {
            if (syncIssues.length > 0) setSyncIssuesOpen(true);
            else void refreshAll(false);
          }}
        >
          <Ionicons
            name={syncIssues.length > 0 ? 'alert-circle-outline' : isOffline ? 'cloud-offline-outline' : 'cloud-upload-outline'}
            size={15}
            color={syncIssues.length > 0 ? colors.danger : colors.warning}
          />
          <Text
            style={[
              styles.syncBannerText,
              { color: syncIssues.length > 0 ? colors.danger : colors.warning },
            ]}
            numberOfLines={1}
          >
            {syncIssues.length > 0
              ? `有 ${syncIssues.length} 条同步异常，点击查看处理`
              : isOffline
                ? `离线模式${pendingSyncCount > 0 ? ` · ${pendingSyncCount} 条待同步` : ''}（点击重试）`
                : `有 ${pendingSyncCount} 条本地更改等待同步，点击立即同步`}
          </Text>
          <Ionicons
            name="chevron-forward"
            size={14}
            color={syncIssues.length > 0 ? colors.danger : colors.warning}
          />
        </Pressable>
      ) : null}

      {/* Main Content: List or Kanban Board */}
      {uiPrefs.viewMode === 'list' ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refreshAll(false)}
              tintColor={colors.accent}
            />
          }
        >
          <OverdueSeriesBanner
            groups={overdueSeries}
            onCompleteSeries={completeOverdueSeries}
            onDeleteSeries={deleteOverdueSeries}
          />

          {filteredTasks.length === 0 ? (
            todayCelebrated && selection === 'today' ? (
              <View
                style={[
                  styles.celebrateBox,
                  { backgroundColor: colors.bgCard, borderColor: colors.accent },
                ]}
              >
                <View style={[styles.celebrateTag, { backgroundColor: colors.accentSoft }]}>
                  <Text style={[styles.celebrateTagText, { color: colors.accent }]}>今日清零</Text>
                </View>
                <Text style={[styles.celebrateTitle, { color: colors.textPrimary }]}>
                  今天的待办，麻溜清空！
                </Text>
                <Text style={[styles.celebrateSub, { color: colors.textSecondary }]}>
                  一个接一个，今天全部搞定。好好歇会儿，或者顺手记录下一件事。
                </Text>
              </View>
            ) : (
              <View style={styles.emptyBox}>
                <Ionicons name="checkmark-circle-outline" size={44} color={colors.textMuted} />
                <Text style={[styles.emptyTitle, { color: colors.textSecondary }]}>
                  当前视图暂无待办
                </Text>
                <Text style={[styles.emptySub, { color: colors.textMuted }]}>
                  点击右下角 + 快速记录一条新任务
                </Text>
              </View>
            )
          ) : (
            listSections.map(section => (
              <View key={section.key} style={styles.sectionBlock}>
                {section.title ? (
                  <View style={styles.sectionHeader}>
                    <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
                      {section.title}
                    </Text>
                    <Text style={[styles.sectionCount, { color: colors.textMuted }]}>
                      {section.tasks.length}
                    </Text>
                  </View>
                ) : null}
                {section.tasks.map(task => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    project={task.projectId ? projectMap.get(task.projectId) : null}
                    fields={fields}
                    onPress={() => setEditingTask(task)}
                    onToggleComplete={() => handleToggleTask(task)}
                    onPostponeTomorrow={() => handlePostponeTomorrow(task)}
                    onDelete={() => handleConfirmDelete(task)}
                    onToggleChecklistItem={(itemId, done) =>
                      void toggleChecklistItem(task.id, itemId, done)
                    }
                  />
                ))}
              </View>
            ))
          )}

          {selection === 'done' && doneTasks.length < totalDone ? (
            <Pressable
              style={[styles.loadMoreBtn, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
              onPress={() => void loadMoreDone()}
            >
              <Text style={[styles.loadMoreText, { color: colors.accent }]}>
                加载更多已完成（已显示 {doneTasks.length}/{totalDone}）
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>
      ) : (
        <ScrollView
          horizontal
          style={styles.flex}
          contentContainerStyle={styles.boardContent}
          showsHorizontalScrollIndicator={false}
        >
          {boardSections.length === 0 ? (
            <View style={[styles.emptyBox, { width: 320 }]}>
              <Ionicons name="grid-outline" size={40} color={colors.textMuted} />
              <Text style={[styles.emptyTitle, { color: colors.textSecondary }]}>看板暂无任务</Text>
            </View>
          ) : (
            boardSections.map(col => (
              <View
                key={col.key}
                style={[styles.boardColumn, { backgroundColor: colors.bgSecondary, borderColor: colors.border }]}
              >
                <View style={styles.boardColHeader}>
                  <Text style={[styles.boardColTitle, { color: colors.textPrimary }]}>
                    {col.title || '全部'}
                  </Text>
                  <View style={[styles.boardColBadge, { backgroundColor: colors.bgCard }]}>
                    <Text style={[styles.sectionCount, { color: colors.textSecondary }]}>
                      {col.tasks.length}
                    </Text>
                  </View>
                </View>
                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.boardColList}>
                  {col.tasks.map(task => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      project={task.projectId ? projectMap.get(task.projectId) : null}
                      fields={fields}
                      compact
                      onPress={() => setEditingTask(task)}
                      onToggleComplete={() => handleToggleTask(task)}
                      onToggleChecklistItem={(itemId, done) =>
                        void toggleChecklistItem(task.id, itemId, done)
                      }
                    />
                  ))}
                </ScrollView>
              </View>
            ))
          )}
        </ScrollView>
      )}

      {/* Undo Toast Bar */}
      {undoToast ? (
        <View
          style={[
            styles.undoToast,
            { backgroundColor: colors.bgElevated, borderColor: colors.border },
          ]}
        >
          <Ionicons name="checkmark-circle" size={17} color={colors.success} />
          <Text style={[styles.undoToastText, { color: colors.textPrimary }]} numberOfLines={1}>
            {undoToast.text}
          </Text>
          <Pressable
            hitSlop={8}
            onPress={() => {
              const fn = undoToast.onUndo;
              setUndoToast(null);
              fn();
            }}
          >
            <Text style={[styles.undoToastBtn, { color: colors.accent }]}>撤销</Text>
          </Pressable>
          <Pressable hitSlop={8} onPress={() => setUndoToast(null)}>
            <Ionicons name="close" size={16} color={colors.textMuted} />
          </Pressable>
        </View>
      ) : null}

      {/* Floating Quick-Add Button */}
      <Pressable
        style={({ pressed }) => [
          styles.fab,
          { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 },
        ]}
        onPress={() => setQuickAddOpen(true)}
        accessibilityLabel="新建任务"
      >
        <Ionicons name="add" size={28} color={colors.onAccent} />
      </Pressable>

      {/* View / Project Picker Modal */}
      <Modal visible={pickerOpen} transparent animationType="fade" onRequestClose={() => setPickerOpen(false)}>
        <Pressable style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]} onPress={() => setPickerOpen(false)}>
          <Pressable
            style={[styles.modalSheet, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
            onPress={e => e.stopPropagation()}
          >
            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>切换视图</Text>
            <ScrollView style={styles.sheetScroll}>
              {BUILTIN_SELECTIONS.map(item => (
                <Pressable
                  key={item.key}
                  style={[
                    styles.sheetRow,
                    selection === item.key && { backgroundColor: colors.accentSoft },
                  ]}
                  onPress={() => {
                    setSelection(item.key);
                    setPickerOpen(false);
                  }}
                >
                  <Ionicons name={item.icon} size={18} color={selection === item.key ? colors.accent : colors.textSecondary} />
                  <Text style={[styles.sheetRowText, { color: colors.textPrimary }]}>{item.label}</Text>
                  <Text style={[styles.sectionCount, { color: colors.textMuted }]}>{countForSelection(item.key)}</Text>
                </Pressable>
              ))}

              {views.length > 0 ? (
                <>
                  <Text style={[styles.sheetGroupLabel, { color: colors.textMuted }]}>自定义视图</Text>
                  {views.map(v => {
                    const key: TaskSelection = `view:${v.id}`;
                    return (
                      <Pressable
                        key={v.id}
                        style={[styles.sheetRow, selection === key && { backgroundColor: colors.accentSoft }]}
                        onPress={() => {
                          setSelection(key);
                          setPickerOpen(false);
                        }}
                      >
                        <Ionicons name="funnel-outline" size={17} color={selection === key ? colors.accent : colors.textSecondary} />
                        <Text style={[styles.sheetRowText, { color: colors.textPrimary }]}>{v.name}</Text>
                        <Text style={[styles.sectionCount, { color: colors.textMuted }]}>{countForSelection(key)}</Text>
                      </Pressable>
                    );
                  })}
                </>
              ) : null}

              {projects.filter(p => !p.archivedAt).length > 0 ? (
                <>
                  <Text style={[styles.sheetGroupLabel, { color: colors.textMuted }]}>项目</Text>
                  {projects
                    .filter(p => !p.archivedAt)
                    .map(p => {
                      const key: TaskSelection = `project:${p.id}`;
                      return (
                        <Pressable
                          key={p.id}
                          style={[styles.sheetRow, selection === key && { backgroundColor: colors.accentSoft }]}
                          onPress={() => {
                            setSelection(key);
                            setPickerOpen(false);
                          }}
                        >
                          <IconBadge
                            icon={p.icon}
                            color={p.color}
                            fallbackIcon={p.isFavorite ? 'star' : 'folder-outline'}
                            fallbackColor={p.isFavorite ? colors.warning : colors.textSecondary}
                            size={17}
                          />
                          <Text style={[styles.sheetRowText, { color: colors.textPrimary }]}>{p.name}</Text>
                          <Text style={[styles.sectionCount, { color: colors.textMuted }]}>{countForSelection(key)}</Text>
                        </Pressable>
                      );
                    })}
                </>
              ) : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Sort & Group Options Modal */}
      <Modal visible={optionsOpen} transparent animationType="fade" onRequestClose={() => setOptionsOpen(false)}>
        <Pressable style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]} onPress={() => setOptionsOpen(false)}>
          <Pressable
            style={[styles.modalSheet, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
            onPress={e => e.stopPropagation()}
          >
            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>显示与排序</Text>

            <Text style={[styles.sheetGroupLabel, { color: colors.textMuted }]}>排序方式</Text>
            <View style={styles.optionChips}>
              {(
                [
                  { id: 'due', label: '按截止时间' },
                  { id: 'priority', label: '按优先级' },
                  { id: 'created', label: '按创建时间' },
                  { id: 'updated', label: '按更新时间' },
                ] as const
              ).map(opt => {
                const active = uiPrefs.sortMode === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    style={[
                      styles.optionChip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                        borderColor: active ? colors.accent : 'transparent',
                      },
                    ]}
                    onPress={() => updateUiPrefs({ sortMode: opt.id })}
                  >
                    <Text style={{ color: active ? colors.accent : colors.textPrimary, fontSize: 13 }}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.sheetGroupLabel, { color: colors.textMuted }]}>
              {uiPrefs.viewMode === 'list' ? '列表分组' : '看板分列'}
            </Text>
            <View style={styles.optionChips}>
              {(uiPrefs.viewMode === 'list'
                ? ([
                    { id: 'none', label: '不分组' },
                    { id: 'due', label: '按截止时间' },
                    { id: 'priority', label: '按优先级' },
                    { id: 'project', label: '按项目' },
                  ] as const)
                : ([
                    { id: 'priority', label: '按优先级' },
                    { id: 'due', label: '按截止时间' },
                    { id: 'project', label: '按项目' },
                  ] as const)
              ).map(opt => {
                const active =
                  uiPrefs.viewMode === 'list'
                    ? uiPrefs.groupMode === opt.id
                    : uiPrefs.boardGroupMode === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    style={[
                      styles.optionChip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                        borderColor: active ? colors.accent : 'transparent',
                      },
                    ]}
                    onPress={() =>
                      uiPrefs.viewMode === 'list'
                        ? updateUiPrefs({ groupMode: opt.id as typeof uiPrefs.groupMode })
                        : updateUiPrefs({ boardGroupMode: opt.id as typeof uiPrefs.boardGroupMode })
                    }
                  >
                    <Text style={{ color: active ? colors.accent : colors.textPrimary, fontSize: 13 }}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              style={[styles.sheetRow, { marginTop: 12 }]}
              onPress={() => updateUiPrefs({ showDoneInLists: !uiPrefs.showDoneInLists })}
            >
              <Ionicons
                name={uiPrefs.showDoneInLists ? 'checkbox' : 'square-outline'}
                size={20}
                color={uiPrefs.showDoneInLists ? colors.accent : colors.textMuted}
              />
              <Text style={[styles.sheetRowText, { color: colors.textPrimary }]}>
                在待办视图中同时显示已完成任务
              </Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <SearchModal
        visible={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelectSelection={sel => setSelection(sel)}
        onSelectTask={task => setEditingTask(task)}
      />

      <QuickAddModal
        visible={quickAddOpen}
        defaultProjectId={activeProjectId}
        defaultDueToday={selection === 'today'}
        onClose={() => setQuickAddOpen(false)}
        onOpenFullEditor={seed => {
          setCreateSeed(seed);
          setCreateModalOpen(true);
        }}
      />

      <TaskEditorModal
        visible={Boolean(editingTask) || createModalOpen}
        task={editingTask}
        seed={createSeed}
        onClose={() => {
          setEditingTask(null);
          setCreateModalOpen(false);
          setCreateSeed(null);
        }}
      />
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
  titleTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    marginRight: 8,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  wsDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginLeft: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: 2,
    right: 1,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  quickNavScroll: {
    maxHeight: 48,
  },
  quickNavContent: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 8,
  },
  quickNavChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  quickNavText: {
    fontSize: 13,
    fontWeight: '500',
  },
  quickNavCount: {
    fontSize: 12,
    fontWeight: '600',
  },
  syncBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  syncBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  listContent: {
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 96,
  },
  sectionBlock: {
    marginBottom: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingBottom: 6,
    paddingTop: 4,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  sectionCount: {
    fontSize: 12,
    fontWeight: '500',
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  emptySub: {
    fontSize: 13,
  },
  celebrateBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 44,
    paddingHorizontal: 24,
    marginTop: 12,
    borderRadius: 18,
    borderWidth: 1,
    gap: 8,
  },
  celebrateTag: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  celebrateTagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  celebrateTitle: {
    fontSize: 19,
    fontWeight: '700',
    marginTop: 2,
  },
  celebrateSub: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  undoToast: {
    position: 'absolute',
    left: 16,
    right: 88,
    bottom: 24,
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 13,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  undoToastText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
  },
  undoToastBtn: {
    fontSize: 13,
    fontWeight: '700',
    paddingHorizontal: 4,
  },
  loadMoreBtn: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  loadMoreText: {
    fontSize: 13,
    fontWeight: '600',
  },
  boardContent: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 12,
  },
  boardColumn: {
    width: 285,
    borderRadius: 16,
    borderWidth: 1,
    padding: 10,
    maxHeight: '100%',
  },
  boardColHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingBottom: 10,
  },
  boardColTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  boardColBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  boardColList: {
    paddingBottom: 64,
  },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    borderBottomWidth: 0,
    padding: 18,
    paddingBottom: 32,
    maxHeight: '75%',
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 12,
  },
  sheetScroll: {
    maxHeight: 420,
  },
  sheetGroupLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 12,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  sheetRowText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
  },
  optionChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  optionChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
});
