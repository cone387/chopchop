import React, { useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { isTaskClosed, type TaskRecord } from '@chopchop/shared';
import { useTheme } from '../theme/theme';
import { useApp } from '../context/AppContext';
import { formatDueLabel, matchesKeyword, type TaskSelection } from '../utils/taskHelpers';
import IconBadge from './IconBadge';

interface SearchModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectSelection: (sel: TaskSelection) => void;
  onSelectTask: (task: TaskRecord) => void;
}

type StatusFilter = 'all' | 'open' | 'done';

export default function SearchModal({
  visible,
  onClose,
  onSelectSelection,
  onSelectTask,
}: SearchModalProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { tasks, doneTasks, projects, views } = useApp();

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const projectMap = useMemo(() => new Map(projects.map(p => [p.id, p])), [projects]);

  const trimmed = query.trim().toLowerCase();

  const matchedProjects = useMemo(() => {
    if (!trimmed) return [];
    return projects.filter(p => !p.archivedAt && p.name.toLowerCase().includes(trimmed));
  }, [projects, trimmed]);

  const matchedViews = useMemo(() => {
    if (!trimmed) return [];
    return views.filter(v => v.name.toLowerCase().includes(trimmed));
  }, [views, trimmed]);

  const matchedTasks = useMemo(() => {
    const source =
      statusFilter === 'open'
        ? tasks
        : statusFilter === 'done'
          ? doneTasks
          : [...tasks, ...doneTasks];
    if (!trimmed) return source.slice(0, 20);
    return source.filter(t => matchesKeyword(t, trimmed)).slice(0, 60);
  }, [tasks, doneTasks, statusFilter, trimmed]);

  const handleClose = () => {
    setQuery('');
    setStatusFilter('all');
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={handleClose}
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
        <View style={[styles.searchHeader, { backgroundColor: colors.bgCard, borderBottomColor: colors.border }]}>
          <View style={[styles.inputBox, { backgroundColor: colors.bgInput, borderColor: colors.border }]}>
            <Ionicons name="search" size={17} color={colors.textMuted} />
            <TextInput
              style={[styles.input, { color: colors.textPrimary }]}
              placeholder="全局搜索任务、子任务、项目或视图…"
              placeholderTextColor={colors.textMuted}
              value={query}
              onChangeText={setQuery}
              autoFocus
              returnKeyType="search"
            />
            {query.length > 0 ? (
              <Pressable onPress={() => setQuery('')} hitSlop={8}>
                <Ionicons name="close-circle" size={18} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
          <Pressable onPress={handleClose} hitSlop={8}>
            <Text style={[styles.cancelText, { color: colors.accent }]}>取消</Text>
          </Pressable>
        </View>

        {/* Status Filter Chips */}
        <View style={[styles.filterRow, { backgroundColor: colors.bgCard, borderBottomColor: colors.border }]}>
          {(
            [
              { id: 'all', label: `全部 (${tasks.length + doneTasks.length})` },
              { id: 'open', label: `未结束 (${tasks.length})` },
              { id: 'done', label: `已结束 (${doneTasks.length})` },
            ] as const
          ).map(item => {
            const active = statusFilter === item.id;
            return (
              <Pressable
                key={item.id}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? colors.accentSoft : colors.bgSecondary,
                    borderColor: active ? colors.accent : 'transparent',
                  },
                ]}
                onPress={() => setStatusFilter(item.id)}
              >
                <Text style={[styles.filterText, { color: active ? colors.accent : colors.textSecondary }]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
          {matchedProjects.length > 0 ? (
            <View style={styles.section}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>项目</Text>
              {matchedProjects.map(p => (
                <Pressable
                  key={p.id}
                  style={[styles.row, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
                  onPress={() => {
                    handleClose();
                    onSelectSelection(`project:${p.id}`);
                  }}
                >
                  <IconBadge
                    icon={p.icon}
                    color={p.color}
                    fallbackIcon="folder-outline"
                    fallbackColor={colors.accent}
                    size={17}
                  />
                  <Text style={[styles.rowTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                </Pressable>
              ))}
            </View>
          ) : null}

          {matchedViews.length > 0 ? (
            <View style={styles.section}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>自定义视图</Text>
              {matchedViews.map(v => (
                <Pressable
                  key={v.id}
                  style={[styles.row, { backgroundColor: colors.bgCard, borderColor: colors.border }]}
                  onPress={() => {
                    handleClose();
                    onSelectSelection(`view:${v.id}`);
                  }}
                >
                  <Ionicons name="funnel-outline" size={16} color={colors.brandMint} />
                  <Text style={[styles.rowTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                    {v.name}
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                </Pressable>
              ))}
            </View>
          ) : null}

          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              {trimmed ? `匹配任务（${matchedTasks.length}）` : '最近任务'}
            </Text>
            {matchedTasks.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="search-outline" size={38} color={colors.textMuted} />
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>没有找到匹配的内容</Text>
              </View>
            ) : (
              matchedTasks.map(task => {
                const isClosed = isTaskClosed(task);
                const due = formatDueLabel(task.dueAt);
                const proj = task.projectId ? projectMap.get(task.projectId) : null;
                return (
                  <Pressable
                    key={task.id}
                    style={[
                      styles.taskItem,
                      { backgroundColor: colors.bgCard, borderColor: colors.border, opacity: isClosed ? 0.65 : 1 },
                    ]}
                    onPress={() => {
                      handleClose();
                      onSelectTask(task);
                    }}
                  >
                    <Ionicons
                      name={
                        task.status === 'done'
                          ? 'checkmark-circle'
                          : task.status === 'abandoned'
                            ? 'close-circle'
                            : task.status === 'cancelled'
                              ? 'remove-circle'
                              : task.status === 'in_progress'
                                ? 'play-circle-outline'
                                : task.status === 'waiting'
                                  ? 'time-outline'
                                  : 'ellipse-outline'
                      }
                      size={18}
                      color={
                        task.status === 'done'
                          ? colors.success
                          : task.status === 'abandoned'
                            ? colors.danger
                            : task.status === 'cancelled'
                              ? colors.textMuted
                              : task.status === 'in_progress'
                                ? colors.accent
                                : task.status === 'waiting'
                                  ? colors.warning
                                  : task.priority === 'high'
                                    ? colors.priorityHigh
                                    : task.priority === 'medium'
                                      ? colors.priorityMedium
                                      : colors.priorityLow
                      }
                    />
                    <View style={styles.taskBody}>
                      <Text
                        style={[
                          styles.taskTitle,
                          { color: colors.textPrimary },
                          isClosed && styles.strike,
                        ]}
                        numberOfLines={2}
                      >
                        {task.title}
                      </Text>
                      <View style={styles.metaRow}>
                        {due ? (
                          <Text
                            style={[
                              styles.metaText,
                              { color: due.isOverdue && !isClosed ? colors.danger : colors.textMuted },
                            ]}
                          >
                            {due.text}
                          </Text>
                        ) : null}
                        {proj && !proj.isDefault ? (
                          <Text style={[styles.metaText, { color: colors.textMuted }]}>
                            #{proj.name}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  </Pressable>
                );
              })
            )}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  searchHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  inputBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
  },
  input: {
    flex: 1,
    fontSize: 15,
  },
  cancelText: {
    fontSize: 15,
    fontWeight: '600',
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  filterChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '600',
  },
  list: {
    padding: 14,
    gap: 14,
    paddingBottom: 40,
  },
  section: {
    gap: 8,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  rowTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
  },
  taskItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  taskBody: {
    flex: 1,
    gap: 4,
  },
  taskTitle: {
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 20,
  },
  strike: {
    textDecorationLine: 'line-through',
  },
  metaRow: {
    flexDirection: 'row',
    gap: 10,
  },
  metaText: {
    fontSize: 12,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 48,
    gap: 8,
  },
  emptyText: {
    fontSize: 14,
  },
});
