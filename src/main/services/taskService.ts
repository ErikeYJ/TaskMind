import { randomUUID } from 'node:crypto'
import type { AppDatabase } from '../db/database'
import {
  mapScreenshotRow,
  TaskRepository,
  type ScreenshotRow,
  type TaskRow
} from '../db/taskRepository'
import {
  mapTaskActivityRow,
  TaskActivityRepository,
  type TaskActivityRow
} from '../db/taskActivityRepository'
import { ChecklistRepository, type ChecklistRow } from '../db/checklistRepository'
import { getTodayString, isValidDateString, isValidTimeString } from '../../shared/date'
import { nextOccurrenceDate } from '../../shared/repeat'
import { snoozeUntil } from '../../shared/snooze'
import { nextStatusForAction } from '../../shared/status'
import type {
  BallTopTask,
  CreateTaskInput,
  RepeatRule,
  ScreenshotMeta,
  SnoozeOption,
  Task,
  TaskAction,
  TaskActivity,
  TaskActivityEntry,
  TaskActivityType,
  BatchTaskResult,
  ProjectSuggestion,
  SuggestProjectInput,
  TaskCounts,
  TaskView,
  UpdateChecklistItemInput,
  UpdateTaskInput
} from '../../shared/types'
import { MAX_SCREENSHOTS_PER_TASK } from '../../shared/constants'
import type { SavedImage } from './mediaService'

export interface TaskMedia {
  saveImage(dataUrl: string): Promise<SavedImage>
  deleteFiles(fileName: string, thumbName: string | null): Promise<void>
}

export interface DeletedTaskSnapshot {
  task: TaskRow
  screenshots: ScreenshotRow[]
  activities: TaskActivityRow[]
  checklist: ChecklistRow[]
}

function nowIso(): string {
  return new Date().toISOString()
}

function normalizeRepeatRule(value: RepeatRule | null | undefined): RepeatRule | null {
  if (value === undefined || value === null) return null
  if (value === 'daily' || value === 'weekly' || value === 'monthly') return value
  throw new Error('重复规则不正确')
}

function dueLabel(date: string | null, time: string | null): string | null {
  if (!date) return null
  return time ? `${date} ${time}` : date
}

const ACTION_ACTIVITY: Record<TaskAction, TaskActivityType> = {
  start: 'started',
  suspend: 'suspended',
  resume: 'resumed',
  complete: 'completed',
  restore: 'restored'
}

function normalizeDue(
  dueDate: string | null | undefined,
  dueTime: string | null | undefined
): { dueDate: string | null; dueTime: string | null } {
  const date = typeof dueDate === 'string' && dueDate.trim() ? dueDate.trim() : null
  let time = typeof dueTime === 'string' && dueTime.trim() ? dueTime.trim() : null
  if (date && !isValidDateString(date)) {
    throw new Error('截止日期格式不正确')
  }
  if (time && !isValidTimeString(time)) {
    throw new Error('截止时间格式不正确')
  }
  if (!date) time = null
  return { dueDate: date, dueTime: time }
}

function cleanTitle(title: string): string {
  const value = title.trim()
  if (!value) throw new Error('任务名称不能为空')
  return value
}

function cleanChecklistTitle(title: string): string {
  const value = title.trim()
  if (!value) throw new Error('子项内容不能为空')
  if (value.length > 200) throw new Error('子项内容最多 200 个字')
  return value
}

export class TaskService {
  private readonly repository: TaskRepository
  private readonly activityRepository: TaskActivityRepository
  private readonly checklistRepository: ChecklistRepository
  private readonly listeners = new Set<() => void>()

  constructor(
    private readonly db: AppDatabase,
    private readonly media: TaskMedia
  ) {
    this.repository = new TaskRepository(db)
    this.activityRepository = new TaskActivityRepository(db)
    this.checklistRepository = new ChecklistRepository(db)
  }

