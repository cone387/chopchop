import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  AppState,
  BackHandler,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  isOverdue,
  isUnplanned,
  resolveDefaultTaskKind,
  resolveEffectiveGroupId,
  type AuthUser,
  type TaskGroup,
  type TaskProject,
  type TaskRecord,
  type TaskView,
} from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { matchesSelection, type TaskSelection } from '../utils/taskHelpers';
import IconBadge from './IconBadge';

export interface BuiltinSelectionItem {
  key: TaskSelection;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}

export const BUILTIN_SELECTIONS: BuiltinSelectionItem[] = [
  { key: 'today', label: '今日', icon: 'sunny-outline' },
  { key: 'inbox', label: '收件箱', icon: 'file-tray-outline' },
  { key: 'upcoming', label: '即将到来', icon: 'calendar-outline' },
  { key: 'unplanned', label: '未规划', icon: 'albums-outline' },
  { key: 'all', label: '全部任务', icon: 'layers-outline' },
  { key: 'done', label: '已完成', icon: 'checkmark-done-outline' },
];

export interface ProjectBadgeStats {
  open: number;
  overdue: number;
  unplanned: number;
}

export interface TaskViewDrawerHandle {
  updateOpenDrag: (dx: number) => void;
  finishOpenDrag: (dx: number, vx: number) => void;
  cancelOpenDrag: () => void;
  isDraggingOpen: () => boolean;
}

interface TaskViewDrawerProps {
  visible: boolean;
  selection: TaskSelection;
  builtinSelections?: BuiltinSelectionItem[];
  tasks: TaskRecord[];
  totalDone: number;
  views: TaskView[];
  projects: TaskProject[];
  groups: TaskGroup[];
  user: AuthUser | null;
  wsConnected: boolean;
  isOffline: boolean;
  pendingSyncCount: number;
  flattenDefaultGroup?: boolean;
  edgeSwipeEnabled?: boolean;
  onSelect: (sel: TaskSelection) => void;
  onOpen?: () => void;
  onOpenTrash?: () => void;
  onClose: () => void;
}

