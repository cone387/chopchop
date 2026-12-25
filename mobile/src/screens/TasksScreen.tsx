import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Alert,
  Animated,
  Easing,
  LayoutAnimation,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  isTaskActive,
  isTaskClosed,
  PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  type TaskPriority,
  type TaskRecord,
  type TaskStatus,
} from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import TaskRow from '../components/TaskRow';
import QuickAddModal from '../components/QuickAddModal';
import TaskEditorModal, { type TaskEditorSeed } from '../components/TaskEditorModal';
import OverdueDetailsModal from '../components/OverdueDetailsModal';
import SearchModal from '../components/SearchModal';
import IconBadge from '../components/IconBadge';
import TodayCelebrationCard from '../components/TodayCelebrationCard';
import UndoToast, { type UndoToastItem } from '../components/UndoToast';
import { TaskListSkeleton } from '../components/ShimmerSkeleton';
import { BUILTIN_SELECTIONS } from '../components/TaskViewDrawer';
import TaskQuickActionSheet from '../components/TaskQuickActionSheet';
import {
  endOfDay,
  foldOverdueOccurrences,
  groupTasks,
  matchesSelection,
  selectionTitle,
  sortTasks,
  startOfDay,
  type TaskSelection,
} from '../utils/taskHelpers';

export default function TasksScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const iosTabBarOffset = Platform.OS === 'ios' ? insets.bottom + 54 : 0;

  const {
    tasks,
    doneTasks,
    totalDone,
    projects,
    groups,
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
    drawerOpen,
    setDrawerOpen,
    drawerDragRef,
    uiPrefs,
    updateUiPrefs,
    setReminderModalOpen,
    editingTask,
    setEditingTask,
    refreshAll,
    loadMoreDone,
    createTask,
    updateTask,
    completeTask,
    reopenTask,
    setTaskStatus,
    deleteTask,
    toggleChecklistItem,
    completeOverdueSeries,
    deleteOverdueSeries,
  } = useApp();

  const [searchOpen, setSearchOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [detailSeriesId, setDetailSeriesId] = useState<string | null>(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddForceToday, setQuickAddForceToday] = useState(false);
  const [fabMenuOpen, setFabMenuOpen] = useState(false);
  const [createSeed, setCreateSeed] = useState<TaskEditorSeed | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [quickActionTask, setQuickActionTask] = useState<TaskRecord | null>(null);
  const [todayCelebrated, setTodayCelebrated] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [undoToast, setUndoToast] = useState<UndoToastItem | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);

  const pagerRef = useRef<ScrollView>(null);
  const tabScrollRef = useRef<ScrollView>(null);
  const tabLayoutsRef = useRef<Record<string, { x: number; width: number }>>({});
  const lastPagedIdxRef = useRef<number>(-1);
  const overscrollDrawerFiredRef = useRef(false);
  const fabScale = useRef(new Animated.Value(1)).current;
  const fabMenuAnim = useRef(new Animated.Value(0)).current;
  const todayProgressAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(v => {
        if (mounted) setReduceMotion(Boolean(v));
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const showUndoToast = (text: string, onUndo?: () => void) => {
    setUndoToast({ id: Date.now() + Math.random(), text, onUndo, durationMs: 4200 });
  };

  useEffect(() => {
    if (!fabMenuOpen) {
      fabMenuAnim.setValue(0);
      return;
    }
    if (reduceMotion) {
      fabMenuAnim.setValue(1);
      return;
    }
    Animated.spring(fabMenuAnim, {
      toValue: 1,
      friction: 6,
      tension: 150,
      useNativeDriver: true,
    }).start();
  }, [fabMenuOpen, reduceMotion, fabMenuAnim]);

  const projectMap = useMemo(() => new Map(projects.map(p => [p.id, p])), [projects]);

  const activeBuiltinIndex = useMemo(
    () => BUILTIN_SELECTIONS.findIndex(item => item.key === selection),
    [selection]
  );
  const isBuiltinSelection = activeBuiltinIndex >= 0;

  // Build folded data for all 6 built-in swipeable pages (matching desktop ×N folding)
  const builtinPagesData = useMemo(() => {
    const nowTs = Date.now();
    return BUILTIN_SELECTIONS.map(item => {
      const source =
        item.key === 'done'
          ? doneTasks
          : uiPrefs.showDoneInLists
            ? [...tasks, ...doneTasks]
            : tasks;
      const matched = source.filter(t => matchesSelection(t, item.key, projects, views, nowTs, groups));
      const sorted = sortTasks(matched, uiPrefs.sortMode);
      const folded =
        item.key === 'done'
          ? { cards: sorted, counts: new Map<string, number>(), series: new Map<string, TaskRecord[]>() }
          : foldOverdueOccurrences(sorted, tasks, nowTs);
      const sections = groupTasks(folded.cards, uiPrefs.groupMode, projects, fields, uiPrefs.groupFieldId, nowTs);
      return {
        key: item.key,
        filtered: folded.cards,
        sections,
        overdueCounts: folded.counts,
        overdueSeriesMap: folded.series,
      };
    });
  }, [tasks, doneTasks, projects, groups, views, fields, uiPrefs.sortMode, uiPrefs.groupMode, uiPrefs.groupFieldId, uiPrefs.showDoneInLists]);

  const customFolded = useMemo(() => {
    if (isBuiltinSelection) {
      const page = builtinPagesData[activeBuiltinIndex];
      return {
        cards: page?.filtered ?? [],
        counts: page?.overdueCounts ?? new Map<string, number>(),
        series: page?.overdueSeriesMap ?? new Map<string, TaskRecord[]>(),
      };
    }
    const nowTs = Date.now();
    const source = uiPrefs.showDoneInLists ? [...tasks, ...doneTasks] : tasks;
    const matched = source.filter(t => matchesSelection(t, selection, projects, views, nowTs, groups));
    const sorted = sortTasks(matched, uiPrefs.sortMode);
    return foldOverdueOccurrences(sorted, tasks, nowTs);
  }, [
    isBuiltinSelection,
    builtinPagesData,
    activeBuiltinIndex,
    tasks,
    doneTasks,
    selection,
    projects,
    groups,
    views,
    uiPrefs.sortMode,
    uiPrefs.showDoneInLists,
  ]);

  const filteredTasks = customFolded.cards;
  const activeOverdueCounts = customFolded.counts;
  const activeOverdueSeriesMap = customFolded.series;

  const detailMembers = useMemo(
    () => (detailSeriesId ? activeOverdueSeriesMap.get(detailSeriesId) ?? [] : []),
    [detailSeriesId, activeOverdueSeriesMap]
  );

  useEffect(() => {
    if (detailSeriesId && detailMembers.length < 2) {
      setDetailSeriesId(null);
    }
  }, [detailSeriesId, detailMembers.length]);

  const listSections = useMemo(
    () => groupTasks(filteredTasks, uiPrefs.groupMode, projects, fields, uiPrefs.groupFieldId),
    [filteredTasks, uiPrefs.groupMode, projects, fields, uiPrefs.groupFieldId]
  );

  const boardSections = useMemo(
    () => groupTasks(filteredTasks, uiPrefs.boardGroupMode, projects, fields, uiPrefs.groupFieldId),
    [filteredTasks, uiPrefs.boardGroupMode, projects, fields, uiPrefs.groupFieldId]
  );

  const countForSelection = (sel: TaskSelection) => {
    if (sel === 'done') return totalDone;
    return tasks.filter(t => matchesSelection(t, sel, projects, views, Date.now(), groups)).length;
  };

  const title = selectionTitle(selection, projects, views);
  const activeProjectId = selection.startsWith('project:') ? selection.slice('project:'.length) : null;
  const activeProject = activeProjectId ? projectMap.get(activeProjectId) ?? null : null;

  const todayOpenCount = useMemo(
    () => tasks.filter(t => isTaskActive(t) && matchesSelection(t, 'today', projects, views)).length,
    [tasks, projects, views]
  );

  const todayDoneCount = useMemo(() => {
    const now = Date.now();
    const dayStart = startOfDay(now);
    const dayEnd = endOfDay(now);
    return doneTasks.filter(t => t.status === 'done' && t.completedAt != null && t.completedAt >= dayStart && t.completedAt <= dayEnd).length;
  }, [doneTasks]);

  const todayTotalCount = todayOpenCount + todayDoneCount;
  const todayProgressPct =
    todayTotalCount > 0 ? Math.min(100, Math.round((todayDoneCount / todayTotalCount) * 100)) : 0;

  useEffect(() => {
    if (reduceMotion) {
      todayProgressAnim.setValue(todayProgressPct);
      return;
    }
    Animated.timing(todayProgressAnim, {
      toValue: todayProgressPct,
      duration: 360,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [todayProgressPct, reduceMotion, todayProgressAnim]);

  useEffect(() => {
    if (selection !== 'today' || todayOpenCount > 0) {
      setTodayCelebrated(false);
    }
  }, [selection, todayOpenCount]);

  // Keep horizontal pager aligned when selection changes programmatically or on layout/viewMode return
  useEffect(() => {
    if (!isBuiltinSelection || uiPrefs.viewMode !== 'list') {
      lastPagedIdxRef.current = -1;
      return;
    }
    const targetX = activeBuiltinIndex * screenWidth;
    const isInitialMountOrReturn = lastPagedIdxRef.current === -1;
    if (lastPagedIdxRef.current !== activeBuiltinIndex) {
      lastPagedIdxRef.current = activeBuiltinIndex;
      requestAnimationFrame(() => {
        pagerRef.current?.scrollTo({
          x: targetX,
          animated: !isInitialMountOrReturn && !reduceMotion,
        });
      });
    }
    const layout = tabLayoutsRef.current[selection];
    if (layout) {
      tabScrollRef.current?.scrollTo({
        x: Math.max(0, layout.x - (screenWidth - layout.width) / 2),
        animated: !reduceMotion,
      });
    }
  }, [activeBuiltinIndex, isBuiltinSelection, selection, screenWidth, uiPrefs.viewMode, reduceMotion]);

  // Re-align pager silently on orientation/width change
  useEffect(() => {
    if (!isBuiltinSelection || uiPrefs.viewMode !== 'list') return;
    requestAnimationFrame(() => {
      pagerRef.current?.scrollTo({ x: activeBuiltinIndex * screenWidth, animated: false });
    });
  }, [screenWidth]);

  const activeBuiltinIndexRef = useRef(activeBuiltinIndex);
  activeBuiltinIndexRef.current = activeBuiltinIndex;
  const viewModeRef = useRef(uiPrefs.viewMode);
  viewModeRef.current = uiPrefs.viewMode;
  const drawerOpenRef = useRef(drawerOpen);
  drawerOpenRef.current = drawerOpen;

  // Ensure an in-progress open drag cannot leak across view switches or unmount
  useEffect(() => {
    return () => {
      drawerDragRef.current?.cancelOpenDrag();
    };
  }, [selection, uiPrefs.viewMode, drawerDragRef]);

  // On the first built-in tab ("今日"), swiping right from anywhere drags the Side Drawer open 1:1
  const firstPageDrawerResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, gesture) =>
          !drawerOpenRef.current &&
          viewModeRef.current === 'list' &&
          activeBuiltinIndexRef.current === 0 &&
          gesture.dx > 8 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.25,
        onPanResponderGrant: (_, gesture) => {
          drawerDragRef.current?.updateOpenDrag(gesture.dx);
        },
        onPanResponderMove: (_, gesture) => {
          drawerDragRef.current?.updateOpenDrag(gesture.dx);
        },
        onPanResponderRelease: (_, gesture) => {
          drawerDragRef.current?.finishOpenDrag(gesture.dx, gesture.vx);
        },
        onPanResponderTerminate: (_, gesture) => {
          drawerDragRef.current?.finishOpenDrag(gesture.dx, gesture.vx);
        },
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
      }),
    [drawerDragRef]
  );

  // When viewing a custom view or project (outside the 6 built-in tabs), swiping right anywhere drags the Drawer open 1:1
  const customViewSwipeResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, gesture) =>
          !drawerOpenRef.current &&
          gesture.dx > 10 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.35,
        onPanResponderGrant: (_, gesture) => {
          drawerDragRef.current?.updateOpenDrag(gesture.dx);
        },
        onPanResponderMove: (_, gesture) => {
          drawerDragRef.current?.updateOpenDrag(gesture.dx);
        },
        onPanResponderRelease: (_, gesture) => {
          drawerDragRef.current?.finishOpenDrag(gesture.dx, gesture.vx);
        },
        onPanResponderTerminate: (_, gesture) => {
          drawerDragRef.current?.finishOpenDrag(gesture.dx, gesture.vx);
        },
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
      }),
    [drawerDragRef]
  );

  const toggleSectionCollapse = (sectionKey: string) => {
    if (!reduceMotion) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
    void Haptics.selectionAsync();
    setCollapsedSections(prev => ({ ...prev, [sectionKey]: !prev[sectionKey] }));
  };

  const handleToggleTask = (task: TaskRecord) => {
    if (isTaskClosed(task)) {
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

  const handleSetTaskStatus = (task: TaskRecord, nextStatus: TaskStatus) => {
    if (task.status === nextStatus) return;
    const prevStatus = task.status;
    const isAbandonOrCancel = nextStatus === 'abandoned' || nextStatus === 'cancelled';
    if (isAbandonOrCancel && task.recurrence !== 'none' && isTaskActive(task)) {
      const actionLabel = nextStatus === 'abandoned' ? '放弃' : '取消';
      Alert.alert(`${actionLabel}重复任务`, `请选择${actionLabel}「${task.title}」的方式`, [
        { text: '取消操作', style: 'cancel' },
        {
          text: `仅${actionLabel}这一次`,
          onPress: () => {
            void setTaskStatus(task.id, nextStatus, 'single');
            showUndoToast(`已将「${task.title}」标记为${TASK_STATUS_LABELS[nextStatus]}`, () => {
              void setTaskStatus(task.id, prevStatus, 'single');
            });
          },
        },
        {
          text: `${actionLabel}整个系列`,
          style: 'destructive',
          onPress: () => {
            void setTaskStatus(task.id, nextStatus, 'series');
            showUndoToast(`已将「${task.title}」整个系列标记为${TASK_STATUS_LABELS[nextStatus]}`);
          },
        },
      ]);
      return;
    }
    void setTaskStatus(task.id, nextStatus, 'single');
    showUndoToast(`已将「${task.title}」设为${TASK_STATUS_LABELS[nextStatus]}`, () => {
      void setTaskStatus(task.id, prevStatus, 'single');
    });
  };

  const handlePostponeTomorrow = (task: TaskRecord) => {
    const prevDue = task.dueAt;
    const prevReminders = (task.reminders ?? []).map(r => r.at);
    const tomorrowBase = new Date(Date.now() + 86_400_000);
    let nextDue = endOfDay(tomorrowBase.getTime());
    if (prevDue != null) {
      const old = new Date(prevDue);
      tomorrowBase.setHours(old.getHours(), old.getMinutes(), 0, 0);
      nextDue = tomorrowBase.getTime();
    }
    const shiftedReminders = prevDue != null && prevReminders.length
      ? prevReminders.map(at => at + (nextDue - prevDue))
      : undefined;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void updateTask(task.id, {
      dueAt: nextDue,
      ...(shiftedReminders ? { reminderTimes: shiftedReminders } : {}),
    });
    showUndoToast(`已将「${task.title}」推迟到明天`, () => {
      void updateTask(task.id, {
        dueAt: prevDue,
        ...(prevReminders.length ? { reminderTimes: prevReminders } : {}),
        ...(prevDue === null && task.recurrence !== 'none' ? { recurrence: 'none', repeatRule: null } : {}),
      });
    });
  };

  const handleSetPriority = (task: TaskRecord, priority: TaskPriority) => {
    if (task.priority === priority) return;
    const prevPriority = task.priority;
    void updateTask(task.id, { priority });
    showUndoToast(`已设为${PRIORITY_LABELS[priority]}优先级`, () => {
      void updateTask(task.id, { priority: prevPriority });
    });
  };

  const handleDuplicateTask = (task: TaskRecord) => {
    void createTask({
      title: `${task.title}（副本）`,
      note: task.note || undefined,
      priority: task.priority,
      projectId: task.projectId,
      startAt: task.startAt ?? undefined,
      dueAt: task.dueAt,
      recurrence: task.recurrence,
      repeatRule: task.repeatRule ?? undefined,
      checklist: task.checklist?.length
        ? task.checklist.map((item, idx) => ({
            id: `dup_${Date.now()}_${idx}`,
            title: item.title,
            done: false,
          }))
        : undefined,
      customFields: Object.keys(task.customFields ?? {}).length ? { ...task.customFields } : undefined,
    })
      .then(() => {
        showUndoToast(`已复制「${task.title}」`);
      })
      .catch(err => {
        Alert.alert('复制失败', err instanceof Error ? err.message : '请稍后重试');
      });
  };

  const handleConfirmDelete = (task: TaskRecord) => {
    if (task.recurrence !== 'none' && isTaskActive(task)) {
      Alert.alert('删除重复任务', `请选择删除「${task.title}」的方式`, [
        { text: '取消', style: 'cancel' },
        {
          text: '仅删除这一次',
          onPress: () => void deleteTask(task.id, 'single'),
        },
        {
          text: '删除整个系列',
          style: 'destructive',
          onPress: () => void deleteTask(task.id, 'series'),
        },
      ]);
      return;
    }
    Alert.alert('删除任务', `确定将「${task.title}」移入回收站吗？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => void deleteTask(task.id),
      },
    ]);
  };

  const renderTodayProgressStrip = () => {
    if (!uiPrefs.showTodayProgress || todayTotalCount <= 0) return null;
    return (
      <View
        style={[
          styles.todayProgressCard,
          {
            backgroundColor: colors.bgCard,
            borderColor: todayProgressPct === 100 ? colors.success : colors.border,
          },
        ]}
      >
        <View style={styles.todayProgressHead}>
          <Text style={[styles.todayProgressLabel, { color: colors.textSecondary }]}>今日进度</Text>
          <Text
            style={[
              styles.todayProgressCount,
              { color: todayProgressPct === 100 ? colors.success : colors.textPrimary },
            ]}
          >
            {todayDoneCount} / {todayTotalCount} · {todayProgressPct}%
          </Text>
        </View>
        <View style={[styles.todayProgressTrack, { backgroundColor: colors.bgSecondary }]}>
          <Animated.View
            style={[
              styles.todayProgressFillWrap,
              {
                width: todayProgressAnim.interpolate({
                  inputRange: [0, 100],
                  outputRange: ['0%', '100%'],
                }),
              },
            ]}
          >
            <LinearGradient
              colors={
                todayProgressPct === 100
                  ? [colors.success, colors.brandMint]
                  : [colors.accent, colors.brandCoral]
              }
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        </View>
      </View>
    );
  };

  const renderTaskListPage = (
    pageKey: TaskSelection,
    pageFiltered: TaskRecord[],
    pageSections: ReturnType<typeof groupTasks>,
    pageOverdueCounts: Map<string, number>
  ) => (
    <ScrollView
      style={styles.flex}
      nestedScrollEnabled
      contentContainerStyle={[styles.listContent, { paddingBottom: 96 + iosTabBarOffset }]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void refreshAll(false)}
          tintColor={colors.accent}
        />
      }
    >
      {pageKey === 'today' ? renderTodayProgressStrip() : null}

      {refreshing && pageFiltered.length === 0 ? (
        <TaskListSkeleton count={4} />
      ) : pageFiltered.length === 0 ? (
        todayCelebrated && pageKey === 'today' ? (
          <TodayCelebrationCard
            onCreateTask={() => {
              setQuickAddForceToday(false);
              setQuickAddOpen(true);
            }}
            onViewUpcoming={() => setSelection('upcoming')}
          />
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
        pageSections.map(section => {
          const sectionStateKey = `${pageKey}:${section.key}`;
          const isCollapsed = Boolean(section.title && collapsedSections[sectionStateKey]);
          return (
            <View key={section.key} style={styles.sectionBlock}>
              {section.title ? (
                <Pressable
                  style={styles.sectionHeader}
                  onPress={() => toggleSectionCollapse(sectionStateKey)}
                  accessibilityRole="button"
                  accessibilityLabel={`${isCollapsed ? '展开' : '折叠'}分组 ${section.title}`}
                >
                  <View style={styles.sectionTitleRow}>
                    <Ionicons
                      name={isCollapsed ? 'chevron-forward' : 'chevron-down'}
                      size={14}
                      color={colors.textMuted}
                    />
                    <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
                      {section.title}
                    </Text>
                  </View>
                  <Text style={[styles.sectionCount, { color: colors.textMuted }]}>
                    {section.tasks.length}
                  </Text>
                </Pressable>
              ) : null}
              {!isCollapsed
                ? section.tasks.map(task => {
                    const overdueCount = pageOverdueCounts.get(task.id);
                    return (
                      <TaskRow
                        key={task.id}
                        task={task}
                        project={task.projectId ? projectMap.get(task.projectId) : null}
                        fields={fields}
                        overdueCount={overdueCount}
                        onPressOverdueCount={
                          overdueCount && task.recurrenceSeriesId
                            ? () => setDetailSeriesId(task.recurrenceSeriesId!)
                            : undefined
                        }
                        onPress={() => setEditingTask(task)}
                        onLongPress={() => setQuickActionTask(task)}
                        onToggleComplete={() => handleToggleTask(task)}
                        onToggleChecklistItem={(itemId, done) =>
                          void toggleChecklistItem(task.id, itemId, done)
                        }
                      />
                    );
                  })
                : null}
            </View>
          );
        })
      )}

      {pageKey === 'done' && doneTasks.length < totalDone ? (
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
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bgPrimary }]} edges={['top']}>
      {/* Header with Side Drawer Trigger */}
      <View style={[styles.header, { borderBottomColor: colors.divider }]}>
        <View style={styles.headerLeft}>
          <Pressable
            style={({ pressed }) => [
              styles.menuBtn,
              pressed && { backgroundColor: colors.bgSecondary },
            ]}
            onPress={() => {
              void Haptics.selectionAsync();
              setDrawerOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="打开视图侧边菜单"
          >
            <Ionicons name="menu-outline" size={24} color={colors.textPrimary} />
          </Pressable>

          <Pressable
            style={styles.titleTrigger}
            onPress={() => {
              void Haptics.selectionAsync();
              setDrawerOpen(true);
            }}
          >
            <Text style={[styles.headerTitle, { color: colors.textPrimary }]} numberOfLines={1}>
              {title}
            </Text>
            <View
              style={[
                styles.wsDot,
                { backgroundColor: wsConnected ? colors.success : colors.textMuted },
              ]}
            />
          </Pressable>
        </View>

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
            onPress={() => {
              void Haptics.selectionAsync();
              updateUiPrefs({ viewMode: uiPrefs.viewMode === 'list' ? 'board' : 'list' });
            }}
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

      {/* Top View Strip: scrollable built-in tabs OR active project/custom-view breadcrumb */}
      {isBuiltinSelection ? (
        <View style={[styles.quickNavBar, { borderBottomColor: colors.divider }]}>
          <ScrollView
            ref={tabScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            bounces
            decelerationRate="fast"
            style={styles.quickNavScroll}
            contentContainerStyle={styles.quickNavContent}
          >
            {BUILTIN_SELECTIONS.map((item, idx) => {
              const active = selection === item.key;
              const count = countForSelection(item.key);
              return (
                <Pressable
                  key={item.key}
                  onLayout={e => {
                    const { x, width } = e.nativeEvent.layout;
                    tabLayoutsRef.current[item.key] = { x, width };
                  }}
                  style={[
                    styles.quickNavChip,
                    {
                      backgroundColor: active ? colors.accent : colors.bgCard,
                      borderColor: active ? colors.accent : colors.border,
                    },
                  ]}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setSelection(item.key);
                    if (uiPrefs.viewMode === 'list') {
                      lastPagedIdxRef.current = idx;
                      pagerRef.current?.scrollTo({
                        x: idx * screenWidth,
                        animated: !reduceMotion,
                      });
                    }
                  }}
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
        </View>
      ) : (
        <View style={[styles.scopeBar, { borderBottomColor: colors.divider }]}>
          <Pressable
            style={[styles.scopeChip, { backgroundColor: colors.accentSoft }]}
            onPress={() => {
              void Haptics.selectionAsync();
              setDrawerOpen(true);
            }}
          >
            {activeProject ? (
              <IconBadge
                icon={activeProject.icon}
                color={activeProject.color}
                fallbackIcon="folder-outline"
                fallbackColor={colors.accent}
                size={14}
              />
            ) : (
              <Ionicons name="funnel-outline" size={14} color={colors.accent} />
            )}
            <Text style={[styles.scopeChipText, { color: colors.accent }]} numberOfLines={1}>
              {title} · {filteredTasks.length} 项
            </Text>
          </Pressable>
          <Pressable
            style={[styles.scopeBackBtn, { backgroundColor: colors.bgSecondary }]}
            onPress={() => {
              void Haptics.selectionAsync();
              setSelection('today');
            }}
          >
            <Ionicons name="sunny-outline" size={13} color={colors.textSecondary} />
            <Text style={[styles.scopeBackText, { color: colors.textSecondary }]}>回今日</Text>
          </Pressable>
        </View>
      )}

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
            name={
              syncIssues.length > 0
                ? 'alert-circle-outline'
                : isOffline
                  ? 'cloud-offline-outline'
                  : 'cloud-upload-outline'
            }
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

      {/* Main Content: Swipeable View Pager (List), Custom View List, or Kanban Board */}
      <View {...firstPageDrawerResponder.panHandlers} style={styles.contentStage}>
        {uiPrefs.viewMode === 'list' ? (
          isBuiltinSelection ? (
            <ScrollView
              ref={pagerRef}
              horizontal
              pagingEnabled
              directionalLockEnabled
              nestedScrollEnabled
              decelerationRate="fast"
              bounces={Platform.OS === 'ios'}
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={16}
              onScrollBeginDrag={() => {
                overscrollDrawerFiredRef.current = false;
              }}
              onScroll={e => {
                if (
                  Platform.OS === 'ios' &&
                  activeBuiltinIndex === 0 &&
                  !drawerOpenRef.current &&
                  !drawerDragRef.current?.isDraggingOpen()
                ) {
                  const x = e.nativeEvent.contentOffset.x;
                  if (x < -44 && !overscrollDrawerFiredRef.current) {
                    overscrollDrawerFiredRef.current = true;
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setDrawerOpen(true);
                  }
                }
              }}
              onScrollEndDrag={e => {
                const vx = e.nativeEvent.velocity?.x ?? 0;
                if (Math.abs(vx) < 0.05) {
                  const offsetX = e.nativeEvent.contentOffset.x;
                  const idx = Math.max(
                    0,
                    Math.min(BUILTIN_SELECTIONS.length - 1, Math.round(offsetX / Math.max(1, screenWidth)))
                  );
                  const nextSel = BUILTIN_SELECTIONS[idx].key;
                  if (nextSel !== selection) {
                    lastPagedIdxRef.current = idx;
                    void Haptics.selectionAsync();
                    setSelection(nextSel);
                  }
                }
              }}
              onMomentumScrollEnd={e => {
                const offsetX = e.nativeEvent.contentOffset.x;
                const idx = Math.max(
                  0,
                  Math.min(BUILTIN_SELECTIONS.length - 1, Math.round(offsetX / Math.max(1, screenWidth)))
                );
                const nextSel = BUILTIN_SELECTIONS[idx].key;
                if (nextSel !== selection) {
                  lastPagedIdxRef.current = idx;
                  void Haptics.selectionAsync();
                  setSelection(nextSel);
                }
              }}
              style={styles.flex}
            >
              {builtinPagesData.map((page, idx) => (
                <View key={page.key} style={{ width: screenWidth, flex: 1 }}>
                  {Math.abs(idx - activeBuiltinIndex) <= 1 ? (
                    renderTaskListPage(page.key, page.filtered, page.sections, page.overdueCounts)
                  ) : (
                    <View style={styles.flex} />
                  )}
                </View>
              ))}
            </ScrollView>
          ) : (
            <View {...customViewSwipeResponder.panHandlers} style={styles.flex}>
              {renderTaskListPage(selection, filteredTasks, listSections, activeOverdueCounts)}
            </View>
          )
        ) : (
          <ScrollView
            horizontal
            style={styles.flex}
            contentContainerStyle={[styles.boardContent, { paddingBottom: 8 + iosTabBarOffset }]}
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
                    {col.tasks.map(task => {
                      const overdueCount = activeOverdueCounts.get(task.id);
                      return (
                        <TaskRow
                          key={task.id}
                          task={task}
                          project={task.projectId ? projectMap.get(task.projectId) : null}
                          fields={fields}
                          compact
                          overdueCount={overdueCount}
                          onPressOverdueCount={
                            overdueCount && task.recurrenceSeriesId
                              ? () => setDetailSeriesId(task.recurrenceSeriesId!)
                              : undefined
                          }
                          onPress={() => setEditingTask(task)}
                          onLongPress={() => setQuickActionTask(task)}
                          onToggleComplete={() => handleToggleTask(task)}
                          onToggleChecklistItem={(itemId, done) =>
                            void toggleChecklistItem(task.id, itemId, done)
                          }
                        />
                      );
                    })}
                  </ScrollView>
                </View>
              ))
            )}
          </ScrollView>
        )}
      </View>

      {/* Undo Toast Bar */}
      <UndoToast
        toast={undoToast}
        bottomOffset={24 + iosTabBarOffset}
        onDismiss={() => setUndoToast(null)}
      />

      {/* FAB Long-Press Quick Action Backdrop & Menu */}
      {fabMenuOpen ? (
        <Pressable
          style={[styles.fabBackdrop, { backgroundColor: colors.overlay }]}
          onPress={() => setFabMenuOpen(false)}
        >
          <Animated.View
            style={[
              styles.fabMenuWrap,
              {
                bottom: 86 + iosTabBarOffset,
                opacity: fabMenuAnim,
                transform: [
                  {
                    translateY: fabMenuAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [14, 0],
                    }),
                  },
                  {
                    scale: fabMenuAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.92, 1],
                    }),
                  },
                ],
              },
            ]}
          >
            <Pressable
              style={[styles.fabMenuItem, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
              onPress={() => {
                void Haptics.selectionAsync();
                setFabMenuOpen(false);
                setQuickAddForceToday(true);
                setQuickAddOpen(true);
              }}
            >
              <Ionicons name="sunny-outline" size={17} color={colors.accent} />
              <Text style={[styles.fabMenuItemText, { color: colors.textPrimary }]}>记一条今日待办</Text>
            </Pressable>
            <Pressable
              style={[styles.fabMenuItem, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
              onPress={() => {
                void Haptics.selectionAsync();
                setFabMenuOpen(false);
                setCreateSeed({ projectId: activeProjectId, dueAt: selection === 'today' ? endOfDay(Date.now()) : null });
                setCreateModalOpen(true);
              }}
            >
              <Ionicons name="create-outline" size={17} color={colors.accent} />
              <Text style={[styles.fabMenuItemText, { color: colors.textPrimary }]}>完整新建表单</Text>
            </Pressable>
            <Pressable
              style={[styles.fabMenuItem, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
              onPress={() => {
                void Haptics.selectionAsync();
                setFabMenuOpen(false);
                setSearchOpen(true);
              }}
            >
              <Ionicons name="search-outline" size={17} color={colors.accent} />
              <Text style={[styles.fabMenuItemText, { color: colors.textPrimary }]}>全局搜索任务</Text>
            </Pressable>
          </Animated.View>
        </Pressable>
      ) : null}

      {/* Floating Quick-Add Button */}
      <Animated.View
        style={[
          styles.fabWrap,
          { bottom: 20 + iosTabBarOffset, transform: [{ scale: fabScale }] },
        ]}
      >
        <Pressable
          style={styles.fabTouch}
          onPressIn={() => {
            if (!reduceMotion) {
              Animated.spring(fabScale, { toValue: 0.9, friction: 6, tension: 240, useNativeDriver: true }).start();
            }
          }}
          onPressOut={() => {
            if (!reduceMotion) {
              Animated.spring(fabScale, { toValue: 1, friction: 4, tension: 200, useNativeDriver: true }).start();
            }
          }}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            if (fabMenuOpen) {
              setFabMenuOpen(false);
              return;
            }
            setQuickAddForceToday(false);
            setQuickAddOpen(true);
          }}
          onLongPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            setFabMenuOpen(v => !v);
          }}
          delayLongPress={280}
          accessibilityLabel="新建任务，长按展开快捷菜单"
        >
          <View style={[styles.fab, { backgroundColor: colors.accent }]}>
            <LinearGradient
              colors={['rgba(255,255,255,0.22)', 'rgba(0,0,0,0.08)']}
              start={{ x: 0.15, y: 0 }}
              end={{ x: 0.85, y: 1 }}
              style={styles.fabSheen}
            >
              <Ionicons name={fabMenuOpen ? 'close' : 'add'} size={28} color={colors.onAccent} />
            </LinearGradient>
          </View>
        </Pressable>
      </Animated.View>

      {/* Recurring Overdue Details Modal (triggered by ×N badge) */}
      <OverdueDetailsModal
        visible={Boolean(detailSeriesId && detailMembers.length >= 2)}
        seriesId={detailSeriesId}
        members={detailMembers}
        onClose={() => setDetailSeriesId(null)}
        onEdit={t => setEditingTask(t)}
        onComplete={t => handleToggleTask(t)}
        onDelete={t => void deleteTask(t.id, 'single')}
        onCompleteAll={completeOverdueSeries}
        onDeleteAll={deleteOverdueSeries}
      />

      {/* Task Long-Press Quick Action Sheet */}
      <TaskQuickActionSheet
        task={quickActionTask}
        onClose={() => setQuickActionTask(null)}
        onToggleComplete={handleToggleTask}
        onSetStatus={handleSetTaskStatus}
        onPostponeTomorrow={handlePostponeTomorrow}
        onSetPriority={handleSetPriority}
        onDuplicate={handleDuplicateTask}
        onEdit={t => setEditingTask(t)}
        onDelete={handleConfirmDelete}
      />

      {/* Sort & Group Options Modal */}
      <Modal visible={optionsOpen} transparent animationType="fade" onRequestClose={() => setOptionsOpen(false)}>
        <Pressable style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]} onPress={() => setOptionsOpen(false)}>
          <Pressable
            style={[
              styles.modalSheet,
              {
                backgroundColor: colors.bgCard,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom + 18, 28),
              },
            ]}
            onPress={e => e.stopPropagation()}
          >
            <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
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
                    onPress={() => {
                      void Haptics.selectionAsync();
                      updateUiPrefs({ sortMode: opt.id });
                    }}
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
                    onPress={() => {
                      void Haptics.selectionAsync();
                      if (uiPrefs.viewMode === 'list') {
                        updateUiPrefs({ groupMode: opt.id as typeof uiPrefs.groupMode, groupFieldId: null });
                      } else {
                        updateUiPrefs({ boardGroupMode: opt.id as typeof uiPrefs.boardGroupMode, groupFieldId: null });
                      }
                    }}
                  >
                    <Text style={{ color: active ? colors.accent : colors.textPrimary, fontSize: 13 }}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
              {fields.map(f => {
                const active =
                  (uiPrefs.viewMode === 'list' ? uiPrefs.groupMode === 'field' : uiPrefs.boardGroupMode === 'field') &&
                  uiPrefs.groupFieldId === f.id;
                return (
                  <Pressable
                    key={`field:${f.id}`}
                    style={[
                      styles.optionChip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                        borderColor: active ? colors.accent : 'transparent',
                      },
                    ]}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      if (uiPrefs.viewMode === 'list') {
                        updateUiPrefs({ groupMode: 'field', groupFieldId: f.id });
                      } else {
                        updateUiPrefs({ boardGroupMode: 'field', groupFieldId: f.id });
                      }
                    }}
                  >
                    <Text style={{ color: active ? colors.accent : colors.textPrimary, fontSize: 13 }}>
                      字段：{f.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              style={[styles.sheetRow, { marginTop: 12 }]}
              onPress={() => {
                void Haptics.selectionAsync();
                updateUiPrefs({ showDoneInLists: !uiPrefs.showDoneInLists });
              }}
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

            <Pressable
              style={[styles.sheetRow, { marginTop: 6 }]}
              onPress={() => {
                void Haptics.selectionAsync();
                updateUiPrefs({ showTodayProgress: !uiPrefs.showTodayProgress });
              }}
            >
              <Ionicons
                name={uiPrefs.showTodayProgress ? 'checkbox' : 'square-outline'}
                size={20}
                color={uiPrefs.showTodayProgress ? colors.accent : colors.textMuted}
              />
              <Text style={[styles.sheetRowText, { color: colors.textPrimary }]}>
                在今日视图显示完成进度条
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
        defaultDueToday={quickAddForceToday || selection === 'today'}
        onClose={() => {
          setQuickAddOpen(false);
          setQuickAddForceToday(false);
        }}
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
  contentStage: {
    flex: 1,
    position: 'relative',
  },
  leftEdgeZone: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 14,
    zIndex: 5,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
    marginRight: 8,
  },
  menuBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  wsDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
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
  quickNavBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  quickNavScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  quickNavContent: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 8,
    alignItems: 'center',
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
  scopeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  scopeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    flexShrink: 1,
  },
  scopeChipText: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  scopeBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  scopeBackText: {
    fontSize: 12,
    fontWeight: '600',
  },
  syncBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    marginTop: 6,
    marginBottom: 4,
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
  },
  todayProgressCard: {
    marginBottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    gap: 6,
  },
  todayProgressHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  todayProgressLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  todayProgressCount: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  todayProgressTrack: {
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  todayProgressFillWrap: {
    height: '100%',
    borderRadius: 999,
    overflow: 'hidden',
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
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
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
  fabBackdrop: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 8,
  },
  fabMenuWrap: {
    position: 'absolute',
    right: 20,
    alignItems: 'flex-end',
    gap: 8,
  },
  fabMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 13,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  fabMenuItemText: {
    fontSize: 14,
    fontWeight: '600',
  },
  fabWrap: {
    position: 'absolute',
    right: 20,
    zIndex: 10,
  },
  fabTouch: {
    borderRadius: 28,
  },
  fab: {
    width: 56,
    height: 56,
    borderRadius: 28,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.24,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  fabSheen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 18,
    paddingTop: 10,
    maxHeight: '75%',
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 12,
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
