import React from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/theme';
import type { OverdueSeriesGroup } from '../utils/taskHelpers';

interface OverdueSeriesBannerProps {
  groups: OverdueSeriesGroup[];
  onCompleteSeries: (seriesId: string, ids: string[]) => Promise<void>;
  onDeleteSeries: (seriesId: string, ids: string[]) => Promise<void>;
}

export default function OverdueSeriesBanner({
  groups,
  onCompleteSeries,
  onDeleteSeries,
}: OverdueSeriesBannerProps) {
  const { colors } = useTheme();
  if (groups.length === 0) return null;

  return (
    <View style={styles.wrap}>
      {groups.map(g => {
        const ids = g.tasks.map(t => t.id);
        return (
          <View
            key={g.seriesId}
            style={[styles.card, { backgroundColor: colors.warningSoft, borderColor: colors.warning }]}
          >
            <View style={styles.topRow}>
              <Ionicons name="repeat" size={16} color={colors.warning} />
              <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
                「{g.title}」有 {g.tasks.length} 条逾期重复任务
              </Text>
            </View>
            <View style={styles.btnRow}>
              <Pressable
                style={[styles.btn, { backgroundColor: colors.bgCard }]}
                onPress={() =>
                  Alert.alert('批量完成', `确定将 ${g.tasks.length} 条逾期重复任务全部标记完成吗？`, [
                    { text: '取消', style: 'cancel' },
                    { text: '全部完成', onPress: () => void onCompleteSeries(g.seriesId, ids) },
                  ])
                }
              >
                <Text style={[styles.btnText, { color: colors.success }]}>全部完成</Text>
              </Pressable>
              <Pressable
                style={[styles.btn, { backgroundColor: colors.bgCard }]}
                onPress={() =>
                  Alert.alert('批量删除', `确定删除这 ${g.tasks.length} 条逾期重复任务吗？`, [
                    { text: '取消', style: 'cancel' },
                    {
                      text: '全部删除',
                      style: 'destructive',
                      onPress: () => void onDeleteSeries(g.seriesId, ids),
                    },
                  ])
                }
              >
                <Text style={[styles.btnText, { color: colors.danger }]}>全部删除</Text>
              </Pressable>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
    marginBottom: 10,
  },
  card: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  btn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  btnText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
