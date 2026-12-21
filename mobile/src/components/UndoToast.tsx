import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/theme';

export interface UndoToastItem {
  id: number;
  text: string;
  onUndo?: () => void;
  durationMs?: number;
}

interface UndoToastProps {
  toast: UndoToastItem | null;
  bottomOffset?: number;
  onDismiss: () => void;
}

export default function UndoToast({ toast, bottomOffset = 24, onDismiss }: UndoToastProps) {
  const { colors } = useTheme();
  const [reduceMotion, setReduceMotion] = useState(false);
  const [trackWidth, setTrackWidth] = useState(240);

  const slideY = useRef(new Animated.Value(36)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const progress = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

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

  const dismissSmoothly = (immediate = false) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (immediate || reduceMotion) {
      onDismissRef.current();
      return;
    }
    Animated.parallel([
      Animated.timing(slideY, { toValue: 32, duration: 150, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0, duration: 140, useNativeDriver: true }),
    ]).start(() => onDismissRef.current());
  };

  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!toast) return;

    const duration = toast.durationMs ?? 4200;
    dragY.setValue(0);
    progress.setValue(0);

    if (reduceMotion) {
      slideY.setValue(0);
      opacity.setValue(1);
    } else {
      slideY.setValue(36);
      opacity.setValue(0);
      Animated.parallel([
        Animated.spring(slideY, {
          toValue: 0,
          friction: 7,
          tension: 120,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();
    }

    Animated.timing(progress, {
      toValue: 1,
      duration,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start();

    timerRef.current = setTimeout(() => {
      dismissSmoothly(false);
    }, duration);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [toast?.id, reduceMotion]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) => gesture.dy > 6 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderMove: (_, gesture) => {
          dragY.setValue(Math.max(0, gesture.dy));
        },
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dy > 24 || gesture.vy > 0.6) {
            void Haptics.selectionAsync();
            dismissSmoothly(false);
          } else {
            Animated.spring(dragY, {
              toValue: 0,
              friction: 6,
              useNativeDriver: true,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(dragY, { toValue: 0, friction: 6, useNativeDriver: true }).start();
        },
      }),
    [dragY]
  );

  if (!toast) return null;

  const progressTranslateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -trackWidth],
  });

  return (
    <Animated.View
      {...panResponder.panHandlers}
      onLayout={e => {
        const w = e.nativeEvent.layout.width;
        if (w > 0) setTrackWidth(w);
      }}
      style={[
        styles.toast,
        {
          bottom: bottomOffset,
          backgroundColor: colors.bgElevated,
          borderColor: colors.border,
          opacity,
          transform: [{ translateY: Animated.add(slideY, dragY) }],
        },
      ]}
      accessibilityLiveRegion="polite"
    >
      <Ionicons name="checkmark-circle" size={17} color={colors.success} />
      <Text style={[styles.text, { color: colors.textPrimary }]} numberOfLines={1}>
        {toast.text}
      </Text>
      {toast.onUndo ? (
        <Pressable
          hitSlop={8}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            const fn = toast.onUndo;
            dismissSmoothly(true);
            fn?.();
          }}
        >
          <Text style={[styles.undoBtn, { color: colors.accent }]}>撤销</Text>
        </Pressable>
      ) : null}
      <Pressable hitSlop={8} onPress={() => dismissSmoothly(false)} accessibilityLabel="关闭提示">
        <Ionicons name="close" size={16} color={colors.textMuted} />
      </Pressable>

      <View style={styles.progressTrack} pointerEvents="none">
        <Animated.View
          style={[
            styles.progressFill,
            {
              backgroundColor: toast.onUndo ? colors.success : colors.accent,
              transform: [{ translateX: progressTranslateX }],
            },
          ]}
        />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: 16,
    right: 88,
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 13,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  text: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
  },
  undoBtn: {
    fontSize: 13,
    fontWeight: '700',
    paddingHorizontal: 4,
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 2.5,
    overflow: 'hidden',
  },
  progressFill: {
    width: '100%',
    height: '100%',
    opacity: 0.85,
  },
});
