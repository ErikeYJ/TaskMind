import type { AppDatabase } from './database'
import type { ChecklistItem } from '../../shared/types'

export interface ChecklistRow {
  id: string
  task_id: string
  title: string
  done: number
  sort_order: number
  created_at: string
  updated_at: string
}

export function mapChecklistRow(row: ChecklistRow): ChecklistItem {
  return {
    id: row.id,
    taskId: row.task_id,
    title: row.title,
    done: Boolean(row.done),
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export class ChecklistRepository {
  constructor(private readonly db: AppDatabase) {}

  listByTask(taskId: string): ChecklistItem[] {
    return this.listRowsByTask(taskId).map(mapChecklistRow)
  }

  listRowsByTask(taskId: string): ChecklistRow[] {
    return this.db
      .prepare(
        `SELECT * FROM task_checklist_items
         WHERE task_id = ?
         ORDER BY sort_order ASC, created_at ASC, rowid ASC`
      )
      .all(taskId) as ChecklistRow[]
  }

  listForTasks(taskIds: string[]): ChecklistItem[] {
    if (taskIds.length === 0) return []
    const placeholders = taskIds.map(() => '?').join(',')
    const rows = this.db
      .prepare(
        `SELECT * FROM task_checklist_items
         WHERE task_id IN (${placeholders})
         ORDER BY sort_order ASC, created_at ASC, rowid ASC`
      )
      .all(...taskIds) as ChecklistRow[]
    return rows.map(mapChecklistRow)
  }

  getRow(id: string): ChecklistRow | null {
    return (
      (this.db.prepare('SELECT * FROM task_checklist_items WHERE id = ?').get(id) as
        | ChecklistRow
        | undefined) ?? null
    )
  }

  maxSortOrder(taskId: string): number {
    const row = this.db
      .prepare(
        'SELECT COALESCE(MAX(sort_order), -1) AS value FROM task_checklist_items WHERE task_id = ?'
      )
      .get(taskId) as { value: number }
    return Number(row?.value ?? -1)
  }

  insert(row: ChecklistRow): void {
    this.db
      .prepare(
        `INSERT INTO task_checklist_items (
          id, task_id, title, done, sort_order, created_at, updated_at
        ) VALUES (
          @id, @task_id, @title, @done, @sort_order, @created_at, @updated_at
        )`
      )
      .run(row)
  }

  update(
    id: string,
    fields: Partial<Pick<ChecklistRow, 'title' | 'done' | 'sort_order' | 'updated_at'>>
  ): void {
    const entries = Object.entries(fields)
    if (entries.length === 0) return
    const setters = entries.map(([key]) => `${key} = @${key}`).join(', ')
    this.db
      .prepare(`UPDATE task_checklist_items SET ${setters} WHERE id = @id`)
      .run({ ...Object.fromEntries(entries), id })
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM task_checklist_items WHERE id = ?').run(id)
  }
}
