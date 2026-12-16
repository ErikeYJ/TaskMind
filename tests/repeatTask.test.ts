import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type AppDatabase } from '../src/main/db/database'
import { ProjectService } from '../src/main/services/projectService'
import { TaskService, type TaskMedia } from '../src/main/services/taskService'
import { UndoService } from '../src/main/services/undoService'
import type { SavedImage } from '../src/main/services/mediaService'
import { nextOccurrenceDate } from '../src/shared/repeat'
import { snoozeUntil } from '../src/shared/snooze'
import { toDateString, toTimeString } from '../src/shared/date'

class StubMedia implements TaskMedia {
  async saveImage(_dataUrl: string): Promise<SavedImage> {
    const id = randomUUID()
    return {
      id,
      fileName: `${id}.png`,
      thumbName: `${id}.thumb.jpg`,
      mimeType: 'image/png',
      width: 800,
      height: 600
    }
  }

  async deleteFiles(_fileName: string, _thumbName: string | null): Promise<void> {
    // no-op
  }
}

let db: AppDatabase
let tasks: TaskService
let projects: ProjectService

beforeEach(() => {
  db = openDatabase(':memory:')
  tasks = new TaskService(db, new StubMedia())
  projects = new ProjectService(db)
})

afterEach(() => {
  db.close()
})

describe('repeat rules', () => {
  it('computes next occurrence from the later of due date and completion date', () => {
    const completed = new Date(2026, 11, 16, 10, 0)
    expect(nextOccurrenceDate('2026-12-18', 'daily', completed)).toBe('2026-12-19')
    expect(nextOccurrenceDate('2026-12-01', 'weekly', completed)).toBe('2026-12-23')
    expect(nextOccurrenceDate('2026-12-20', 'weekly', completed)).toBe('2026-12-27')
    expect(
      nextOccurrenceDate('2026-01-31', 'monthly', new Date(2026, 0, 31, 9, 0))
    ).toBe('2026-02-28')
    expect(nextOccurrenceDate(null, 'daily', completed)).toBe('2026-12-17')
  })

  it('generates exactly one next task when completing a repeating task', async () => {
    const project = projects.create({ name: '重复项目', color: '#0d9488' })
    const task = await tasks.create({
      title: '每日巡检',
      client: '李姐',
      projectId: project.id,
      dueDate: '2099-01-01',
      dueTime: '09:30',
      repeatRule: 'daily',
      screenshots: [{ dataUrl: 'data:image/png;base64,AAAA' }]
    })
    expect(task.repeatRule).toBe('daily')
    expect(task.repeatNextTaskId).toBeNull()

    const completed = tasks.transition(task.id, 'complete')
    expect(completed.repeatNextTaskId).toBeTruthy()
    const next = tasks.get(completed.repeatNextTaskId!)
    expect(next?.status).toBe('todo')
    expect(next?.title).toBe('每日巡检')
    expect(next?.client).toBe('李姐')
    expect(next?.projectId).toBe(project.id)
    expect(next?.dueDate).toBe('2099-01-02')
    expect(next?.dueTime).toBe('09:30')
    expect(next?.repeatRule).toBe('daily')
    expect(next?.repeatNextTaskId).toBeNull()
    expect(next?.screenshots).toEqual([])

    const allWithTitle = tasks.list('all_open').filter((item) => item.title === '每日巡检')
    expect(allWithTitle).toHaveLength(1)

    tasks.transition(task.id, 'restore')
    tasks.transition(task.id, 'complete')
    const allWithTitleAfterRestore = tasks
      .list('all_open')
      .filter((item) => item.title === '每日巡检')
    expect(allWithTitleAfterRestore).toHaveLength(1)
    expect(allWithTitleAfterRestore[0].id).toBe(next?.id)
  })

  it('does not spawn a ghost task after the generated task is deleted', async () => {
    const task = await tasks.create({
      title: '重复任务删除测试',
      dueDate: '2099-01-01',
      repeatRule: 'weekly'
    })
    const completed = tasks.transition(task.id, 'complete')
    const nextId = completed.repeatNextTaskId!
    const undo = new UndoService(tasks, projects)
    const deleted = undo.deleteTask(nextId)
    expect(deleted.ok).toBe(true)

    tasks.transition(task.id, 'restore')
    tasks.transition(task.id, 'complete')

    const nextAfter = tasks.get(nextId)
    expect(nextAfter).toBeNull()
    expect(
      tasks
        .list('all_open')
        .filter((item) => item.title === '重复任务删除测试')
    ).toHaveLength(0)
  })

  it('generates next tasks in batch completion and uses edited fields', async () => {
    const first = await tasks.create({
      title: '批量重复 1',
      dueDate: '2099-01-01',
      repeatRule: 'monthly'
    })
    const second = await tasks.create({
      title: '批量重复 2',
      dueDate: '2099-01-01',
      repeatRule: 'weekly'
    })
    await tasks.update(first.id, { title: '改过的批量重复 1' })

    expect(tasks.batchTransition([first.id, second.id], 'complete')).toEqual({
      updated: 2,
      skipped: 0
    })
    const updatedFirst = tasks.get(first.id)
    const nextFirst = tasks.get(updatedFirst!.repeatNextTaskId!)
    expect(nextFirst?.title).toBe('改过的批量重复 1')
    expect(nextFirst?.dueDate).toBe('2099-02-01')

    const updatedSecond = tasks.get(second.id)
    const nextSecond = tasks.get(updatedSecond!.repeatNextTaskId!)
    expect(nextSecond?.dueDate).toBe('2099-01-08')
  })

  it('does not generate a task when the repeating task is deleted before completion', async () => {
    const task = await tasks.create({
      title: '未完成就删除',
      repeatRule: 'daily'
    })
    await tasks.delete(task.id)
    expect(tasks.list('all_open').filter((item) => item.title === '未完成就删除')).toEqual([])
  })
})

