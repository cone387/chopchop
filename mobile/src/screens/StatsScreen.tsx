import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PRIORITY_LABELS, type DashboardRange, type TaskStatistics } from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import { apiClient } from '../services/api';

export default function StatsScreen() {
  const { colors } = useTheme();
  const { tasks, projects } = useApp();

  const [range, setRange] = useState<DashboardRange>(7);
  const [stats, setStats] = useState<TaskStatistics | null>(null);
  const [loading, setLoading] = useState(true);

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
    void loadStats(range);
  }, [range, loadStats]);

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
                onPress={() => setRange(r)}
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
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => void loadStats(range)}
            tintColor={colors.accent}
          />
        }
      >
        {loading && !stats ? (
          <View style={styles.loader}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : (
          <>
            {/* KPI Cards */}
            <View style={styles.kpiRow}>
              <View style={[styles.kpiCard, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
                <Text style={[styles.kpiValue, { color: colors.accent }]}>{stats?.open ?? tasks.length}</Text>
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>进行中</Text>
              </View>
              <View style={[styles.kpiCard, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
                <Text style={[styles.kpiValue, { color: colors.success }]}>{stats?.completed ?? 0}</Text>
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>近 {range} 天完成</Text>
              </View>
              <View style={[styles.kpiCard, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
                <Text style={[styles.kpiValue, { color: colors.textPrimary }]}>{stats?.done ?? 0}</Text>
                <Text style={[styles.kpiLabel, { color: colors.textMuted }]}>累计完成</Text>
              </View>
            </View>

            {/* Daily Completion Chart */}
            <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                近 {range} 天每日完成趋势
              </Text>
              <View style={styles.chartWrap}>
                {(stats?.days ?? []).map((day, idx) => {
                  const pct = (day.completed / maxDayCount) * 100;
                  const showLabel = range === 7 || idx % 5 === 0 || idx === (stats?.days.length ?? 0) - 1;
                  return (
                    <View key={day.date} style={styles.barCol}>
                      <View style={styles.barTrack}>
                        <View
                          style={[
                            styles.barFill,
                            {
                              height: `${Math.max(day.completed > 0 ? 8 : 2, pct)}%`,
                              backgroundColor: day.completed > 0 ? colors.accent : colors.bgSecondary,
                            },
                          ]}
                        />
                      </View>
                      <Text style={[styles.barLabel, { color: colors.textMuted }]}>
                        {showLabel ? day.date.slice(5) : ''}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>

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
    paddingBottom: 40,
  },
  loader: {
    paddingVertical: 64,
    alignItems: 'center',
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
  cardTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  chartWrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 140,
    gap: 4,
    paddingTop: 12,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
    height: '100%',
    justifyContent: 'flex-end',
    gap: 6,
  },
  barTrack: {
    flex: 1,
    width: '100%',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  barFill: {
    width: '72%',
    borderRadius: 4,
  },
  barLabel: {
    fontSize: 9,
    height: 12,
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
  },
});
