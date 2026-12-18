import type { TaskSource } from '@chopchop/shared'

export interface TaskConversionDraft { title: string; note: string; source: TaskSource }
export interface TaskNavigation { taskId?: string; draft?: TaskConversionDraft }
export function openTaskWorkspace(detail: TaskNavigation) {
  window.dispatchEvent(new CustomEvent<TaskNavigation>('chopchop:task-navigation', { detail }))
}
