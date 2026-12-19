import { contextBridge, ipcRenderer } from 'electron'

const desktopApi = {
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (patch: Record<string, unknown>) => ipcRenderer.invoke('config:set', patch),
  openLogin: () => ipcRenderer.invoke('auth:openLogin'),
  onAuthCode: (callback: (code: string) => void) => {
    const handler = (_event: unknown, code: string) => callback(code)
    ipcRenderer.on('auth:code', handler)
    return () => ipcRenderer.removeListener('auth:code', handler)
  },
  onFocusTask: (callback: (taskId: string) => void) => {
    const handler = (_event: unknown, taskId: string) => callback(taskId)
    ipcRenderer.on('desktop:focus-task', handler)
    return () => ipcRenderer.removeListener('desktop:focus-task', handler)
  },
  onOpenReminders: (callback: () => void) => {
    const handler = () => callback()
    ipcRenderer.on('desktop:open-reminders', handler)
    return () => ipcRenderer.removeListener('desktop:open-reminders', handler)
  },
  onNewTask: (callback: () => void) => {
    const handler = () => callback()
    ipcRenderer.on('desktop:new-task', handler)
    return () => ipcRenderer.removeListener('desktop:new-task', handler)
  },
  setActiveReminderCount: (count: number) => {
    ipcRenderer.send('reminders:setActiveCount', count)
  },
  notifyReminder: (payload: { title: string; body: string; taskId?: string }) => {
    ipcRenderer.send('reminders:notify', payload)
  },
  saveBackupFile: (content: string) => ipcRenderer.invoke('backup:saveFile', content),
  openBackupFile: () => ipcRenderer.invoke('backup:openFile'),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:toggleMaximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  isWindowMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  onWindowMaximizedChanged: (callback: (maximized: boolean) => void) => {
    const handler = (_event: unknown, maximized: boolean) => callback(maximized)
    ipcRenderer.on('window:maximized-changed', handler)
    return () => ipcRenderer.removeListener('window:maximized-changed', handler)
  },
  updater: {
    getState: () => ipcRenderer.invoke('updater:getState'),
    check: () => ipcRenderer.invoke('updater:check'),
    download: () => ipcRenderer.invoke('updater:download'),
    install: () => ipcRenderer.invoke('updater:install'),
    onState: (callback: (state: unknown) => void) => {
      const handler = (_event: unknown, state: unknown) => callback(state)
      ipcRenderer.on('updater:state', handler)
      return () => ipcRenderer.removeListener('updater:state', handler)
    }
  }
}

contextBridge.exposeInMainWorld('chopchopDesktop', desktopApi)