  private recordActivity(
    taskId: string,
    type: TaskActivityType,
    fromValue: string | null,
    toValue: string | null,
    createdAt: string
  ): void {
    this.activityRepository.insert({
      id: randomUUID(),
      task_id: taskId,
      type,
      from_value: fromValue,
      to_value: toValue,
      created_at: createdAt
    })
  }

  private projectName(projectId: string | null): string | null {
    if (!projectId) return null
    const row = this.db.prepare('SELECT name FROM projects WHERE id = ?').get(projectId) as
      | { name: string }
      | undefined
    return row?.name ?? null
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emitChanged(): void {
    for (const listener of this.listeners) {
      try {
        listener()
      } catch {
        // ignore listener errors
      }
    }
  }

  list(view: TaskView, projectId: string | null = null): Task[] {
    return this.repository.list(view, getTodayString(), projectId)
  }

  listAll(): Task[] {
    return this.repository.listAll()
  }

  counts(projectId: string | null = null): TaskCounts {
    return this.repository.counts(getTodayString(), projectId)
  }

  completedBetween(startIso: string, endIso: string): Task[] {
    const start = new Date(startIso)
    const end = new Date(endIso)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end) {
      throw new Error('时间范围无效')
    }
    return this.repository.listCompletedBetween(start.toISOString(), end.toISOString())
  }

  activities(taskId: string): TaskActivity[] {
    return this.activityRepository.listByTask(taskId)
  }

