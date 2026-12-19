import { useState } from 'react'

export const SIDEBAR_COLLAPSED_GROUPS_KEY = 'chopchop:task-sidebar-collapsed-groups:v1'

function readClosedGroups(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(SIDEBAR_COLLAPSED_GROUPS_KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter((key): key is string => typeof key === 'string') : []
  } catch { return [] }
}

/** Which sidebar groups the user has folded, persisted locally. */
export default function useSidebarCollapsedGroups() {
  const [closedSidebarGroups, setClosedSidebarGroups] = useState<string[]>(readClosedGroups)
  const [sidebarGroupError, setSidebarGroupError] = useState('')
  const toggleSidebarGroup = (key: string) => {
    const next = closedSidebarGroups.includes(key) ? closedSidebarGroups.filter(item => item !== key) : [...closedSidebarGroups, key]
    setClosedSidebarGroups(next)
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_GROUPS_KEY, JSON.stringify(next))
      setSidebarGroupError('')
    } catch { setSidebarGroupError('分组展开状态暂时无法保存，重启后可能恢复默认。') }
  }
  return { closedSidebarGroups, toggleSidebarGroup, sidebarGroupError }
}
