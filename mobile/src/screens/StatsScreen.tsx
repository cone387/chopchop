import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { PRIORITY_LABELS, type DashboardRange, type TaskStatistics } from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import { apiClient } from '../services/api';
import { StatsSkeleton } from '../components/ShimmerSkeleton';

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function formatDateDetail(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return `${parts[1]}月${parts[2]}日 ${WEEKDAY_NAMES[d.getDay()] ?? ''}`;
}

function useAnimatedNumber(target: number, reduceMotion: boolean, duration = 420): number {
  const [display, setDisplay] = useState(target);
  const prevRef = useRef(target);

  useEffect(() => {
    const startVal = prevRef.current;
    prevRef.current = target;
    if (reduceMotion || startVal === target) {
      setDisplay(target);
      return;
    }
    let raf = 0;
    const startAt = Date.now();
    const tick = () => {
      const t = Math.min(1, (Date.now() - startAt) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(startVal + (target - startVal) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, reduceMotion, duration]);

  return display;
}

export default function StatsScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { tasks, projects } = useApp();

  const [range, setRange] = useState<DashboardRange>(7);
  const [stats, setStats] = useState<TaskStatistics | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);

  const barGrowth = useRef(new Animated.Value(0)).current;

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

  const loadStats = useCallback(async (r: DashboardRange) => {
    setLoading(true);
    try {
      const data = await apiClient.statistics(r);
      setStats(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setSelectedDate(null);
    void loadStats(range);
  }, [range, loadStats]);

  useEffect(() => {
    if (!stats) return;
    if (reduceMotion) {
      barGrowth.setValue(1);
      return;
    }
    barGrowth.setValue(0);
    Animated.timing(barGrowth, {
      toValue: 1,
      duration: 480,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [stats, range, reduceMotion, barGrowth]);

  const priorityCounts = useMemo(() => {
    const counts = { high: 0, medium: 0, low: 0 };
    for (const t of tasks) counts[t.priority] += 1;
    return counts;
  }, [tasks]);

  const projectCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of tasks) {
      const key = t.projectId ?? '__inbox__';
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    const projMap = new Map(projects.map(p => [p.id, p.name]));
    return Array.from(map.entries())
      .map(([id, count]) => ({
        id,
        name: id === '__inbox__' ? '收件箱' : projMap.get(id) ?? '其他项目',
        count,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [tasks, projects]);

  const maxDayCount = useMemo(() => {
    if (!stats?.days.length) return 1;
    return Math.max(1, ...stats.days.map(d => d.completed));
  }, [stats]);

  const streakDays = useMemo(() => {
    const days = stats?.days ?? [];
    if (!days.length) return 0;
    let streak = 0;
    const startIdx = days[days.length - 1].completed > 0 ? days.length - 1 : days.length - 2;
    for (let i = startIdx; i >= 0; i -= 1) {
      if (days[i].completed > 0) streak += 1;
      else break;
    }
    return streak;
  }, [stats]);

  const selectedDay = useMemo(
    () => (selectedDate ? stats?.days.find(d => d.date === selectedDate) ?? null : null),
    [selectedDate, stats]
  );

  const animOpen = useAnimatedNumber(stats?.open ?? tasks.length, reduceMotion);
  const animCompleted = useAnimatedNumber(stats?.completed ?? 0, reduceMotion);
  const animDone = useAnimatedNumber(stats?.done ?? 0, reduceMotion);

  const bottomPad = Platform.OS === 'ios' ? insets.bottom + 92 : 40;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bgPrimary }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: colors.divider }]}>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>数据统计</Text>
        <View style={[styles.rangeSwitch, { backgroundColor: colors.bgSecondary }]}>
          {([7, 30] as DashboardRange[]).map(r => {
            const active = range === r;
            return (
              <Pressable
                key={r}
                style={[styles.rangeBtn, active && { backgroundColor: colors.bgCard }]}
                onPress={() => {
                  if (range !== r) {
                    void Haptics.selectionAsync();
                    setRange(r);
                  }
                }}
              >
                <Text style={[styles.rangeText, { color: active ? colors.accent : colors.textSecondary }]}>
                  近 {r} 天
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomPad }]}
        refreshControl={
          <RefreshControl
            refreshing={loading && Boolean(stats)}
            onRefresh={() => void loadStats(range)}
            tintColor={colors.accent}
          />
        }
      >
        {loading && !stats ? (
          <StatsSkeleton />
        ) : (
          <>
            {/* KPI Cards */}
            <View style={styles.kpiRow}>
              <View style={[styles.kpiCard, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
                <Text style={[styles.kpiValue, { color: colors.accent }]}>{animOpen}</Text>
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>进行中</Text>
              </View>
              <View style={[styles.kpiCard, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
                <Text style={[styles.kpiValue, { color: colors.success }]}>{animCompleted}</Text>
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>近 {range} 天完成</Text>
              </View>
              <View style={[styles.kpiCard, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
                <Text style={[styles.kpiValue, { color: colors.textPrimary }]}>{animDone}</Text>
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>累计完成</Text>
              </View>
            </View>

            {/* Daily Completion Chart */}
            <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
              <View style={styles.cardHeaderRow}>
                <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                  近 {range} 天每日完成趋势
                </Text>
                {streakDays > 0 ? (
                  <View style={[styles.streakPill, { backgroundColor: colors.accentSoft }]}>
                    <Text style={[styles.streakText, { color: colors.accent }]}>
                      连续 {streakDays} 天
                    </Text>
                  </View>
                ) : null}
              </View>

              <View style={[styles.inspectStrip, { backgroundColor: colors.bgSecondary }]}>
                <Text style={[styles.inspectText, { color: selectedDay ? colors.textPrimary : colors.textMuted }]}>
                  {selectedDay
                    ? `${formatDateDetail(selectedDay.date)} · 完成 ${selectedDay.completed} 项`
                    : `共完成 ${stats?.completed ?? 0} 项${stats?.abandoned ? ` · 放弃 ${stats.abandoned}` : ''}${stats?.cancelled ? ` · 取消 ${stats.cancelled}` : ''} · 点击柱子查看明细`}
                </Text>
              </View>

              <View style={styles.chartWrap}>
                {(stats?.days ?? []).map((day, idx) => {
                  const pct = (day.completed / maxDayCount) * 100;
                  const targetPct = Math.max(day.completed > 0 ? 10 : 3, pct);
                  const showLabel = range === 7 || idx % 5 === 0 || idx === (stats?.days.length ?? 0) - 1;
                  const isSelected = selectedDate === day.date;
                  const animatedHeight = barGrowth.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['2%', `${targetPct}%`],
                  });

                  return (
                    <Pressable
                      key={day.date}
                      style={[
                        styles.barCol,
                        isSelected && { backgroundColor: colors.accentSoft, borderRadius: 6 },
                      ]}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        setSelectedDate(curr => (curr === day.date ? null : day.date));
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`${formatDateDetail(day.date)}，完成 ${day.completed} 项`}
                    >
                      <View style={styles.barTrack}>
                        {range === 7 && day.completed > 0 ? (
                          <Text
                            style={[
                              styles.barCountNum,
                              { color: isSelected ? colors.accent : colors.textMuted },
                            ]}
                          >
                            {day.completed}
                          </Text>
                        ) : null}
                        <Animated.View
                          style={[
                            styles.barFill,
                            {
                              height: animatedHeight,
                              backgroundColor: isSelected
                                ? colors.accent
                                : day.completed > 0
                                  ? selectedDate
                                    ? colors.accentSoft
                                    : colors.accent
                                  : colors.bgSecondary,
                            },
                          ]}
                        />
                      </View>
                      <Text
                        style={[
                          styles.barLabel,
                          { color: isSelected ? colors.accent : colors.textMuted },
                          isSelected && styles.barLabelActive,
                        ]}
                      >
                        {showLabel ? day.date.slice(5) : ''}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Habit Completion Rate & Daily Grid */}
            {stats?.habits && stats.habits.length > 0 ? (
              <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
                <View style={styles.habitCardHead}>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary, marginBottom: 0 }]}>
                    习惯打卡与达成率
                  </Text>
                  <Text style={[styles.habitCardSub, { color: colors.textMuted }]}>
                    近 {range} 天{stats.missed ? ` · 未完成 ${stats.missed} 次` : ''}
                  </Text>
                </View>
                <View style={styles.habitList}>
                  {stats.habits.map(habit => (
                    <View key={habit.seriesId} style={styles.habitRow}>
                      <View style={styles.habitRowHead}>
                        <Text style={[styles.habitTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                          {habit.title}
                        </Text>
                        <View style={styles.habitMeta}>
                          {habit.streak > 0 ? (
                            <View style={[styles.habitStreakPill, { backgroundColor: colors.successSoft }]}>
                              <Text style={[styles.habitStreakText, { color: colors.success }]}>
                                连续 {habit.streak} 天
                              </Text>
                            </View>
                          ) : null}
                          <Text style={[styles.habitRatio, { color: colors.textSecondary }]}>
                            {habit.completed}/{habit.total} ·{' '}
                            <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>
                              {habit.rate}%
                            </Text>
                          </Text>
                        </View>
                      </View>
                      <View style={styles.habitDots}>
                        {habit.days.map(d => (
                          <View
                            key={d.date}
                            style={[
                              styles.habitDot,
                              {
                                backgroundColor:
                                  d.status === 'done'
                                    ? colors.success
                                    : d.status === 'missed' || d.status === 'abandoned'
                                      ? colors.dangerSoft
                                      : d.status === 'cancelled'
                                        ? colors.bgSecondary
                                        : d.status === 'open'
                                          ? colors.accentSoft
                                          : colors.bgSecondary,
                                borderColor:
                                  d.status === 'missed' || d.status === 'abandoned'
                                    ? colors.danger
                                    : d.status === 'cancelled'
                                      ? colors.textMuted
                                      : d.status === 'open'
                                        ? colors.accent
                                        : 'transparent',
                                borderWidth:
                                  d.status === 'missed' ||
                                  d.status === 'abandoned' ||
                                  d.status === 'cancelled' ||
                                  d.status === 'open'
                                    ? StyleSheet.hairlineWidth
                                    : 0,
                              },
                            ]}
                          />
                        ))}
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Priority Distribution */}
            <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>待办优先级分布</Text>
              {(['high', 'medium', 'low'] as const).map(p => {
                const count = priorityCounts[p];
                const ratio = tasks.length > 0 ? count / tasks.length : 0;
                const pColor =
                  p === 'high' ? colors.priorityHigh : p === 'medium' ? colors.priorityMedium : colors.priorityLow;
                return (
                  <View key={p} style={styles.distRow}>
                    <Text style={[styles.distLabel, { color: colors.textSecondary }]}>
                      {PRIORITY_LABELS[p]}优先级
                    </Text>
                    <View style={[styles.distTrack, { backgroundColor: colors.bgSecondary }]}>
                      <View
                        style={[styles.distFill, { width: `${ratio * 100}%`, backgroundColor: pColor }]}
                      />
                    </View>
                    <Text style={[styles.distCount, { color: colors.textPrimary }]}>{count}</Text>
                  </View>
                );
              })}
            </View>

            {/* Project Distribution */}
            {projectCounts.length > 0 ? (
              <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
                <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>待办项目分布</Text>
                {projectCounts.map(item => {
                  const ratio = tasks.length > 0 ? item.count / tasks.length : 0;
                  return (
                    <View key={item.id} style={styles.distRow}>
                      <Text style={[styles.distLabel, { color: colors.textSecondary }]} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <View style={[styles.distTrack, { backgroundColor: colors.bgSecondary }]}>
                        <View
                          style={[styles.distFill, { width: `${ratio * 100}%`, backgroundColor: colors.brandMint }]}
                        />
                      </View>
                      <Text style={[styles.distCount, { color: colors.textPrimary }]}>{item.count}</Text>
                    </View>
                  );
                })}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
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
  rangeSwitch: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 3,
    gap: 3,
  },
  rangeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 7,
  },
  rangeText: {
    fontSize: 13,
    fontWeight: '600',
  },
  content: {
    padding: 16,
    gap: 14,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 10,
  },
  kpiCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    alignItems: 'center',
    gap: 4,
  },
  kpiValue: {
    fontSize: 26,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  kpiLabel: {
    fontSize: 12,
    fontWeight: '500',
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  habitCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  habitCardSub: {
    fontSize: 12,
  },
  habitList: {
    gap: 14,
  },
  habitRow: {
    gap: 7,
  },
  habitRowHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  habitTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  habitMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  habitStreakPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
  },
  habitStreakText: {
    fontSize: 11,
    fontWeight: '700',
  },
  habitRatio: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  habitDots: {
    flexDirection: 'row',
    gap: 3,
  },
  habitDot: {
    flex: 1,
    height: 10,
    borderRadius: 3,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  streakPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  streakText: {
    fontSize: 11,
    fontWeight: '700',
  },
  inspectStrip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  inspectText: {
    fontSize: 12,
    fontWeight: '500',
  },
  chartWrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 146,
    gap: 4,
    paddingTop: 10,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
    height: '100%',
    justifyContent: 'flex-end',
    gap: 5,
    paddingVertical: 3,
  },
  barTrack: {
    flex: 1,
    width: '100%',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 3,
  },
  barCountNum: {
    fontSize: 10,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  barFill: {
    width: '72%',
    borderRadius: 4,
  },
  barLabel: {
    fontSize: 9,
    height: 12,
  },
  barLabelActive: {
    fontWeight: '700',
  },
  distRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  distLabel: {
    width: 82,
    fontSize: 13,
  },
  distTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  distFill: {
    height: '100%',
    borderRadius: 4,
  },
  distCount: {
    width: 30,
    textAlign: 'right',
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
