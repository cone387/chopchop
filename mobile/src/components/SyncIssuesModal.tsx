import React, { useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';

export default function SyncIssuesModal() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const {
    syncIssues,
    syncIssuesOpen,
    setSyncIssuesOpen,
    retrySyncIssue,
    dismissSyncIssue,
    clearAllSyncIssues,
  } = useApp();

  const [busyId, setBusyId] = useState<string | null>(null);

  return (
    <Modal
      visible={syncIssuesOpen}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={() => setSyncIssuesOpen(false)}
    >
      <View
        style={[
          styles.container,
          {
            backgroundColor: colors.bgPrimary,
            paddingTop: Platform.OS === 'android' ? insets.top : 0,
          },
        ]}
      >
        <View style={[styles.header, { backgroundColor: colors.bgCard, borderBottomColor: colors.border }]}>
          <View style={styles.headerLeft}>
            <Ionicons name="alert-circle" size={20} color={colors.danger} />
            <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
              同步异常（{syncIssues.length}）
            </Text>
          </View>
          <View style={styles.headerRight}>
            {syncIssues.length > 0 ? (
              <Pressable
                style={[styles.clearBtn, { backgroundColor: colors.bgSecondary }]}
                onPress={() => void clearAllSyncIssues()}
              >
                <Text style={[styles.clearBtnText, { color: colors.textSecondary }]}>全部忽略</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => setSyncIssuesOpen(false)} hitSlop={10}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </Pressable>
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.list}>
          {syncIssues.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="checkmark-circle-outline" size={44} color={colors.success} />
              <Text style={[styles.emptyTitle, { color: colors.textSecondary }]}>暂无同步异常</Text>
              <Text style={[styles.emptySub, { color: colors.textMuted }]}>
                所有离线更改都已顺利同步至云端
              </Text>
            </View>
          ) : (
            syncIssues.map(issue => {
              const busy = busyId === issue.id;
              return (
                <View
                  key={issue.id}
                  style={[styles.card, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
                >
                  <View style={styles.cardTop}>
                    <Text style={[styles.title, { color: colors.textPrimary }]}>{issue.summary}</Text>
                    <Text style={[styles.reason, { color: colors.danger }]}>
                      原因：{issue.reason}
                      {issue.status ? ` (HTTP ${issue.status})` : ''}
                    </Text>
                    <Text style={[styles.time, { color: colors.textMuted }]}>
                      失败时间：{new Date(issue.failedAt).toLocaleString('zh-CN')}
                    </Text>
                  </View>
                  <View style={[styles.actions, { borderTopColor: colors.divider }]}>
                    <Pressable
                      style={[styles.actBtn, { backgroundColor: colors.accentSoft }]}
                      disabled={busy}
                      onPress={async () => {
                        setBusyId(issue.id);
                        try {
                          await retrySyncIssue(issue.id);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                    >
                      <Ionicons name="refresh-outline" size={15} color={colors.accent} />
                      <Text style={[styles.actText, { color: colors.accent }]}>重试</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.actBtn, { backgroundColor: colors.bgSecondary }]}
                      disabled={busy}
                      onPress={() => void dismissSyncIssue(issue.id)}
                    >
                      <Ionicons name="trash-outline" size={15} color={colors.textSecondary} />
                      <Text style={[styles.actText, { color: colors.textSecondary }]}>忽略</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  clearBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  clearBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  list: {
    padding: 16,
    gap: 12,
    paddingBottom: 40,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 72,
    gap: 10,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  cardTop: {
    padding: 14,
    gap: 5,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
  },
  reason: {
    fontSize: 13,
    lineHeight: 18,
  },
  time: {
    fontSize: 12,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    padding: 10,
    borderTopWidth: 1,
  },
  actBtn: {
    flex: 1,
    height: 36,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  actText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
