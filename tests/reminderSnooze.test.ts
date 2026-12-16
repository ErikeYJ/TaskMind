import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { shownNotifications } = vi.hoisted(() => ({
  shownNotifications: [] as Array<{
    title: string
    body: string
    shown: boolean
    click: (() => void) | null
  }>
}))

vi.mock('electron', () => {
  class MockNotification {
    static isSupported(): boolean {
      return true
    }

    private readonly index: number
    private readonly handlers = new Map<string, () => void>()

    constructor(options: { title: string; body: string }) {
      this.index = shownNotifications.length
      shownNotifications.push({
        title: options.title,
        body: options.body,
        shown: false,
        click: null
      })
    }

    on(event: string, callback: () => void): void {
      this.handlers.set(event, callback)
    }

    show(): void {
      const entry = shownNotifications[this.index]
      entry.shown = true
      entry.click = this.handlers.get('click') ?? null
    }
  }
  return {
    Notification: MockNotification,
    app: { getAppPath: () => '', isPackaged: false }
  }
})

import { IPC } from '../src/shared/api'
import { openDatabase, type AppDatabase } from '../src/main/db/database'
import { ReminderService } from '../src/main/services/reminderService'
import { TaskService, type TaskMedia } from '../src/main/services/taskService'
import type { SettingsService } from '../src/main/services/settingsService'
import type { MainWindowManager } from '../src/main/windows/mainWindow'
import type { SavedImage } from '../src/main/services/mediaService'

const noMedia: TaskMedia = {
  async saveImage(_dataUrl: string): Promise<SavedImage> {
    throw new Error('not used')
  },
  async deleteFiles(_fileName: string, _thumbName: string | null): Promise<void> {
    // no-op
  }
}

let db: AppDatabase
let tasks: TaskService
let enabled = true
let showMock: ReturnType<typeof vi.fn>
let sendMock: ReturnType<typeof vi.fn>
let reminders: ReminderService

beforeEach(() => {
  shownNotifications.length = 0
  enabled = true
  db = openDatabase(':memory:')
  tasks = new TaskService(db, noMedia)
  showMock = vi.fn()
  sendMock = vi.fn()
  const settings = {
    getPublic: () => ({
      notifications: {
        enabled,
        dailySummary: false,
        dueTimeReminders: false,
        morningTime: '09:00'
      }
    })
  } as unknown as SettingsService
  const mainWindow = {
    show: showMock,
    send: sendMock
  } as unknown as MainWindowManager
  reminders = new ReminderService(settings, tasks, mainWindow, vi.fn())
})

afterEach(() => {
  reminders.stop()
  db.close()
})

function schedulePastSnooze(taskId: string): void {
  const past = new Date(Date.now() - 1000).toISOString()
  db.prepare('UPDATE tasks SET snooze_until = ? WHERE id = ?').run(past, taskId)
}

describe('reminder service snooze', () => {
  it('fires a snoozed notification, clears the snooze and does not repeat it', async () => {
    const task = await tasks.create({ title: '稍后提醒测试', client: '李姐' })
    schedulePastSnooze(task.id)

    await reminders.tick()

    expect(shownNotifications).toHaveLength(1)
    const notification = shownNotifications[0]
    expect(notification.shown).toBe(true)
    expect(notification.title).toBe('稍后提醒：稍后提醒测试')
    expect(notification.body).toContain('李姐')
    expect(tasks.get(task.id)?.snoozeUntil).toBeNull()
    expect(sendMock).not.toHaveBeenCalled()

    notification.click?.()
    expect(showMock).toHaveBeenCalledTimes(1)
    expect(sendMock).toHaveBeenCalledWith(IPC.events.navigateTask, task.id)

    await reminders.tick()
    expect(shownNotifications).toHaveLength(1)
  })

  it('waits until notifications are enabled before firing', async () => {
    const task = await tasks.create({ title: '通知关闭时提醒' })
    schedulePastSnooze(task.id)
    enabled = false

    await reminders.tick()
    expect(shownNotifications).toHaveLength(0)
    expect(tasks.get(task.id)?.snoozeUntil).toBeTruthy()

    enabled = true
    await reminders.tick()
    expect(shownNotifications).toHaveLength(1)
    expect(shownNotifications[0].title).toBe('稍后提醒：通知关闭时提醒')
  })
})
