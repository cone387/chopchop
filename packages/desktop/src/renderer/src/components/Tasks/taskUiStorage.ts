import type { TaskUISettings } from '@chopchop/shared'
import { TASK_PREFERENCES_KEY } from './taskViewPreferences'
import { TASK_LAYOUT_ORDER_KEY } from './useTaskLayoutOrder'
import { TASK_SELECTION_KEY } from './taskViewConstants'
import { TASK_VIEW_CONFIG_KEY } from './taskViewConfig'
import { SIDEBAR_COLLAPSED_GROUPS_KEY } from './useSidebarCollapsedGroups'
import { SIDEBAR_SPLIT_KEY } from './useSidebarSplit'

export const TASK_UI_STORAGE_KEYS = {
  preferences: TASK_PREFERENCES_KEY,
  layoutOrder: TASK_LAYOUT_ORDER_KEY,
  selection: TASK_SELECTION_KEY,
  viewConfig: TASK_VIEW_CONFIG_KEY,
  sidebarCollapsedGroups: SIDEBAR_COLLAPSED_GROUPS_KEY,
  sidebarSplit: SIDEBAR_SPLIT_KEY
} as const

export function readTaskUiSettings(): TaskUISettings {
  const viewConfig = localStorage.getItem(TASK_UI_STORAGE_KEYS.viewConfig)
  const sidebarCollapsedGroups = localStorage.getItem(TASK_UI_STORAGE_KEYS.sidebarCollapsedGroups)
  return {
    preferences: localStorage.getItem(TASK_UI_STORAGE_KEYS.preferences) ?? '{}',
    layoutOrder: localStorage.getItem(TASK_UI_STORAGE_KEYS.layoutOrder) ?? '{}',
    selection: localStorage.getItem(TASK_UI_STORAGE_KEYS.selection) ?? 'today',
    ...(viewConfig !== null ? { viewConfig } : {}),
    ...(sidebarCollapsedGroups !== null ? { sidebarCollapsedGroups } : {}),
    sidebarSplit: localStorage.getItem(TASK_UI_STORAGE_KEYS.sidebarSplit) ?? ''
  }
}

export function applyTaskUiSettings(settings: Partial<TaskUISettings>): void {
  for (const key of Object.keys(TASK_UI_STORAGE_KEYS) as (keyof TaskUISettings)[]) {
    const value = settings[key]
    if (value === undefined) continue
    if (key === 'sidebarSplit' && value === '') {
      localStorage.removeItem(TASK_UI_STORAGE_KEYS[key])
    } else {
      localStorage.setItem(TASK_UI_STORAGE_KEYS[key], value)
    }
  }
}
