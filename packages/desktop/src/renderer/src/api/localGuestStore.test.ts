import { beforeEach, describe, expect, it } from 'vitest'
import { installBrowserGlobals } from './testEnv'
import { LocalGuestTaskStore } from './localGuestStore'

beforeEach(() => {
  installBrowserGlobals()
})

describe('LocalGuestTaskStore', () => {
  it('seeds welcome group, default project, and 3 sample tasks on first open', () => {
    const store = new LocalGuestTaskStore()
    expect(store.groups()).toHaveLength(1)
    expect(store.projects()).toHaveLength(1)
    expect(store.list().open).toHaveLength(3)
    expect(store.hasUserCreatedData()).toBe(false)
  })

  it('supports task CRUD, recurrence rollover on complete, and trash restore', () => {
    const store = new LocalGuestTaskStore()
    const due = new Date(2026, 11, 21, 9, 0, 0).getTime()
    const created = store.create({
      title: '每日晨跑',
      dueAt: due,
      recurrence: 'daily',
      priority: 'high'
    })
    expect(store.hasUserCreatedData()).toBe(true)

    const completed = store.complete(created.id)
    expect(completed.status).toBe('done')
    // Next daily occurrence was spawned automatically
    const openTitles = store.list().open.map(t => t.title)
    expect(openTitles).toContain('每日晨跑')

    const nextOccurrence = store.list().open.find(t => t.title === '每日晨跑')!
    store.remove(nextOccurrence.id)
    expect(store.trash()).toHaveLength(1)
    store.restoreTrash(store.trash()[0].id)
    expect(store.trash()).toHaveLength(0)
    expect(store.list().open.some(t => t.id === nextOccurrence.id)).toBe(true)
  })

  it('exports and restores local backups cleanly', () => {
    const store = new LocalGuestTaskStore()
    const project = store.createProject('工作')
    store.create({ title: '发布商店版', projectId: project.id })

    const raw = store.buildBackupJson({ preferences: '{}', layoutOrder: '{}', selection: 'today' })
    store.clear()
    expect(store.hasUserCreatedData()).toBe(false)

    const preview = store.registerBackupPreview(raw)
    expect(preview.taskCount).toBe(4)
    expect(preview.projectCount).toBe(2)

    store.restoreFromBackupToken(preview.token)
    expect(store.list().open.some(t => t.title === '发布商店版')).toBe(true)
    expect(store.getMigrationSnapshot().tasks.map(t => t.title)).toEqual(['发布商店版'])
  })
})
