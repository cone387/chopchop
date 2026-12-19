import { useState } from 'react'
import type { TaskBackupPreview, TaskUISettings } from '@chopchop/shared'
import { useConfirm } from '../common/ConfirmProvider'
import TaskUtilityDialog from './TaskUtilityDialog'
import { TASK_PREFERENCES_KEY } from './taskViewPreferences'
import { TASK_VIEW_CONFIG_KEY } from './taskViewConfig'
import { SIDEBAR_SPLIT_KEY } from './useSidebarSplit'

const SIDEBAR_COLLAPSED_GROUPS_KEY = 'chopchop:task-sidebar-collapsed-groups:v1'
const settingsKeys = {
  preferences: TASK_PREFERENCES_KEY,
  layoutOrder: 'chopchop:task-board-columns',
  selection: 'chopchop:task-selection',
  viewConfig: TASK_VIEW_CONFIG_KEY,
  sidebarCollapsedGroups: SIDEBAR_COLLAPSED_GROUPS_KEY,
  sidebarSplit: SIDEBAR_SPLIT_KEY
} as const
const currentSettings = (): TaskUISettings => ({
  preferences: localStorage.getItem(settingsKeys.preferences) ?? '{}',
  layoutOrder: localStorage.getItem(settingsKeys.layoutOrder) ?? '{}',
  selection: localStorage.getItem(settingsKeys.selection) ?? 'today',
  ...(localStorage.getItem(settingsKeys.viewConfig) !== null ? { viewConfig: localStorage.getItem(settingsKeys.viewConfig)! } : {}),
  ...(localStorage.getItem(settingsKeys.sidebarCollapsedGroups) !== null ? { sidebarCollapsedGroups: localStorage.getItem(settingsKeys.sidebarCollapsedGroups)! } : {}),
  sidebarSplit: localStorage.getItem(settingsKeys.sidebarSplit) ?? ''
})

const errorText = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason))

export default function TaskBackupDialog({ onClose }: { onClose: () => void }) {
  const confirm = useConfirm()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [preview, setPreview] = useState<TaskBackupPreview | null>(null)
  /** Set after a successful restore: where the automatic pre-restore copy was written. */
  const [restoredSafetyPath, setRestoredSafetyPath] = useState<string | null>(null)
  const isDesktop = Boolean(window.chopchopDesktop)
  const run = async (operation: () => Promise<void>) => {
    setBusy(true); setError(''); setNotice('')
    try { await operation() } catch (reason) { setError(errorText(reason)) } finally { setBusy(false) }
  }
  const restore = async () => {
    if (!preview || busy) return
    const safetyWhere = isDesktop ? '本机的 ChopChop 数据目录' : '浏览器的下载目录'
    if (!await confirm({ title: '恢复任务备份', message: `将用备份中的 ${preview.taskCount} 项任务、${preview.projectCount} 个清单及视图配置替换当前全部任务数据。\n\n恢复前会先把当前数据自动备份到${safetyWhere}；如果这一步失败，恢复会被取消。是否继续？`, confirmLabel: '恢复备份', tone: 'primary' })) return
    await run(async () => {
      const result = await window.electronAPI.tasks.restoreBackup(preview.token, currentSettings())
      setPreview(null)
      try {
        for (const key of Object.keys(settingsKeys) as (keyof TaskUISettings)[]) {
          const value = result.settings[key]
          if (value === undefined) continue
          if (key === 'sidebarSplit' && value === '') localStorage.removeItem(settingsKeys[key])
          else localStorage.setItem(settingsKeys[key], value)
        }
      } catch {
        setError(`任务数据已恢复，但界面配置保存失败。恢复前的数据备份位于：${result.safetyBackupPath}`)
        return
      }
      setRestoredSafetyPath(result.safetyBackupPath)
    })
  }

  if (restoredSafetyPath !== null) {
    return <TaskUtilityDialog title="恢复完成" busy={false} onClose={() => window.location.reload()}>
      <p role="status">备份已恢复。恢复前的数据已自动保存到：</p>
      <p className="tasks-backup-path">{restoredSafetyPath}</p>
      <div className="tasks-form-actions">
        {isDesktop && window.chopchopDesktop?.showBackupInFolder && (
          <button type="button" onClick={() => void window.chopchopDesktop?.showBackupInFolder?.(restoredSafetyPath)}>在文件夹中显示</button>
        )}
        <button type="button" className="tasks-primary-action" autoFocus onClick={() => window.location.reload()}>完成并重新载入</button>
      </div>
    </TaskUtilityDialog>
  }

  return <TaskUtilityDialog title="任务备份与恢复" busy={busy} onClose={onClose}>
    <p>备份包含任务、清单、分组、自定义字段、回收站，以及各视图的分组、排序、侧栏布局和字段显示配置。</p>
    {error && <p role="alert" className="tasks-error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {busy && <p role="status">正在处理，请稍候…</p>}
    <div className="tasks-form-actions tasks-backup-actions">
      <button type="button" disabled={busy} onClick={() => void run(async () => { setNotice(await window.electronAPI.tasks.exportBackup(currentSettings()) ? '任务备份已保存。' : '已取消备份。') })}>导出完整备份</button>
      <button type="button" disabled={busy} onClick={() => void run(async () => { setPreview(await window.electronAPI.tasks.selectBackup()) })}>选择备份文件</button>
    </div>
    {preview && <div className="tasks-backup-preview"><p>备份时间：{new Date(preview.createdAt).toLocaleString()}</p><p>{preview.taskCount} 项任务 · {preview.projectCount} 个清单 · {preview.trashCount} 条回收记录</p><p>文件已校验。恢复会替换当前任务数据（恢复前自动备份当前数据），并重新载入应用。</p><div className="tasks-form-actions"><button type="button" className="tasks-primary-action" disabled={busy} onClick={() => void restore()}>恢复这份备份</button></div></div>}
  </TaskUtilityDialog>
}
