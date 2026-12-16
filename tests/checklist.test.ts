import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

describe('task checklist', () => {
  it('adds, toggles, edits, reorders and deletes checklist items', async () => {
    const task = await tasks.create({ title: '清单任务' })
    let updated = tasks.addChecklistItem(task.id, '联系客户')
    const firstId = updated.checklist[0].id
    updated = tasks.addChecklistItem(task.id, '备料')
    const secondId = updated.checklist[1].id
    updated = tasks.addChecklistItem(task.id, '上门安装')
    const thirdId = updated.checklist[2].id

    expect(updated.checklist.map((item) => item.title)).toEqual([
      '联系客户',
      '备料',
      '上门安装'
    ])
    expect(updated.checklist.map((item) => item.sortOrder)).toEqual([0, 1, 2])
    expect(updated.checklist.every((item) => !item.done)).toBe(true)

    updated = tasks.updateChecklistItem(firstId, { done: true, title: '联系客户确认时间' })
    expect(updated.checklist[0].title).toBe('联系客户确认时间')
    expect(updated.checklist[0].done).toBe(true)

    updated = tasks.moveChecklistItem(thirdId, 'up')
    expect(updated.checklist.map((item) => item.id)).toEqual([
      firstId,
      thirdId,
      secondId
    ])
    updated = tasks.moveChecklistItem(firstId, 'up')
    expect(updated.checklist.map((item) => item.id)).toEqual([
      firstId,
      thirdId,
      secondId
    ])

    updated = tasks.deleteChecklistItem(thirdId)
    expect(updated.checklist.map((item) => item.id)).toEqual([firstId, secondId])
    expect(updated.checklist.map((item) => item.sortOrder)).toEqual([0, 1])

    expect(tasks.get(task.id)?.checklist.map((item) => item.title)).toEqual([
      '联系客户确认时间',
      '备料'
    ])
  })

  it('rejects empty titles and missing items', async () => {
    const task = await tasks.create({ title: '校验任务' })
    expect(() => tasks.addChecklistItem(task.id, '   ')).toThrow('子项内容不能为空')
    expect(() => tasks.updateChecklistItem('missing', { done: true })).toThrow('子项不存在')
    expect(() => tasks.deleteChecklistItem('missing')).toThrow('子项不存在')
    expect(() => tasks.moveChecklistItem('missing', 'up')).toThrow('子项不存在')

    const updated = tasks.addChecklistItem(task.id, '正常子项')
    expect(() =>
      tasks.updateChecklistItem(updated.checklist[0].id, { title: '' })
    ).toThrow('子项内容不能为空')
  })

  it('deletes checklist items with the task and restores them on undo', async () => {
    const task = await tasks.create({ title: '撤销清单任务' })
    let updated = tasks.addChecklistItem(task.id, '第一步')
    tasks.addChecklistItem(task.id, '第二步')
    updated = tasks.updateChecklistItem(updated.checklist[0].id, { done: true })
    const before = updated.checklist.map((item) => ({
      id: item.id,
      title: item.title,
      done: item.done,
      sortOrder: item.sortOrder
    }))

    const undo = new UndoService(tasks, projects)
    const deleted = undo.deleteTask(task.id)
    expect(tasks.get(task.id)).toBeNull()

    const restored = undo.undo(deleted.undoToken!)
    expect(restored.ok).toBe(true)
    const after = tasks.get(task.id)?.checklist.map((item) => ({
      id: item.id,
      title: item.title,
      done: item.done,
      sortOrder: item.sortOrder
    }))
    expect(after).toEqual(before)
  })

  it('restores checklist items after a batch delete undo', async () => {
    const first = await tasks.create({ title: '批量撤销 1' })
    const second = await tasks.create({ title: '批量撤销 2' })
    tasks.addChecklistItem(first.id, '第一项')
    tasks.addChecklistItem(second.id, '第二项')
    const undo = new UndoService(tasks, projects)
    const deleted = undo.deleteTasks([first.id, second.id])
    expect(deleted.deleted).toBe(2)
    expect(deleted.undoTokens).toHaveLength(2)
    for (const token of deleted.undoTokens) {
      expect(undo.undo(token).ok).toBe(true)
    }
    expect(tasks.get(first.id)?.checklist.map((item) => item.title)).toEqual(['第一项'])
    expect(tasks.get(second.id)?.checklist.map((item) => item.title)).toEqual(['第二项'])
  })

  it('persists checklist order and done state across database reopen', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'taskmind-checklist-'))
    try {
      const file = join(dir, 'taskmind.db')
      let fileDb = openDatabase(file)
      let service = new TaskService(fileDb, new StubMedia())
      const task = await service.create({ title: '持久化清单' })
      service.addChecklistItem(task.id, '第一项')
      const withSecond = service.addChecklistItem(task.id, '第二项')
      service.updateChecklistItem(withSecond.checklist[0].id, { done: true })
      service.moveChecklistItem(withSecond.checklist[1].id, 'up')
      fileDb.close()

      fileDb = openDatabase(file)
      service = new TaskService(fileDb, new StubMedia())
      const loaded = service.get(task.id)
      expect(loaded?.checklist.map((item) => item.title)).toEqual(['第二项', '第一项'])
      expect(loaded?.checklist.map((item) => item.done)).toEqual([false, true])
      fileDb.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
