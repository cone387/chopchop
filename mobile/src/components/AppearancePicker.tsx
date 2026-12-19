import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ICON_CATEGORIES, ICON_COLOR_OPTIONS } from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { mapIconIdToIonicon, resolveAppearanceColor } from './IconBadge';

interface AppearancePickerProps {
  icon: string | null;
  color: string | null;
  onChangeIcon: (icon: string | null) => void;
  onChangeColor: (color: string | null) => void;
}

export default function AppearancePicker({
  icon,
  color,
  onChangeIcon,
  onChangeColor,
}: AppearancePickerProps) {
  const { colors, isDark } = useTheme();
  const activeColorHex = resolveAppearanceColor(color, isDark, colors.accent);

  return (
    <View style={styles.wrap}>
      <Text style={[styles.label, { color: colors.textMuted }]}>颜色</Text>
      <View style={styles.colorRow}>
        {ICON_COLOR_OPTIONS.map(c => {
          const active = (color ?? 'default') === c.id;
          const swatch =
            c.id === 'default' ? colors.textSecondary : isDark ? c.dark : c.light;
          return (
            <Pressable
              key={c.id}
              style={[
                styles.colorDotWrap,
                {
                  borderColor: active ? swatch : 'transparent',
                  backgroundColor: active ? `${swatch}22` : 'transparent',
                },
              ]}
              onPress={() => onChangeColor(c.id === 'default' ? null : c.id)}
              accessibilityLabel={`颜色 ${c.label}`}
            >
              <View style={[styles.colorDot, { backgroundColor: swatch }]} />
            </Pressable>
          );
        })}
      </View>

      <View style={styles.iconHeader}>
        <Text style={[styles.label, { color: colors.textMuted }]}>图标（48 种内置）</Text>
        {icon ? (
          <Pressable onPress={() => onChangeIcon(null)} hitSlop={8}>
            <Text style={[styles.resetText, { color: colors.accent }]}>恢复默认</Text>
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        style={[styles.iconScroll, { backgroundColor: colors.bgSecondary, borderColor: colors.border }]}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
      >
        {ICON_CATEGORIES.map(cat => (
          <View key={cat.id} style={styles.categoryBlock}>
            <Text style={[styles.catLabel, { color: colors.textMuted }]}>{cat.label}</Text>
            <View style={styles.iconGrid}>
              {cat.items.map(item => {
                const active = icon === item.id;
                return (
                  <Pressable
                    key={item.id}
                    style={[
                      styles.iconCell,
                      active && { backgroundColor: `${activeColorHex}22`, borderColor: activeColorHex },
                    ]}
                    onPress={() => onChangeIcon(active ? null : item.id)}
                    accessibilityLabel={item.label}
                  >
                    <Ionicons
                      name={mapIconIdToIonicon(item.id)}
                      size={18}
                      color={active ? activeColorHex : colors.textSecondary}
                    />
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
  },
  colorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  colorDotWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  iconHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  resetText: {
    fontSize: 12,
    fontWeight: '500',
  },
  iconScroll: {
    maxHeight: 196,
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
  },
  categoryBlock: {
    marginBottom: 10,
  },
  catLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 6,
  },
  iconGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  iconCell: {
    width: 36,
    height: 36,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
