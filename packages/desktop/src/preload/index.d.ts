import type { TasksAPI } from '@chopchop/shared'

export type PaletteMode = 'default' | 'red' | 'blue' | 'green' | 'orange' | 'pink'

export interface DesktopShortcuts {
  toggleWindow: string
  newTask: string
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
  defaultSnoozeMinutes: number
  shortcuts: DesktopShortcuts
}

export interface ChopChopDesktopBridge {
  getConfig(): Promise<DesktopConfig>
  setConfig(patch: Partial<DesktopConfig>): Promise<DesktopConfig>
  openLogin(): Promise<{ ok: boolean }>
  onAuthCode(callback: (code: string) => void): () => void
  onFocusTask(callback: (taskId: string) => void): () => void
  onOpenReminders(callback: () => void): () => void
  onNewTask(callback: () => void): () => void
  setActiveReminderCount(count: number): void
  notifyReminder(payload: { title: string; body: string; taskId?: string }): void
  saveBackupFile(content: string): Promise<string | null>
  openBackupFile(): Promise<string | null>
  minimizeWindow(): Promise<void>
  toggleMaximizeWindow(): Promise<boolean>
  closeWindow(): Promise<void>
  isWindowMaximized(): Promise<boolean>
  onWindowMaximizedChanged(callback: (maximized: boolean) => void): () => void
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
