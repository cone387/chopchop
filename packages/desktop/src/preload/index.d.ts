import type { TasksAPI } from '@chopchop/shared'

export type PaletteMode = 'default' | 'red' | 'blue' | 'green' | 'orange' | 'pink' | 'purple'

export interface DesktopShortcuts {
  toggleWindow: string
  newTask: string
}

export interface DesktopShortcutStatus {
  toggleWindow: boolean
  newTask: boolean
}

export type UpdaterStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'

export interface UpdaterState {
  status: UpdaterStatus
  currentVersion: string
  availableVersion?: string
  percent?: number
  error?: string
}

export interface DesktopConfig {
  serverUrl: string
  deviceToken: string | null
  theme: 'light' | 'dark' | 'system'
  palette: PaletteMode
  notificationsEnabled: boolean
  trayFlashEnabled: boolean
  soundEnabled: boolean
  closeToTray: boolean
  launchAtLogin: boolean
  quickAddEnabled: boolean
  defaultSnoozeMinutes: number
  shortcuts: DesktopShortcuts
}

export interface ChopChopDesktopBridge {
  getConfig(): Promise<DesktopConfig>
  setConfig(patch: Partial<DesktopConfig>): Promise<DesktopConfig>
  getShortcutStatus(): Promise<DesktopShortcutStatus>
  openLogin(): Promise<{ ok: boolean }>
  onAuthCode(callback: (code: string) => void): () => void
  onFocusTask(callback: (taskId: string) => void): () => void
  onOpenReminders(callback: () => void): () => void
  onNewTask(callback: () => void): () => void
  onResume?(callback: () => void): () => void
  setActiveReminderCount(count: number): void
  notifyReminder(payload: { title: string; body: string; taskId?: string }): void
  saveBackupFile(content: string): Promise<string | null>
  saveSafetyBackup?(content: string): Promise<string>
  showBackupInFolder?(filePath: string): Promise<void>
  openBackupFile(): Promise<string | null>
  minimizeWindow(): Promise<void>
  toggleMaximizeWindow(): Promise<boolean>
  closeWindow(): Promise<void>
  isWindowMaximized(): Promise<boolean>
  onWindowMaximizedChanged(callback: (maximized: boolean) => void): () => void
  updater?: {
    getState(): Promise<UpdaterState>
    check(): Promise<UpdaterState>
    download(): Promise<UpdaterState>
    install(): Promise<void>
    onState(callback: (state: UpdaterState) => void): () => void
  }
}

declare global {
  interface Window {
    chopchopDesktop?: ChopChopDesktopBridge
    electronAPI: {
      tasks: TasksAPI
    }
  }
}

export {}