const TaskViewDrawer = forwardRef<TaskViewDrawerHandle, TaskViewDrawerProps>(function TaskViewDrawer(
  {
    visible,
    selection,
    builtinSelections = BUILTIN_SELECTIONS,
    tasks,
    totalDone,
    views,
    projects,
    groups,
    user,
    wsConnected,
    isOffline,
    pendingSyncCount,
    flattenDefaultGroup = true,
    edgeSwipeEnabled = true,
    onSelect,
    onOpen,
    onOpenTrash,
    onClose,
  },
  ref
) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const drawerWidth = Math.min(312, Math.round(screenWidth * 0.82));

  const [mounted, setMounted] = useState(visible);
  const [reduceMotion, setReduceMotion] = useState(false);

  const translateX = useRef(new Animated.Value(visible ? 0 : -drawerWidth)).current;
  const backdropOpacity = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const closingRef = useRef(false);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const mountedRef = useRef(mounted);
  mountedRef.current = mounted;
  const isOpeningDragRef = useRef(false);
  const openedByDragRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;

  const updateOpenDrag = useCallback(
    (dx: number) => {
      if (visibleRef.current) return;
      if (!isOpeningDragRef.current) {
        isOpeningDragRef.current = true;
        openedByDragRef.current = false;
        closingRef.current = false;
        translateX.stopAnimation();
        backdropOpacity.stopAnimation();
      }
      if (!mountedRef.current) {
        setMounted(true);
      }
      const clamped = Math.max(-drawerWidth, Math.min(0, -drawerWidth + Math.max(0, dx)));
      translateX.setValue(clamped);
      backdropOpacity.setValue(Math.max(0, Math.min(1, 1 + clamped / drawerWidth)));
    },
    [drawerWidth, translateX, backdropOpacity]
  );

  const finishOpenDrag = useCallback(
    (dx: number, vx: number) => {
      if (!isOpeningDragRef.current) return;
      isOpeningDragRef.current = false;
      const clamped = Math.max(-drawerWidth, Math.min(0, -drawerWidth + Math.max(0, dx)));

      // If visible already became true externally mid-drag (e.g., iOS ScrollView bounce or menu button),
      // never animate back off-screen or leave openedByDragRef stale.
      if (visibleRef.current) {
        openedByDragRef.current = false;
        const remaining = Math.abs(clamped);
        const duration = Math.max(85, Math.min(220, Math.round((remaining / drawerWidth) * 220)));
        Animated.parallel([
          Animated.timing(translateX, {
            toValue: 0,
            duration,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(backdropOpacity, {
            toValue: 1,
            duration,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        ]).start();
        return;
      }

      const shouldOpen = dx > drawerWidth * 0.24 || vx > 0.35;
      if (shouldOpen) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        openedByDragRef.current = Boolean(onOpenRef.current);
        const remaining = Math.abs(clamped);
        const duration = Math.max(85, Math.min(220, Math.round((remaining / drawerWidth) * 220)));
        onOpenRef.current?.();
        Animated.parallel([
          Animated.timing(translateX, {
            toValue: 0,
            duration,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(backdropOpacity, {
            toValue: 1,
            duration,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        ]).start();
      } else {
        openedByDragRef.current = false;
        const travelled = drawerWidth + clamped;
        const duration = Math.max(85, Math.min(190, Math.round((travelled / drawerWidth) * 190)));
        Animated.parallel([
          Animated.timing(translateX, {
            toValue: -drawerWidth,
            duration,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(backdropOpacity, {
            toValue: 0,
            duration,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        ]).start(({ finished }) => {
          if (finished && !visibleRef.current && !isOpeningDragRef.current) {
            setMounted(false);
          }
        });
      }
    },
    [drawerWidth, translateX, backdropOpacity]
  );

  const cancelOpenDrag = useCallback(() => {
    if (!isOpeningDragRef.current) return;
    finishOpenDrag(0, 0);
  }, [finishOpenDrag]);

  const isDraggingOpen = useCallback(() => isOpeningDragRef.current, []);

  useImperativeHandle(
    ref,
    () => ({
      updateOpenDrag,
      finishOpenDrag,
      cancelOpenDrag,
      isDraggingOpen,
    }),
    [updateOpenDrag, finishOpenDrag, cancelOpenDrag, isDraggingOpen]
  );

  const edgePanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gesture) =>
          !visibleRef.current && gesture.dx > 5 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.15,
        onMoveShouldSetPanResponderCapture: (_, gesture) =>
          !visibleRef.current && gesture.dx > 5 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.15,
        onPanResponderGrant: (_, gesture) => {
          updateOpenDrag(gesture.dx);
        },
        onPanResponderMove: (_, gesture) => {
          updateOpenDrag(gesture.dx);
        },
        onPanResponderRelease: (_, gesture) => {
          finishOpenDrag(gesture.dx, gesture.vx);
        },
        onPanResponderTerminate: (_, gesture) => {
          finishOpenDrag(gesture.dx, gesture.vx);
        },
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
      }),
    [updateOpenDrag, finishOpenDrag]
  );

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(v => {
        if (active) setReduceMotion(Boolean(v));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Recover cleanly if a system gesture / app switch interrupts an in-progress drag
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active' && isOpeningDragRef.current) {
        cancelOpenDrag();
      }
    });
    return () => sub.remove();
  }, [cancelOpenDrag]);

  // Keep closed resting offset aligned if drawerWidth changes
  useEffect(() => {
    if (!visible && !mounted && !isOpeningDragRef.current) {
      translateX.setValue(-drawerWidth);
      backdropOpacity.setValue(0);
    }
  }, [drawerWidth, visible, mounted, translateX, backdropOpacity]);

  // Mount immediately when visible becomes true
  useEffect(() => {
    if (visible) {
      closingRef.current = false;
      setMounted(true);
    } else {
      openedByDragRef.current = false;
    }
  }, [visible]);

  // Run open/close transition AFTER the overlay is mounted so frame 0 is never skipped
  useEffect(() => {
    if (!mounted) return;
    if (!visible && (isOpeningDragRef.current || openedByDragRef.current)) return;
    let rafId: number | null = null;

    if (visible) {
      isOpeningDragRef.current = false;
      if (openedByDragRef.current) {
        openedByDragRef.current = false;
        return;
      }
      if (reduceMotion) {
        translateX.setValue(0);
        backdropOpacity.setValue(1);
      } else {
        translateX.stopAnimation();
        backdropOpacity.stopAnimation();
        translateX.setValue(-drawerWidth);
        backdropOpacity.setValue(0);
        rafId = requestAnimationFrame(() => {
          Animated.parallel([
            Animated.timing(translateX, {
              toValue: 0,
              duration: 245,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(backdropOpacity, {
              toValue: 1,
              duration: 220,
              easing: Easing.out(Easing.quad),
              useNativeDriver: true,
            }),
          ]).start();
        });
      }
    } else {
      openedByDragRef.current = false;
      if (reduceMotion) {
        translateX.setValue(-drawerWidth);
        backdropOpacity.setValue(0);
        setMounted(false);
      } else {
        translateX.stopAnimation();
        backdropOpacity.stopAnimation();
        Animated.parallel([
          Animated.timing(translateX, {
            toValue: -drawerWidth,
            duration: 195,
            easing: Easing.in(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(backdropOpacity, {
            toValue: 0,
            duration: 185,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          }),
        ]).start(({ finished }) => {
          if (finished && !visibleRef.current && !isOpeningDragRef.current) {
            setMounted(false);
          }
        });
      }
    }

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [visible, mounted, drawerWidth, reduceMotion, translateX, backdropOpacity]);

  // Close drawer on Android hardware back button
  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    onCloseRef.current();
  }, []);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          visibleRef.current &&
          !closingRef.current &&
          gesture.dx < -8 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.25,
        onPanResponderMove: (_, gesture) => {
          const clamped = Math.max(-drawerWidth, Math.min(0, gesture.dx));
          translateX.setValue(clamped);
          backdropOpacity.setValue(Math.max(0, 1 + clamped / drawerWidth));
        },
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dx < -drawerWidth * 0.25 || gesture.vx < -0.45) {
            void Haptics.selectionAsync();
            requestClose();
          } else {
            Animated.parallel([
              Animated.timing(translateX, {
                toValue: 0,
                duration: 180,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: true,
              }),
              Animated.timing(backdropOpacity, {
                toValue: 1,
                duration: 160,
                useNativeDriver: true,
              }),
            ]).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.timing(translateX, {
            toValue: 0,
            duration: 180,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start();
          Animated.timing(backdropOpacity, { toValue: 1, duration: 160, useNativeDriver: true }).start();
        },
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
      }),
    [drawerWidth, translateX, backdropOpacity, requestClose]
  );

  // Precompute all counts in a single pass only while mounted so opening never stalls JS frames
  const { selectionCounts, projectStatsMap } = useMemo(() => {
    const selCounts = new Map<TaskSelection, number>();
    const projStats = new Map<string, ProjectBadgeStats>();
    if (!mounted) {
      return { selectionCounts: selCounts, projectStatsMap: projStats };
    }
    const nowTs = Date.now();
    const defaultProj = projects.find(p => p.isDefault);
    const projectById = new Map(projects.map(p => [p.id, p]));

    for (const item of builtinSelections) {
      if (item.key === 'done') {
        selCounts.set('done', totalDone);
      } else {
        selCounts.set(item.key, 0);
      }
    }
    for (const v of views) {
      selCounts.set(`view:${v.id}`, 0);
    }

    for (const t of tasks) {
      for (const item of builtinSelections) {
        if (item.key === 'done') continue;
        if (matchesSelection(t, item.key, projects, views, nowTs, groups)) {
          selCounts.set(item.key, (selCounts.get(item.key) ?? 0) + 1);
        }
      }
      for (const v of views) {
        const key: TaskSelection = `view:${v.id}`;
        if (matchesSelection(t, key, projects, views, nowTs, groups)) {
          selCounts.set(key, (selCounts.get(key) ?? 0) + 1);
        }
      }
      const targetProjId = t.projectId ?? defaultProj?.id ?? null;
      if (targetProjId) {
        const proj = projectById.get(targetProjId);
        let st = projStats.get(targetProjId);
        if (!st) {
          st = { open: 0, overdue: 0, unplanned: 0 };
          projStats.set(targetProjId, st);
        }
        st.open += 1;
        if (isOverdue(t, nowTs)) st.overdue += 1;
        else if (proj && resolveDefaultTaskKind(proj.id, projects, groups) !== 'idea' && isUnplanned(t)) st.unplanned += 1;
      }
    }

    return { selectionCounts: selCounts, projectStatsMap: projStats };
  }, [mounted, tasks, totalDone, projects, groups, views, builtinSelections]);

  const countForSelection = (sel: TaskSelection) => selectionCounts.get(sel) ?? 0;

  const activeProjects = useMemo(() => projects.filter(p => !p.archivedAt), [projects]);
  const favoriteProjects = useMemo(() => activeProjects.filter(p => p.isFavorite), [activeProjects]);
  const groupedProjects = useMemo(() => {
    const byGroup = new Map<string, TaskProject[]>();
    for (const p of activeProjects) {
      const gid = resolveEffectiveGroupId(p, groups) ?? '__ungrouped__';
      const arr = byGroup.get(gid) ?? [];
      arr.push(p);
      byGroup.set(gid, arr);
    }
    const result: { id: string; name: string; isDefault?: boolean; items: TaskProject[] }[] = [];
    for (const g of groups) {
      const items = byGroup.get(g.id);
      if (items?.length) {
        items.sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
        result.push({ id: g.id, name: g.name, isDefault: g.isDefault, items });
        byGroup.delete(g.id);
      }
    }
    for (const [gid, items] of byGroup.entries()) {
      if (items.length) result.push({ id: gid, name: '其他清单', items });
    }
    return result;
  }, [activeProjects, groups]);

  if (!mounted && !edgeSwipeEnabled) return null;

  const displayName = user?.name || user?.preferredUsername || user?.email || 'ChopChop';
  const syncLabel = isOffline
    ? pendingSyncCount > 0
      ? `离线 · ${pendingSyncCount} 条待同步`
      : '离线模式'
    : wsConnected
      ? '实时同步中'
      : '重连中…';
  const syncColor = isOffline ? colors.warning : wsConnected ? colors.success : colors.textMuted;

  const handlePick = (sel: TaskSelection) => {
    void Haptics.selectionAsync();
    onSelect(sel);
    requestClose();
  };

  const renderProjectBadge = (p: TaskProject, active: boolean) => {
    const stats = projectStatsMap.get(p.id) ?? { open: 0, overdue: 0, unplanned: 0 };
    if (stats.open <= 0) return null;
    if (stats.overdue > 0) {
      return (
        <View style={[styles.statusPill, { backgroundColor: '#e5484d' }]}>
          <Text style={[styles.statusPillNum, { color: '#ffffff' }]}>
            {stats.overdue > 99 ? '99+' : stats.overdue}
          </Text>
          <Text style={[styles.statusPillDen, { color: '#ffffff' }]}>/{stats.open}</Text>
        </View>
      );
    }
    const unplanned = resolveDefaultTaskKind(p.id, projects, groups) === 'idea' ? 0 : stats.unplanned;
    if (unplanned > 0) {
      return (
        <View style={[styles.statusPill, { backgroundColor: '#f59e0b' }]}>
          <Text style={[styles.statusPillNum, { color: '#ffffff' }]}>
            {unplanned > 99 ? '99+' : unplanned}
          </Text>
          <Text style={[styles.statusPillDen, { color: '#ffffff' }]}>/{stats.open}</Text>
        </View>
      );
    }
    return (
      <Text style={[styles.plainCount, { color: active ? colors.accent : colors.textMuted }]}>
        {stats.open}
      </Text>
    );
  };

  return (
    <View style={styles.overlayRoot} pointerEvents="box-none">
      {mounted ? (
        <View style={styles.root} pointerEvents={visible ? 'auto' : 'none'}>
          <Animated.View
            style={[styles.backdrop, { backgroundColor: colors.overlay, opacity: backdropOpacity }]}
          >
            <Pressable style={StyleSheet.absoluteFill} onPress={requestClose} accessibilityLabel="关闭侧边菜单" />
          </Animated.View>

          <Animated.View
            {...panResponder.panHandlers}
            style={[
              styles.drawer,
              {
              width: drawerWidth,
              backgroundColor: colors.bgCard,
              borderRightColor: colors.border,
              paddingTop: Math.max(insets.top + 8, Platform.OS === 'android' ? 36 : 18),
              paddingBottom: Math.max(insets.bottom + 14, 24),
              transform: [{ translateX }],
            },
          ]}
        >
          {/* Drawer Brand Header */}
          <View style={[styles.brandHeader, { borderBottomColor: colors.divider }]}>
            <LinearGradient
              colors={['#EA1C24', '#C20C0C']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.brandMark}
            >
              <View style={styles.slashBar} />
              <View style={styles.slashBar} />
            </LinearGradient>

            <View style={styles.brandCopy}>
              <Text style={[styles.brandName, { color: colors.textPrimary }]} numberOfLines={1}>
                {displayName}
              </Text>
              <View style={styles.syncRow}>
                <View style={[styles.syncDot, { backgroundColor: syncColor }]} />
                <Text style={[styles.syncText, { color: colors.textMuted }]} numberOfLines={1}>
                  {syncLabel}
                </Text>
              </View>
            </View>

            <Pressable
              style={[styles.closeBtn, { backgroundColor: colors.bgSecondary }]}
              onPress={requestClose}
              hitSlop={8}
              accessibilityLabel="收起侧边菜单"
            >
              <Ionicons name="chevron-back" size={18} color={colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
            {/* Smart Views */}
            <Text style={[styles.groupTitle, { color: colors.textMuted }]}>智能视图</Text>
            <View style={styles.sectionList}>
              {builtinSelections.map(item => {
                const active = selection === item.key;
                const count = countForSelection(item.key);
                return (
                  <Pressable
                    key={item.key}
                    style={({ pressed }) => [
                      styles.navRow,
                      active && { backgroundColor: colors.accentSoft },
                      pressed && !active && { backgroundColor: colors.bgSecondary },
                    ]}
                    onPress={() => handlePick(item.key)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Ionicons
                      name={item.icon}
                      size={18}
                      color={active ? colors.accent : colors.textSecondary}
                    />
                    <Text
                      style={[
                        styles.navLabel,
                        { color: active ? colors.accent : colors.textPrimary },
                        active && styles.navLabelActive,
                      ]}
                      numberOfLines={1}
                    >
                      {item.label}
                    </Text>
                    {count > 0 ? (
                      <View
                        style={[
                          styles.countBadge,
                          {
                            backgroundColor:
                              item.key === 'unplanned'
                                ? '#f59e0b'
                                : active
                                ? colors.accent
                                : colors.bgSecondary,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.countText,
                            {
                              color:
                                item.key === 'unplanned' || active
                                  ? '#ffffff'
                                  : colors.textMuted,
                            },
                          ]}
                        >
                          {count}
                        </Text>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>

            {/* Custom Views */}
            {views.length > 0 ? (
              <>
                <Text style={[styles.groupTitle, { color: colors.textMuted }]}>自定义视图</Text>
                <View style={styles.sectionList}>
                  {views.map(v => {
                    const key: TaskSelection = `view:${v.id}`;
                    const active = selection === key;
                    const count = countForSelection(key);
                    return (
                      <Pressable
                        key={v.id}
                        style={({ pressed }) => [
                          styles.navRow,
                          active && { backgroundColor: colors.accentSoft },
                          pressed && !active && { backgroundColor: colors.bgSecondary },
                        ]}
                        onPress={() => handlePick(key)}
                      >
                        <Ionicons
                          name="funnel-outline"
                          size={17}
                          color={active ? colors.accent : colors.textSecondary}
                        />
                        <Text
                          style={[
                            styles.navLabel,
                            { color: active ? colors.accent : colors.textPrimary },
                            active && styles.navLabelActive,
                          ]}
                          numberOfLines={1}
                        >
                          {v.name}
                        </Text>
                        {count > 0 ? (
                          <Text style={[styles.plainCount, { color: active ? colors.accent : colors.textMuted }]}>
                            {count}
                          </Text>
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : null}

            {/* Favorite Projects */}
            {favoriteProjects.length > 0 ? (
              <>
                <Text style={[styles.groupTitle, { color: colors.textMuted }]}>收藏清单</Text>
                <View style={styles.sectionList}>
                  {favoriteProjects.map(p => {
                    const key: TaskSelection = `project:${p.id}`;
                    const active = selection === key;
                    return (
                      <Pressable
                        key={`fav-${p.id}`}
                        style={({ pressed }) => [
                          styles.navRow,
                          active && { backgroundColor: colors.accentSoft },
                          pressed && !active && { backgroundColor: colors.bgSecondary },
                        ]}
                        onPress={() => handlePick(key)}
                      >
                        <IconBadge
                          icon={p.icon}
                          color={p.color}
                          fallbackIcon="star"
                          fallbackColor={colors.warning}
                          size={17}
                        />
                        <Text
                          style={[
                            styles.navLabel,
                            { color: active ? colors.accent : colors.textPrimary },
                            active && styles.navLabelActive,
                          ]}
                          numberOfLines={1}
                        >
                          {p.name}
                        </Text>
                        {renderProjectBadge(p, active)}
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : null}

            {/* Grouped Projects */}
            {groupedProjects.map(group => {
              const hideHeader = flattenDefaultGroup && Boolean(group.isDefault);
              return (
                <React.Fragment key={group.id}>
                  {!hideHeader ? (
                    <Text style={[styles.groupTitle, { color: colors.textMuted }]}>
                      {groupedProjects.length === 1 ? '我的清单' : group.name}
                    </Text>
                  ) : null}
                  <View style={styles.sectionList}>
                    {group.items.map(p => {
                      const key: TaskSelection = `project:${p.id}`;
                      const active = selection === key;
                      return (
                        <Pressable
                          key={p.id}
                          style={({ pressed }) => [
                            styles.navRow,
                            active && { backgroundColor: colors.accentSoft },
                            pressed && !active && { backgroundColor: colors.bgSecondary },
                          ]}
                          onPress={() => handlePick(key)}
                        >
                          <IconBadge
                            icon={p.icon}
                            color={p.color}
                            fallbackIcon={p.isDefault ? 'file-tray-outline' : 'folder-outline'}
                            fallbackColor={active ? colors.accent : colors.textSecondary}
                            size={17}
                          />
                          <Text
                            style={[
                              styles.navLabel,
                              { color: active ? colors.accent : colors.textPrimary },
                              active && styles.navLabelActive,
                            ]}
                            numberOfLines={1}
                          >
                            {p.name}
                          </Text>
                          {renderProjectBadge(p, active)}
                        </Pressable>
                      );
                    })}
                  </View>
                </React.Fragment>
              );
            })}
          </ScrollView>

          <View style={[styles.drawerFoot, { borderTopColor: colors.divider }]}>
            {onOpenTrash ? (
              <Pressable
                style={({ pressed }) => [
                  styles.trashBtn,
                  { backgroundColor: colors.bgSecondary, opacity: pressed ? 0.72 : 1 },
                ]}
                onPress={() => {
                  void Haptics.selectionAsync();
                  requestClose();
                  onOpenTrash();
                }}
                accessibilityRole="button"
                accessibilityLabel="打开回收站"
              >
                <Ionicons name="trash-outline" size={16} color={colors.textSecondary} />
                <Text style={[styles.trashBtnText, { color: colors.textPrimary }]}>回收站</Text>
                <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
              </Pressable>
            ) : null}
            <View style={styles.drawerHintRow}>
              <Ionicons name="swap-horizontal-outline" size={13} color={colors.textMuted} />
              <Text style={[styles.drawerFootText, { color: colors.textMuted }]}>
                主界面左右滑动切换视图，左缘右滑呼出菜单
              </Text>
            </View>
          </View>
          </Animated.View>
        </View>
      ) : null}
      {edgeSwipeEnabled ? (
        <View
          {...edgePanResponder.panHandlers}
          collapsable={false}
          style={[styles.edgeZone, { top: insets.top + 52, bottom: insets.bottom + 72 }]}
          pointerEvents={visible ? 'none' : 'auto'}
        />
      ) : null}
    </View>
  );
});

export default TaskViewDrawer;

const styles = StyleSheet.create({
  overlayRoot: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 100,
    elevation: 24,
  },
  root: {
    flex: 1,
    flexDirection: 'row',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  drawer: {
    height: '100%',
    borderRightWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.24,
    shadowRadius: 18,
    shadowOffset: { width: 4, height: 0 },
    elevation: 16,
  },
  brandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  brandMark: {
    width: 36,
    height: 36,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  slashBar: {
    width: 4,
    height: 17,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
    transform: [{ skewX: '-21deg' }],
  },
  brandCopy: {
    flex: 1,
    gap: 2,
  },
  brandName: {
    fontSize: 16,
    fontWeight: '700',
  },
  syncRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  syncDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  syncText: {
    fontSize: 11,
    fontWeight: '500',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 18,
  },
  groupTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    paddingHorizontal: 10,
    marginTop: 12,
    marginBottom: 6,
  },
  sectionList: {
    gap: 2,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 10,
    paddingHorizontal: 11,
    borderRadius: 11,
  },
  navLabel: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
  },
  navLabelActive: {
    fontWeight: '700',
  },
  countBadge: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  plainCount: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    paddingRight: 2,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'baseline',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  statusPillNum: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  statusPillDen: {
    fontSize: 11,
    fontWeight: '600',
    opacity: 0.82,
    fontVariant: ['tabular-nums'],
  },
  drawerFoot: {
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  trashBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  trashBtnText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  drawerHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 2,
  },
  drawerFootText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 15,
  },
  edgeZone: {
    position: 'absolute',
    left: 0,
    width: 22,
    backgroundColor: 'transparent',
    zIndex: 999,
  },
});
