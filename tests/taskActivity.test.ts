import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type AppDatabase } from '../src/main/db/database'
import { ProjectService } from '../src/main/services/projectService'
import { TaskService, type TaskMedia } from '../src/main/services/taskService'
import { UndoService } from '../src/main/services/undoService'
import type { SavedImage } from '../src/main/services/mediaService'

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

describe('task activity log', () => {
  it('records creation, status transitions, project and due changes in order', async () => {
    const first = projects.create({ name: '活动项目 A', color: '#0d9488' })
    const second = projects.create({ name: '活动项目 B', color: '#2563eb' })
    const task = await tasks.create({
      title: '活动记录测试',
      projectId: first.id,
      dueDate: '2099-01-01',
      dueTime: '09:00'
    })

    expect(tasks.activities(task.id).map((item) => item.type)).toEqual(['created'])

    tasks.transition(task.id, 'start')
    tasks.transition(task.id, 'suspend')
    tasks.transition(task.id, 'resume')
    tasks.transition(task.id, 'complete')
    tasks.update(task.id, { projectId: second.id, dueDate: '2099-01-02' })
    tasks.update(task.id, { dueDate: '2099-01-03', dueTime: null })

    const activities = tasks.activities(task.id)
    expect(activities.map((item) => item.type)).toEqual([
      'created',
      'started',
      'suspended',
      'resumed',
      'completed',
      'project_changed',
      'due_changed',
      'due_changed'
    ])

    const projectChange = activities.find((item) => item.type === 'project_changed')
    expect(projectChange?.fromValue).toBe('活动项目 A')
    expect(projectChange?.toValue).toBe('活动项目 B')

    const dueChanges = activities.filter((item) => item.type === 'due_changed')
    expect(dueChanges[0].fromValue).toBe('2099-01-01 09:00')
    expect(dueChanges[0].toValue).toBe('2099-01-02 09:00')
    expect(dueChanges[1].fromValue).toBe('2099-01-02 09:00')
    expect(dueChanges[1].toValue).toBe('2099-01-03')
  })

  it('records batch transitions and batch project changes', async () => {
    const project = projects.create({ name: '批量活动项目', color: '#0d9488' })
    const first = await tasks.create({ title: '批量活动 1' })
    const second = await tasks.create({ title: '批量活动 2' })

    tasks.batchSetProject([first.id, second.id], project.id)
    tasks.batchTransition([first.id, second.id], 'complete')

    for (const id of [first.id, second.id]) {
      const types = tasks.activities(id).map((item) => item.type)
      expect(types).toEqual(['created', 'project_changed', 'completed'])
    }
    const projectEvent = tasks
      .activities(first.id)
      .find((item) => item.type === 'project_changed')
    expect(projectEvent?.fromValue).toBeNull()
    expect(projectEvent?.toValue).toBe('批量活动项目')
  })

  it('returns activities with task data inside a time range', async () => {
    const task = await tasks.create({ title: '范围查询任务' })
    tasks.transition(task.id, 'start')

    const start = new Date(Date.now() - 60_000).toISOString()
    const end = new Date(Date.now() + 60_000).toISOString()
    const entries = tasks.activityBetween(start, end)
    expect(entries.map((entry) => entry.activity.type)).toEqual(['created', 'started'])
    expect(entries.every((entry) => entry.task.id === task.id)).toBe(true)

    const futureStart = new Date(Date.now() + 60_000).toISOString()
    const futureEnd = new Date(Date.now() + 120_000).toISOString()
    expect(tasks.activityBetween(futureStart, futureEnd)).toEqual([])
    expect(() => tasks.activityBetween(end, start)).toThrow('时间范围无效')
  })

  it('keeps activities when a task is deleted and undone', async () => {
    const task = await tasks.create({ title: '撤销活动任务' })
    tasks.transition(task.id, 'start')
    const before = tasks.activities(task.id).map((item) => item.type)
    expect(before).toEqual(['created', 'started'])

    const undo = new UndoService(tasks, projects)
    const deleted = undo.deleteTask(task.id)
    expect(tasks.activities(task.id)).toEqual([])

    const restored = undo.undo(deleted.undoToken!)
    expect(restored.ok).toBe(true)
    expect(tasks.activities(task.id).map((item) => item.type)).toEqual(before)
  })
})
