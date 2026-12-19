import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';

const STEPS: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  desc: string;
  tip: string;
}[] = [
  {
    icon: 'sparkles-outline',
    title: '自然语言快速记录',
    desc: '点击右下角 + 号，直接输入「明天下午3点开会 高优 #工作 每天」，自动提取时间、优先级、项目与重复规则。',
    tip: '若服务器已配置 AI，还可点击「AI 拆解」一键生成子任务清单。',
  },
  {
    icon: 'notifications-outline',
    title: '多端实时同步与持续提醒',
    desc: '任务与提醒在手机、桌面端实时同步；重要提醒会按间隔持续推送直到你确认或完成，历史记录随时可查。',
    tip: '支持法定工作日、节假日、农历与艾宾浩斯记忆曲线重复。',
  },
  {
    icon: 'cloud-done-outline',
    title: '离线可用与个性化整理',
    desc: '弱网或断网时也能查看与编辑待办，网络恢复后自动同步；在「整理」页可为每个项目与分组挑选 48 种图标与 7 种颜色。',
    tip: '随时可在设置页重新打开本引导。',
  },
];

export default function WelcomeGuideModal() {
  const { colors } = useTheme();
  const { welcomeGuideOpen, dismissWelcomeGuide } = useApp();
  const [step, setStep] = useState(0);

  const current = STEPS[step] ?? STEPS[0];
  const isLast = step === STEPS.length - 1;

  const handleClose = () => {
    setStep(0);
    dismissWelcomeGuide();
  };

  return (
    <Modal
      visible={welcomeGuideOpen}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <View style={[styles.backdrop, { backgroundColor: colors.overlay }]}>
        <View style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}>
          <View style={styles.topRow}>
            <Text style={[styles.stepBadge, { color: colors.accent, backgroundColor: colors.accentSoft }]}>
              {step + 1} / {STEPS.length}
            </Text>
            <Pressable onPress={handleClose} hitSlop={10}>
              <Text style={[styles.skipText, { color: colors.textMuted }]}>跳过</Text>
            </Pressable>
          </View>

          <View style={[styles.iconCircle, { backgroundColor: colors.accentSoft }]}>
            <Ionicons name={current.icon} size={34} color={colors.accent} />
          </View>

          <Text style={[styles.title, { color: colors.textPrimary }]}>{current.title}</Text>
          <Text style={[styles.desc, { color: colors.textSecondary }]}>{current.desc}</Text>

          <View style={[styles.tipBox, { backgroundColor: colors.bgSecondary }]}>
            <Ionicons name="bulb-outline" size={15} color={colors.warning} />
            <Text style={[styles.tipText, { color: colors.textSecondary }]}>{current.tip}</Text>
          </View>

          <View style={styles.dotsRow}>
            {STEPS.map((_, idx) => (
              <View
                key={idx}
                style={[
                  styles.dot,
                  {
                    backgroundColor: idx === step ? colors.accent : colors.border,
                    width: idx === step ? 20 : 7,
                  },
                ]}
              />
            ))}
          </View>

          <View style={styles.actions}>
            {step > 0 ? (
              <Pressable
                style={[styles.secondaryBtn, { borderColor: colors.border }]}
                onPress={() => setStep(s => Math.max(0, s - 1))}
              >
                <Text style={[styles.secondaryText, { color: colors.textPrimary }]}>上一步</Text>
              </Pressable>
            ) : null}
            <Pressable
              style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
              onPress={() => {
                if (isLast) handleClose();
                else setStep(s => s + 1);
              }}
            >
              <Text style={[styles.primaryText, { color: colors.onAccent }]}>
                {isLast ? '开始使用' : '下一步'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 20,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    gap: 12,
  },
  topRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepBadge: {
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
  skipText: {
    fontSize: 13,
    fontWeight: '500',
  },
  iconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    textAlign: 'center',
  },
  desc: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
  },
  tipBox: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 11,
    borderRadius: 10,
  },
  tipText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  dotsRow: {
    flexDirection: 'row',
    gap: 6,
    marginVertical: 4,
  },
  dot: {
    height: 7,
    borderRadius: 4,
  },
  actions: {
    width: '100%',
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  secondaryBtn: {
    flex: 1,
    height: 44,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: {
    fontSize: 14,
    fontWeight: '600',
  },
  primaryBtn: {
    flex: 1,
    height: 44,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