describe('snooze reminders', () => {
  it('calculates 10 minutes, 1 hour and tomorrow 09:00', () => {
    const now = new Date(2026, 11, 16, 15, 30, 0)
    expect(toTimeString(snoozeUntil('10m', now))).toBe('15:40')
    expect(toTimeString(snoozeUntil('1h', now))).toBe('16:30')
    const tomorrow = snoozeUntil('tomorrow', now)
    expect(toDateString(tomorrow)).toBe('2026-12-17')
    expect(toTimeString(tomorrow)).toBe('09:00')
  })

  it('stores snooze time, logs activity and lists due snoozes', async () => {
    const task = await tasks.create({ title: '稍后提醒任务' })
    const updated = tasks.setSnooze(task.id, '1h')
    expect(updated.snoozeUntil).toBeTruthy()
    expect(new Date(updated.snoozeUntil!).getTime()).toBeGreaterThan(Date.now())
    expect(tasks.activities(task.id).map((item) => item.type)).toEqual(['created', 'snoozed'])

    const repository = tasks.getRepository()
    expect(repository.listDueSnoozes(new Date().toISOString())).toEqual([])

    const past = new Date(Date.now() - 1000).toISOString()
    db.prepare('UPDATE tasks SET snooze_until = ? WHERE id = ?').run(past, task.id)
    expect(repository.listDueSnoozes(new Date().toISOString()).map((row) => row.id)).toEqual([
      task.id
    ])

    const cleared = tasks.setSnooze(task.id, null)
    expect(cleared.snoozeUntil).toBeNull()
    expect(repository.listDueSnoozes(new Date().toISOString())).toEqual([])
  })

  it('rejects snoozing suspended or completed tasks', async () => {
    const task = await tasks.create({ title: '状态限制' })
    tasks.transition(task.id, 'suspend')
    expect(() => tasks.setSnooze(task.id, '10m')).toThrow('只有未完成的任务可以设置稍后提醒')
    tasks.transition(task.id, 'resume')
    tasks.transition(task.id, 'complete')
    expect(() => tasks.setSnooze(task.id, '10m')).toThrow('只有未完成的任务可以设置稍后提醒')
  })
})
