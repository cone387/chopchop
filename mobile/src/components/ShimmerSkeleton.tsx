import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View, type DimensionValue } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../theme/theme';

interface ShimmerBoxProps {
  width?: DimensionValue;
  height: number;
  borderRadius?: number;
}

export function ShimmerBox({ width = '100%', height, borderRadius = 8 }: ShimmerBoxProps) {
  const { colors, isDark } = useTheme();
  const [reduceMotion, setReduceMotion] = useState(false);
  const shimmer = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let mounted = true;
    let loop: Animated.CompositeAnimation | null = null;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(v => {
        if (!mounted) return;
        const reduced = Boolean(v);
        setReduceMotion(reduced);
        if (reduced) return;
        loop = Animated.loop(
          Animated.timing(shimmer, {
            toValue: 1,
            duration: 1250,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          })
        );
        loop.start();
      })
      .catch(() => {});
    return () => {
      mounted = false;
      loop?.stop();
    };
  }, [shimmer]);

  const translateX = shimmer.interpolate({
    inputRange: [0, 1],
    outputRange: [-180, 260],
  });

  const highlightColor = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.62)';

  return (
    <View
      style={[
        styles.box,
        {
          width,
          height,
          borderRadius,
          backgroundColor: colors.bgSecondary,
        },
      ]}
    >
      {!reduceMotion ? (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFillObject, { transform: [{ translateX }] }]}
        >
          <LinearGradient
            colors={['transparent', highlightColor, 'transparent']}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={styles.sheen}
          />
        </Animated.View>
      ) : null}
    </View>
  );
}

export function StatsSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={styles.wrap}>
      <View style={styles.kpiRow}>
        {[0, 1, 2].map(i => (
          <View key={i} style={[styles.kpiCard, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
            <ShimmerBox width={46} height={28} borderRadius={8} />
            <ShimmerBox width={58} height={12} borderRadius={5} />
          </View>
        ))}
      </View>

      <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
        <ShimmerBox width={150} height={16} borderRadius={6} />
        <View style={styles.chartBars}>
          {[42, 74, 58, 92, 66, 48, 84].map((h, i) => (
            <View key={i} style={styles.barWrap}>
              <ShimmerBox width="72%" height={h} borderRadius={5} />
              <ShimmerBox width={22} height={9} borderRadius={4} />
            </View>
          ))}
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
        <ShimmerBox width={120} height={16} borderRadius={6} />
        {[0, 1, 2].map(i => (
          <View key={i} style={styles.distRow}>
            <ShimmerBox width={68} height={13} borderRadius={5} />
            <View style={styles.flex}>
              <ShimmerBox width="100%" height={8} borderRadius={4} />
            </View>
            <ShimmerBox width={24} height={13} borderRadius={5} />
          </View>
        ))}
      </View>
    </View>
  );
}

export function TaskListSkeleton({ count = 4 }: { count?: number }) {
  const { colors } = useTheme();
  return (
    <View style={styles.taskWrap}>
      {Array.from({ length: count }).map((_, idx) => (
        <View
          key={idx}
          style={[styles.taskCard, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
        >
          <ShimmerBox width={22} height={22} borderRadius={11} />
          <View style={styles.taskBody}>
            <ShimmerBox width={idx % 2 === 0 ? '78%' : '62%'} height={16} borderRadius={6} />
            <View style={styles.pillRow}>
              <ShimmerBox width={64} height={18} borderRadius={6} />
              <ShimmerBox width={52} height={18} borderRadius={6} />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    overflow: 'hidden',
  },
  sheen: {
    width: 180,
    height: '100%',
  },
  wrap: {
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
    gap: 8,
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  chartBars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 120,
    gap: 8,
  },
  barWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  distRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  flex: {
    flex: 1,
  },
  taskWrap: {
    gap: 8,
    paddingTop: 4,
  },
  taskCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  taskBody: {
    flex: 1,
    gap: 8,
  },
  pillRow: {
    flexDirection: 'row',
    gap: 6,
  },
});