  activityBetween(startIso: string, endIso: string): TaskActivityEntry[] {
    const start = new Date(startIso)
    const end = new Date(endIso)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end) {
      throw new Error('时间范围无效')
    }
    const rows = this.activityRepository.listRowsBetween(
      start.toISOString(),
      end.toISOString()
    )
    if (rows.length === 0) return []
    const tasks = this.repository.getMany(rows.map((row) => row.task_id))
    const taskById = new Map(tasks.map((task) => [task.id, task]))
    const entries: TaskActivityEntry[] = []
    for (const row of rows) {
      const task = taskById.get(row.task_id)
      if (!task) continue
      entries.push({ activity: mapTaskActivityRow(row), task })
    }
    return entries
  }

  search(query: string): Task[] {
    const trimmed = query.trim()
    if (!trimmed) return []
    return this.repository.search(trimmed, 50)
  }

  suggestProject(input: SuggestProjectInput): ProjectSuggestion | null {
    const client = input.client?.trim() ?? ''
    if (client) {
      const row = this.db
        .prepare(
          `SELECT t.project_id AS projectId
           FROM tasks t
           INNER JOIN projects p ON p.id = t.project_id
           WHERE t.client = ? COLLATE NOCASE AND t.project_id IS NOT NULL AND p.archived_at IS NULL
           ORDER BY t.updated_at DESC
           LIMIT 1`
        )
        .get(client) as { projectId: string } | undefined
      if (row?.projectId) {
        return { projectId: row.projectId, reason: 'client' }
      }
    }

    const text = [input.client, input.title, input.content, input.notes]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .join(' ')
      .toLowerCase()
      .replace(/\s+/g, '')
    if (text.length < 2) return null

    const projects = this.db
      .prepare('SELECT id, name FROM projects WHERE archived_at IS NULL')
      .all() as Array<{ id: string; name: string }>
    let best: { id: string; score: number } | null = null
    for (const project of projects) {
      const name = project.name.toLowerCase().replace(/\s+/g, '')
      if (name.length < 2) continue
      let score = 0
      if (text.includes(name)) {
        score = 1000 + name.length
      } else if (name.length >= 4) {
        const grams = new Set<string>()
        for (let index = 0; index < name.length - 1; index += 1) {
          grams.add(name.slice(index, index + 2))
        }
        let matches = 0
        for (const gram of grams) {
          if (text.includes(gram)) matches += 1
        }
        if (matches >= 2 && matches / grams.size >= 0.4) {
          score = matches * 10 + name.length
        }
      }
      if (score > 0 && (!best || score > best.score)) {
        best = { id: project.id, score }
      }
    }

    return best ? { projectId: best.id, reason: 'content' } : null
  }

  private normalizeProjectId(projectId: string | null | undefined): string | null {
    const id = typeof projectId === 'string' && projectId.trim() ? projectId.trim() : null
    if (!id) return null
    const exists = this.db.prepare('SELECT 1 AS found FROM projects WHERE id = ?').get(id)
    if (!exists) throw new Error('项目不存在')
    return id
  }

  get(id: string): Task | null {
    return this.repository.get(id)
  }

  private async prepareCreate(
    input: CreateTaskInput,
    now: string
  ): Promise<{ row: TaskRow; savedImages: SavedImage[] }> {
    const title = cleanTitle(input.title)
    const due = normalizeDue(input.dueDate, input.dueTime)
    const screenshots = input.screenshots ?? []
    if (screenshots.length > MAX_SCREENSHOTS_PER_TASK) {
      throw new Error(`每个任务最多 ${MAX_SCREENSHOTS_PER_TASK} 张截图`)
    }
    const projectId = this.normalizeProjectId(input.projectId)
    const repeatRule = normalizeRepeatRule(input.repeatRule)

    const savedImages: SavedImage[] = []
    try {
      for (const screenshot of screenshots) {
        savedImages.push(await this.media.saveImage(screenshot.dataUrl))
      }
    } catch (error) {
      await this.cleanupImages(savedImages)
      throw error
    }

    const row: TaskRow = {
      id: randomUUID(),
      title,
      content: (input.content ?? '').trim(),
      client: input.client?.trim() || null,
      notes: (input.notes ?? '').trim(),
      project_id: projectId,
      due_date: due.dueDate,
      due_time: due.dueTime,
      repeat_rule: repeatRule,
      repeat_next_task_id: null,
      snooze_until: null,
      status: 'todo',
      status_before_suspend: null,
      status_before_done: null,
      started_at: null,
      suspended_at: null,
      completed_at: null,
      created_at: now,
      updated_at: now
    }
    return { row, savedImages }
  }

  private async cleanupImages(images: SavedImage[]): Promise<void> {
    await Promise.all(
      images.map((image) => this.media.deleteFiles(image.fileName, image.thumbName))
    )
  }

  private insertPrepared(
    prepared: { row: TaskRow; savedImages: SavedImage[] },
    now: string
  ): void {
    this.repository.insert(prepared.row)
    for (const image of prepared.savedImages) {
      const row: ScreenshotRow = {
        id: image.id,
        task_id: prepared.row.id,
        file_name: image.fileName,
        thumb_name: image.thumbName,
        mime_type: image.mimeType,
        width: image.width,
        height: image.height,
        created_at: now
      }
      this.repository.insertScreenshot(row)
    }
    this.recordActivity(prepared.row.id, 'created', null, 'todo', now)
  }

  async create(input: CreateTaskInput): Promise<Task> {
    const now = nowIso()
    const prepared = await this.prepareCreate(input, now)
    try {
      const insert = this.db.transaction(() => this.insertPrepared(prepared, now))
      insert()
      const task = this.repository.get(prepared.row.id)
      if (!task) throw new Error('创建任务失败')
      this.emitChanged()
      return task
    } catch (error) {
      await this.cleanupImages(prepared.savedImages)
      throw error
    }
  }

  async createMany(inputs: CreateTaskInput[]): Promise<Task[]> {
    if (!Array.isArray(inputs) || inputs.length === 0) {
      throw new Error('没有可创建的任务')
    }
    if (inputs.length > 20) {
      throw new Error('一次最多添加 20 个任务')
    }
    const now = nowIso()
    const preparedList: Array<{ row: TaskRow; savedImages: SavedImage[] }> = []
    try {
      for (const input of inputs) {
        preparedList.push(await this.prepareCreate(input, now))
      }
    } catch (error) {
      for (const prepared of preparedList) {
        await this.cleanupImages(prepared.savedImages)
      }
      throw error
    }

    try {
      const insert = this.db.transaction(() => {
        for (const prepared of preparedList) {
          this.insertPrepared(prepared, now)
        }
      })
      insert()
    } catch (error) {
      for (const prepared of preparedList) {
        await this.cleanupImages(prepared.savedImages)
      }
      throw error
    }

    const created = preparedList
      .map((prepared) => this.repository.get(prepared.row.id))
      .filter((task): task is Task => Boolean(task))
    if (created.length !== preparedList.length) throw new Error('创建任务失败')
    this.emitChanged()
    return created
  }

  update(id: string, patch: UpdateTaskInput): Task {
    const existing = this.repository.get(id)
    if (!existing) throw new Error('任务不存在')

    const now = nowIso()
    const fields: Parameters<TaskRepository['update']>[1] = { updated_at: now }

    if (patch.title !== undefined) fields.title = cleanTitle(patch.title)
    if (patch.content !== undefined) fields.content = patch.content.trim()
    if (patch.client !== undefined) fields.client = patch.client?.trim() || null
    if (patch.notes !== undefined) fields.notes = patch.notes.trim()
    if (patch.repeatRule !== undefined) {
      fields.repeat_rule = normalizeRepeatRule(patch.repeatRule)
    }
    if (patch.projectId !== undefined) {
      fields.project_id = this.normalizeProjectId(patch.projectId)
    }

    if (patch.dueDate !== undefined || patch.dueTime !== undefined) {
      const due = normalizeDue(
        patch.dueDate !== undefined ? patch.dueDate : existing.dueDate,
        patch.dueTime !== undefined ? patch.dueTime : existing.dueTime
      )
      fields.due_date = due.dueDate
      fields.due_time = due.dueTime
    }

    const run = this.db.transaction(() => {
      this.repository.update(id, fields)
      if (
        fields.project_id !== undefined &&
        fields.project_id !== existing.projectId
      ) {
        this.recordActivity(
          id,
          'project_changed',
          this.projectName(existing.projectId),
          this.projectName(fields.project_id),
          now
        )
      }
      if (fields.due_date !== undefined || fields.due_time !== undefined) {
        const fromDue = dueLabel(existing.dueDate, existing.dueTime)
        const toDue = dueLabel(fields.due_date ?? null, fields.due_time ?? null)
        if (fromDue !== toDue) {
          this.recordActivity(id, 'due_changed', fromDue, toDue, now)
        }
      }
    })
    run()

    const task = this.repository.get(id)
    if (!task) throw new Error('任务不存在')
    this.emitChanged()
    return task
  }

  private transitionFields(
    existing: Task,
    action: TaskAction,
    now: string
  ): Parameters<TaskRepository['update']>[1] | null {
    const next = nextStatusForAction(
      existing.status,
      action,
      existing.statusBeforeSuspend,
      existing.statusBeforeDone
    )
    if (!next) return null

    const fields: Parameters<TaskRepository['update']>[1] = {
      status: next,
      updated_at: now
    }

    if (action === 'start') {
      fields.started_at = existing.startedAt ?? now
    } else if (action === 'suspend') {
      fields.status_before_suspend = existing.status
      fields.suspended_at = now
      fields.snooze_until = null
    } else if (action === 'resume') {
      fields.status_before_suspend = null
      fields.suspended_at = null
    } else if (action === 'complete') {
      fields.status_before_done = existing.status
      fields.completed_at = now
      fields.snooze_until = null
    } else if (action === 'restore') {
      fields.status_before_done = null
      fields.completed_at = null
      if (next !== 'suspended') {
        fields.status_before_suspend = null
        fields.suspended_at = null
      }
    }
    return fields
  }

  private buildRepeatedTask(existing: Task, now: string): TaskRow {
    const rule = existing.repeatRule
    if (!rule) throw new Error('任务没有重复规则')
    const nextDueDate = nextOccurrenceDate(existing.dueDate, rule, new Date(now))
    return {
      id: randomUUID(),
      title: existing.title,
      content: existing.content,
      client: existing.client,
      notes: existing.notes,
      project_id: existing.projectId,
      due_date: nextDueDate,
      due_time: existing.dueTime,
      repeat_rule: rule,
      repeat_next_task_id: null,
      snooze_until: null,
      status: 'todo',
      status_before_suspend: null,
      status_before_done: null,
      started_at: null,
      suspended_at: null,
      completed_at: null,
      created_at: now,
      updated_at: now
    }
  }

  private applyTransition(existing: Task, action: TaskAction, now: string): boolean {
    const fields = this.transitionFields(existing, action, now)
    if (!fields) return false

    if (action === 'complete' && existing.repeatRule && !existing.repeatNextTaskId) {
      const nextRow = this.buildRepeatedTask(existing, now)
      fields.repeat_next_task_id = nextRow.id
      this.repository.insert(nextRow)
      this.recordActivity(nextRow.id, 'created', null, 'todo', now)
    }

    this.repository.update(existing.id, fields)
    this.recordActivity(
      existing.id,
      ACTION_ACTIVITY[action],
      existing.status,
      fields.status ?? existing.status,
      now
    )
    return true
  }

  transition(id: string, action: TaskAction): Task {
    const existing = this.repository.get(id)
    if (!existing) throw new Error('任务不存在')
    const now = nowIso()
    let applied = false
    const run = this.db.transaction(() => {
      applied = this.applyTransition(existing, action, now)
    })
    run()
    if (!applied) throw new Error('当前状态不能执行这个操作')
    const task = this.repository.get(id)
    if (!task) throw new Error('任务不存在')
    this.emitChanged()
    return task
  }

  batchTransition(ids: string[], action: TaskAction): BatchTaskResult {
    const now = nowIso()
    let updated = 0
    let skipped = 0
    const run = this.db.transaction(() => {
      for (const id of ids) {
        const existing = this.repository.get(id)
        if (!existing) {
          skipped += 1
          continue
        }
        if (!this.applyTransition(existing, action, now)) {
          skipped += 1
          continue
        }
        updated += 1
      }
    })
    run()
    if (updated > 0) this.emitChanged()
    return { updated, skipped }
  }

  batchSetProject(ids: string[], projectId: string | null): BatchTaskResult {
    const normalized = this.normalizeProjectId(projectId)
    const toName = this.projectName(normalized)
    const now = nowIso()
    let updated = 0
    let skipped = 0
    const run = this.db.transaction(() => {
      for (const id of ids) {
        const row = this.repository.getRow(id)
        if (!row) {
          skipped += 1
          continue
        }
        this.repository.update(id, {
          project_id: normalized,
          updated_at: now
        })
        if (row.project_id !== normalized) {
          this.recordActivity(
            id,
            'project_changed',
            this.projectName(row.project_id),
            toName,
            now
          )
        }
        updated += 1
      }
    })
    run()
    if (updated > 0) this.emitChanged()
    return { updated, skipped }
  }

  setSnooze(id: string, option: SnoozeOption | null): Task {
    const existing = this.repository.get(id)
    if (!existing) throw new Error('任务不存在')
    const now = nowIso()
    if (option === null) {
      this.repository.update(id, { snooze_until: null, updated_at: now })
    } else {
      if (existing.status !== 'todo' && existing.status !== 'in_progress') {
        throw new Error('只有未完成的任务可以设置稍后提醒')
      }
      const until = snoozeUntil(option).toISOString()
      this.repository.update(id, { snooze_until: until, updated_at: now })
      this.recordActivity(id, 'snoozed', existing.snoozeUntil, until, now)
    }
    const task = this.repository.get(id)
    if (!task) throw new Error('任务不存在')
    this.emitChanged()
    return task
  }

  clearSnooze(id: string): void {
    this.repository.clearSnooze(id)
    this.emitChanged()
  }

  addChecklistItem(taskId: string, title: string): Task {
    const task = this.repository.get(taskId)
    if (!task) throw new Error('任务不存在')
    const value = cleanChecklistTitle(title)
    const now = nowIso()
    const row: ChecklistRow = {
      id: randomUUID(),
      task_id: taskId,
      title: value,
      done: 0,
      sort_order: this.checklistRepository.maxSortOrder(taskId) + 1,
      created_at: now,
      updated_at: now
    }
    const run = this.db.transaction(() => {
      this.checklistRepository.insert(row)
      this.repository.update(taskId, { updated_at: now })
    })
    run()
    const updated = this.repository.get(taskId)
    if (!updated) throw new Error('任务不存在')
    this.emitChanged()
    return updated
  }

  updateChecklistItem(itemId: string, patch: UpdateChecklistItemInput): Task {
    const item = this.checklistRepository.getRow(itemId)
    if (!item) throw new Error('子项不存在')
    const now = nowIso()
    const fields: Partial<Pick<ChecklistRow, 'title' | 'done' | 'updated_at'>> = {
      updated_at: now
    }
    if (patch.title !== undefined) fields.title = cleanChecklistTitle(patch.title)
    if (typeof patch.done === 'boolean') fields.done = patch.done ? 1 : 0

    const run = this.db.transaction(() => {
      this.checklistRepository.update(itemId, fields)
      this.repository.update(item.task_id, { updated_at: now })
    })
    run()
    const task = this.repository.get(item.task_id)
    if (!task) throw new Error('任务不存在')
    this.emitChanged()
    return task
  }

  deleteChecklistItem(itemId: string): Task {
    const item = this.checklistRepository.getRow(itemId)
    if (!item) throw new Error('子项不存在')
    const now = nowIso()
    const run = this.db.transaction(() => {
      this.checklistRepository.delete(itemId)
      const remaining = this.checklistRepository.listRowsByTask(item.task_id)
      remaining.forEach((row, index) => {
        if (row.sort_order !== index) {
          this.checklistRepository.update(row.id, { sort_order: index })
        }
      })
      this.repository.update(item.task_id, { updated_at: now })
    })
    run()
    const task = this.repository.get(item.task_id)
    if (!task) throw new Error('任务不存在')
    this.emitChanged()
    return task
  }

  moveChecklistItem(itemId: string, direction: 'up' | 'down'): Task {
    const item = this.checklistRepository.getRow(itemId)
    if (!item) throw new Error('子项不存在')
    const rows = this.checklistRepository.listRowsByTask(item.task_id)
    const index = rows.findIndex((row) => row.id === itemId)
    const target = direction === 'up' ? index - 1 : index + 1
    if (index < 0 || target < 0 || target >= rows.length) {
      const task = this.repository.get(item.task_id)
      if (!task) throw new Error('任务不存在')
      return task
    }
    const reordered = [...rows]
    ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
    const now = nowIso()
    const run = this.db.transaction(() => {
      reordered.forEach((row, position) => {
        this.checklistRepository.update(row.id, { sort_order: position })
      })
      this.repository.update(item.task_id, { updated_at: now })
    })
    run()
    const task = this.repository.get(item.task_id)
    if (!task) throw new Error('任务不存在')
    this.emitChanged()
    return task
  }

  batchDeleteSnapshots(ids: string[]): DeletedTaskSnapshot[] {
    const snapshots: DeletedTaskSnapshot[] = []
    const run = this.db.transaction(() => {
      for (const id of ids) {
        const row = this.repository.getRow(id)
        if (!row) continue
        const screenshots = this.repository.listScreenshotsForTask(id)
        const activities = this.activityRepository.listRowsByTask(id)
        const checklist = this.checklistRepository.listRowsByTask(id)
        this.repository.delete(id)
        snapshots.push({ task: row, screenshots, activities, checklist })
      }
    })
    run()
    if (snapshots.length > 0) this.emitChanged()
    return snapshots
  }

  async delete(id: string): Promise<void> {
    const existing = this.repository.get(id)
    if (!existing) return
    const screenshotRows = this.repository.listScreenshotsForTask(id)
    this.repository.delete(id)
    await Promise.all(
      screenshotRows.map((row) => this.media.deleteFiles(row.file_name, row.thumb_name))
    )
    this.emitChanged()
  }

  deleteWithSnapshot(id: string): DeletedTaskSnapshot | null {
    const row = this.repository.getRow(id)
    if (!row) return null
    const screenshots = this.repository.listScreenshotsForTask(id)
    const activities = this.activityRepository.listRowsByTask(id)
    const checklist = this.checklistRepository.listRowsByTask(id)
    this.repository.delete(id)
    this.emitChanged()
    return { task: row, screenshots, activities, checklist }
  }

  restoreDeleted(snapshot: DeletedTaskSnapshot): Task {
    if (this.repository.getRow(snapshot.task.id)) {
      throw new Error('任务已经存在，无法撤销')
    }
    const projectId = snapshot.task.project_id
    const projectExists =
      projectId &&
      Boolean(this.db.prepare('SELECT 1 AS found FROM projects WHERE id = ?').get(projectId))
    const row: TaskRow = {
      ...snapshot.task,
      project_id: projectExists ? projectId : null
    }
    const restore = this.db.transaction(() => {
      this.repository.insert(row)
      for (const screenshot of snapshot.screenshots) {
        this.repository.insertScreenshot(screenshot)
      }
      for (const activity of snapshot.activities ?? []) {
        this.activityRepository.insert(activity)
      }
      for (const item of snapshot.checklist ?? []) {
        this.checklistRepository.insert(item)
      }
    })
    restore()
    const task = this.repository.get(row.id)
    if (!task) throw new Error('恢复任务失败')
    this.emitChanged()
    return task
  }

  async finalizeDeleted(snapshot: DeletedTaskSnapshot): Promise<void> {
    await Promise.all(
      snapshot.screenshots.map((row) => this.media.deleteFiles(row.file_name, row.thumb_name))
    )
  }

  async addScreenshot(taskId: string, dataUrl: string): Promise<ScreenshotMeta> {
    const existing = this.repository.get(taskId)
    if (!existing) throw new Error('任务不存在')
    if (existing.screenshots.length >= MAX_SCREENSHOTS_PER_TASK) {
      throw new Error(`每个任务最多 ${MAX_SCREENSHOTS_PER_TASK} 张截图`)
    }

    const saved = await this.media.saveImage(dataUrl)
    const now = nowIso()
    try {
      const inserted = this.repository.insertScreenshot({
        id: saved.id,
        task_id: taskId,
        file_name: saved.fileName,
        thumb_name: saved.thumbName,
        mime_type: saved.mimeType,
        width: saved.width,
        height: saved.height,
        created_at: now
      })
      this.repository.update(taskId, { updated_at: now })
      this.emitChanged()
      return inserted
    } catch (error) {
      await this.media.deleteFiles(saved.fileName, saved.thumbName)
      throw error
    }
  }

  async deleteScreenshot(id: string): Promise<void> {
    const row = this.repository.getScreenshot(id)
    if (!row) return
    this.repository.deleteScreenshot(id)
    this.repository.update(row.task_id, { updated_at: nowIso() })
    await this.media.deleteFiles(row.file_name, row.thumb_name)
    this.emitChanged()
  }

  getBallTop(): BallTopTask[] {
    return this.repository.listBallTop(3).map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      dueDate: row.due_date,
      dueTime: row.due_time
    }))
  }

  getScreenshotRow(id: string): ScreenshotRow | null {
    return this.repository.getScreenshot(id)
  }

  getRepository(): TaskRepository {
    return this.repository
  }
}

export { mapScreenshotRow }
