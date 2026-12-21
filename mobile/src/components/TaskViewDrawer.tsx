import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Dimensions,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { AuthUser, TaskGroup, TaskProject, TaskView } from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import type { TaskSelection } from '../utils/taskHelpers';
import IconBadge from './IconBadge';

export interface BuiltinSelectionItem {
  key: TaskSelection;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}

export interface ProjectBadgeStats {
  open: number;
  overdue: number;
  unplanned: number;
}

interface TaskViewDrawerProps {
  visible: boolean;
  selection: TaskSelection;
  builtinSelections: BuiltinSelectionItem[];
  views: TaskView[];
  projects: TaskProject[];
  groups: TaskGroup[];
  user: AuthUser | null;
  wsConnected: boolean;
  isOffline: boolean;
  pendingSyncCount: number;
  countForSelection: (sel: TaskSelection) => number;
  getProjectStats?: (project: TaskProject) => ProjectBadgeStats;
  onSelect: (sel: TaskSelection) => void;
  onClose: () => void;
}

export default function TaskViewDrawer({
  visible,
  selection,
  builtinSelections,
  views,
  projects,
  groups,
  user,
  wsConnected,
  isOffline,
  pendingSyncCount,
  countForSelection,
  getProjectStats,
  onSelect,
  onClose,
}: TaskViewDrawerProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const screenWidth = Dimensions.get('window').width;
  const drawerWidth = Math.min(312, Math.round(screenWidth * 0.82));

  const [mounted, setMounted] = useState(visible);
  const [reduceMotion, setReduceMotion] = useState(false);

  const translateX = useRef(new Animated.Value(-drawerWidth)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);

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

  useEffect(() => {
    if (visible) {
      closingRef.current = false;
      setMounted(true);
      if (reduceMotion) {
        translateX.setValue(0);
        backdropOpacity.setValue(1);
      } else {
        translateX.setValue(-drawerWidth);
        backdropOpacity.setValue(0);
        Animated.parallel([
          Animated.spring(translateX, {
            toValue: 0,
            friction: 9,
            tension: 110,
            useNativeDriver: true,
          }),
          Animated.timing(backdropOpacity, {
            toValue: 1,
            duration: 210,
            useNativeDriver: true,
          }),
        ]).start();
      }
    } else if (mounted) {
      if (reduceMotion) {
        translateX.setValue(-drawerWidth);
        backdropOpacity.setValue(0);
        setMounted(false);
      } else {
        Animated.parallel([
          Animated.timing(translateX, {
            toValue: -drawerWidth,
            duration: 190,
            useNativeDriver: true,
          }),
          Animated.timing(backdropOpacity, {
            toValue: 0,
            duration: 180,
            useNativeDriver: true,
          }),
        ]).start(({ finished }) => {
          if (finished) setMounted(false);
        });
      }
    }
  }, [visible, drawerWidth, reduceMotion]);

  const requestClose = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    onClose();
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          gesture.dx < -10 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.3,
        onPanResponderMove: (_, gesture) => {
          const clamped = Math.max(-drawerWidth, Math.min(0, gesture.dx));
          translateX.setValue(clamped);
          backdropOpacity.setValue(Math.max(0, 1 + clamped / drawerWidth));
        },
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dx < -drawerWidth * 0.28 || gesture.vx < -0.5) {
            void Haptics.selectionAsync();
            requestClose();
          } else {
            Animated.parallel([
              Animated.spring(translateX, {
                toValue: 0,
                friction: 8,
                tension: 120,
                useNativeDriver: true,
              }),
              Animated.timing(backdropOpacity, {
                toValue: 1,
                duration: 150,
                useNativeDriver: true,
              }),
            ]).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateX, { toValue: 0, friction: 8, useNativeDriver: true }).start();
          Animated.timing(backdropOpacity, { toValue: 1, duration: 150, useNativeDriver: true }).start();
        },
      }),
    [drawerWidth, translateX, backdropOpacity]
  );

  const activeProjects = useMemo(() => projects.filter(p => !p.archivedAt), [projects]);
  const favoriteProjects = useMemo(() => activeProjects.filter(p => p.isFavorite), [activeProjects]);
  const groupedProjects = useMemo(() => {
    const defaultGroupId = groups.find(g => g.isDefault)?.id ?? null;
    const byGroup = new Map<string, TaskProject[]>();
    for (const p of activeProjects) {
      const gid = p.groupId ?? defaultGroupId ?? '__ungrouped__';
      const arr = byGroup.get(gid) ?? [];
      arr.push(p);
      byGroup.set(gid, arr);
    }
    const result: { id: string; name: string; items: TaskProject[] }[] = [];
    for (const g of groups) {
      const items = byGroup.get(g.id);
      if (items?.length) {
        result.push({ id: g.id, name: g.name, items });
        byGroup.delete(g.id);
      }
    }
    for (const [gid, items] of byGroup.entries()) {
      if (items.length) result.push({ id: gid, name: '其他清单', items });
    }
    return result;
  }, [activeProjects, groups]);

  if (!mounted) return null;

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

  const renderProjectBadge = (p: TaskProject, active: boolean, fallbackCount: number) => {
    const stats = getProjectStats ? getProjectStats(p) : { open: fallbackCount, overdue: 0, unplanned: 0 };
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
    const unplanned = p.excludeFromUnplanned ? 0 : stats.unplanned;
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
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent onRequestClose={requestClose}>
      <View style={styles.root}>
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
                    const count = countForSelection(key);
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
                        {renderProjectBadge(p, active, count)}
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : null}

            {/* Grouped Projects */}
            {groupedProjects.map(group => (
              <React.Fragment key={group.id}>
                <Text style={[styles.groupTitle, { color: colors.textMuted }]}>
                  {groupedProjects.length === 1 ? '我的清单' : group.name}
                </Text>
                <View style={styles.sectionList}>
                  {group.items.map(p => {
                    const key: TaskSelection = `project:${p.id}`;
                    const active = selection === key;
                    const count = countForSelection(key);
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
                        {renderProjectBadge(p, active, count)}
                      </Pressable>
                    );
                  })}
                </View>
              </React.Fragment>
            ))}
          </ScrollView>

          <View style={[styles.drawerFoot, { borderTopColor: colors.divider }]}>
            <Ionicons name="swap-horizontal-outline" size={14} color={colors.textMuted} />
            <Text style={[styles.drawerFootText, { color: colors.textMuted }]}>
              主界面左右滑动可切换视图，左缘右滑呼出菜单
            </Text>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  drawerFootText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 15,
  },
});
