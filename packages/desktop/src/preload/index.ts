import { contextBridge, ipcRenderer } from 'electron'

function subscribe<T extends unknown[]>(channel: string, callback: (...args: T) => void): () => void {
  const handler = (_event: unknown, ...args: unknown[]) => callback(...(args as T))
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const desktopApi = {
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (patch: Record<string, unknown>) => ipcRenderer.invoke('config:set', patch),
  getShortcutStatus: () => ipcRenderer.invoke('shortcuts:status'),
  openLogin: () => ipcRenderer.invoke('auth:openLogin'),
  /**
   * Calls back with each auth code delivered by the browser login. Also drains a code that arrived before this
   * subscription existed (e.g. while the window was loading).
   */
  onAuthCode: (callback: (code: string) => void) => {
    let active = true
    const take = async () => {
      const code = (await ipcRenderer.invoke('auth:takePendingCode')) as string | null
      if (active && code) callback(code)
    }
    void take()
    const unsubscribe = subscribe('auth:code-available', () => { void take() })
    return () => {
      active = false
      unsubscribe()
    }
  },
  onFocusTask: (callback: (taskId: string) => void) => subscribe<[string]>('desktop:focus-task', callback),
  onOpenReminders: (callback: () => void) => subscribe('desktop:open-reminders', callback),
  onOpenView: (callback: (view: 'overdue' | 'unplanned') => void) =>
    subscribe<['overdue' | 'unplanned']>('desktop:open-view', callback),
  onNewTask: (callback: () => void) => subscribe('desktop:new-task', callback),
  onResume: (callback: () => void) => subscribe('desktop:resume', callback),
  setActiveReminderCount: (count: number) => {
    ipcRenderer.send('reminders:setActiveCount', count)
  },
  setTrayTaskCounts: (counts: { overdueCount: number; unplannedCount: number }) => {
    ipcRenderer.send('tray:setTaskCounts', counts)
  },
  notifyReminder: (payload: { title: string; body: string; taskId?: string }) => {
    ipcRenderer.send('reminders:notify', payload)
  },
  saveBackupFile: (content: string) => ipcRenderer.invoke('backup:saveFile', content),
  saveSafetyBackup: (content: string) => ipcRenderer.invoke('backup:saveSafety', content),
  showBackupInFolder: (filePath: string) => ipcRenderer.invoke('backup:showFolder', filePath),
  openBackupFile: () => ipcRenderer.invoke('backup:openFile'),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:toggleMaximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  isWindowMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  onWindowMaximizedChanged: (callback: (maximized: boolean) => void) => subscribe<[boolean]>('window:maximized-changed', callback),
  updater: {
    getState: () => ipcRenderer.invoke('updater:getState'),
    check: () => ipcRenderer.invoke('updater:check'),
    download: () => ipcRenderer.invoke('updater:download'),
    install: () => ipcRenderer.invoke('updater:install'),
    onState: (callback: (state: unknown) => void) => subscribe<[unknown]>('updater:state', callback)
  },
  getAppInfo: () => ipcRenderer.invoke('app:getInfo'),
  openExternal: (url: string) => ipcRenderer.invoke('app:openExternal', url),
  exportDiagnostics: (extra?: Record<string, unknown>) => ipcRenderer.invoke('diagnostics:export', extra)
}

contextBridge.exposeInMainWorld('chopchopDesktop', desktopApi)
