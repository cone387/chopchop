import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/theme';

interface TodayCelebrationCardProps {
  onCreateTask: () => void;
  onViewUpcoming: () => void;
}

const CONFETTI_SPECS = [
  { x: -86, y: -48, rot: '28deg', color: '#E5484D', w: 7, h: 12, delay: 40 },
  { x: 88, y: -44, rot: '-26deg', color: '#FF7A7E', w: 7, h: 12, delay: 70 },
  { x: -102, y: 12, rot: '42deg', color: '#F5A524', w: 7, h: 7, delay: 55 },
  { x: 102, y: 14, rot: '-35deg', color: '#10B981', w: 7, h: 11, delay: 85 },
  { x: -46, y: -74, rot: '18deg', color: '#FF9C9F', w: 6, h: 11, delay: 65 },
  { x: 48, y: -72, rot: '-20deg', color: '#F5A524', w: 6, h: 6, delay: 90 },
  { x: -70, y: 52, rot: '32deg', color: '#10B981', w: 6, h: 10, delay: 110 },
  { x: 72, y: 48, rot: '-30deg', color: '#E5484D', w: 6, h: 10, delay: 115 },
  { x: -14, y: -82, rot: '12deg', color: '#3B82F6', w: 6, h: 6, delay: 125 },
  { x: 20, y: 66, rot: '-16deg', color: '#FFB3B5', w: 6, h: 10, delay: 130 },
];

export default function TodayCelebrationCard({
  onCreateTask,
  onViewUpcoming,
}: TodayCelebrationCardProps) {
  const { colors, isDark } = useTheme();
  const [reduceMotion, setReduceMotion] = useState(false);

  const cardAnim = useRef(new Animated.Value(0)).current;
  const badgeScale = useRef(new Animated.Value(0.65)).current;
  const confettiAnims = useRef(CONFETTI_SPECS.map(() => new Animated.Value(0))).current;

  useEffect(() => {
    let mounted = true;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    AccessibilityInfo.isReduceMotionEnabled()
      .then(enabled => {
        if (!mounted) return;
        const reduced = Boolean(enabled);
        setReduceMotion(reduced);
        if (reduced) {
          cardAnim.setValue(1);
          badgeScale.setValue(1);
          return;
        }
        Animated.parallel([
          Animated.timing(cardAnim, {
            toValue: 1,
            duration: 340,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.spring(badgeScale, {
            toValue: 1,
            friction: 5,
            tension: 140,
            useNativeDriver: true,
          }),
          ...confettiAnims.map((anim, i) =>
            Animated.sequence([
              Animated.delay(CONFETTI_SPECS[i].delay),
              Animated.timing(anim, {
                toValue: 1,
                duration: 860,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: true,
              }),
            ])
          ),
        ]).start();
      })
      .catch(() => {
        cardAnim.setValue(1);
        badgeScale.setValue(1);
      });

    return () => {
      mounted = false;
    };
  }, [cardAnim, badgeScale, confettiAnims]);

  const gradientColors: [string, string] = isDark
    ? ['rgba(229, 72, 77, 0.16)', colors.bgCard]
    : ['rgba(229, 72, 77, 0.08)', colors.bgCard];

  return (
    <Animated.View
      style={[
        styles.outer,
        {
          borderColor: colors.accent,
          opacity: cardAnim,
          transform: [
            {
              translateY: cardAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [14, 0],
              }),
            },
            {
              scale: cardAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [0.96, 1],
              }),
            },
          ],
        },
      ]}
    >
      <LinearGradient colors={gradientColors} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }} style={styles.gradient}>
        <View style={styles.emblemStage}>
          {!reduceMotion
            ? CONFETTI_SPECS.map((spec, idx) => {
                const anim = confettiAnims[idx];
                const tx = anim.interpolate({ inputRange: [0, 1], outputRange: [0, spec.x] });
                const ty = anim.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0, spec.y, spec.y + 18] });
                const opacity = anim.interpolate({ inputRange: [0, 0.15, 0.75, 1], outputRange: [0, 1, 0.9, 0] });
                const scale = anim.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0.3, 1.15, 0.7] });
                return (
                  <Animated.View
                    key={idx}
                    pointerEvents="none"
                    style={[
                      styles.confetti,
                      {
                        width: spec.w,
                        height: spec.h,
                        borderRadius: spec.w === spec.h ? spec.w / 2 : 2,
                        backgroundColor: spec.color,
                        opacity,
                        transform: [{ translateX: tx }, { translateY: ty }, { rotate: spec.rot }, { scale }],
                      },
                    ]}
                  />
                );
              })
            : null}

          <Animated.View style={[styles.chopEmblem, { transform: [{ scale: badgeScale }] }]}>
            <LinearGradient
              colors={['#F0555A', '#D93B40']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.chopEmblemInner}
            >
              <View style={[styles.slashBar, styles.slashLeft]} />
              <View style={[styles.slashBar, styles.slashRight]} />
            </LinearGradient>
          </Animated.View>
        </View>

        <View style={[styles.tag, { backgroundColor: colors.accentSoft }]}>
          <Text style={[styles.tagText, { color: colors.accent }]}>今日清零</Text>
        </View>

        <Text style={[styles.title, { color: colors.textPrimary }]}>今天的待办，麻溜清空！</Text>
        <Text style={[styles.sub, { color: colors.textSecondary }]}>
          一个接一个，今天全部搞定。好好歇会儿，或者顺手规划接下来的安排。
        </Text>

        <View style={styles.actions}>
          <Pressable
            style={({ pressed }) => [
              styles.primaryBtn,
              { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 },
            ]}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onCreateTask();
            }}
          >
            <Ionicons name="add" size={16} color={colors.onAccent} />
            <Text style={[styles.primaryBtnText, { color: colors.onAccent }]}>记一件新事</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [
              styles.secondaryBtn,
              { backgroundColor: colors.bgSecondary, borderColor: colors.border, opacity: pressed ? 0.8 : 1 },
            ]}
            onPress={() => {
              void Haptics.selectionAsync();
              onViewUpcoming();
            }}
          >
            <Text style={[styles.secondaryBtnText, { color: colors.textPrimary }]}>看即将到来</Text>
          </Pressable>
        </View>
      </LinearGradient>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  outer: {
    marginTop: 14,
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  gradient: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
    paddingHorizontal: 22,
    gap: 10,
  },
  emblemStage: {
    width: 120,
    height: 82,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  confetti: {
    position: 'absolute',
  },
  chopEmblem: {
    width: 64,
    height: 64,
    borderRadius: 17,
    shadowColor: '#E5484D',
    shadowOpacity: 0.34,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  chopEmblemInner: {
    flex: 1,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 7,
  },
  slashBar: {
    width: 7,
    height: 30,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
    transform: [{ skewX: '-21deg' }],
  },
  slashLeft: {},
  slashRight: {},
  tag: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
  },
  tagText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    textAlign: 'center',
  },
  sub: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    maxWidth: 270,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 11,
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  secondaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 11,
    borderWidth: 1,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
