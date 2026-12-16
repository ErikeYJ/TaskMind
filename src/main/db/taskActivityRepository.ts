import type { AppDatabase } from './database'
import type { TaskActivity, TaskActivityType } from '../../shared/types'

export interface TaskActivityRow {
  id: string
  task_id: string
  type: TaskActivityType
  from_value: string | null
  to_value: string | null
  created_at: string
}

export function mapTaskActivityRow(row: TaskActivityRow): TaskActivity {
  return {
    id: row.id,
    taskId: row.task_id,
    type: row.type,
    fromValue: row.from_value,
    toValue: row.to_value,
    createdAt: row.created_at
  }
}

export class TaskActivityRepository {
  constructor(private readonly db: AppDatabase) {}

  insert(row: TaskActivityRow): void {
    this.db
      .prepare(
        `INSERT INTO task_activities (id, task_id, type, from_value, to_value, created_at)
         VALUES (@id, @task_id, @type, @from_value, @to_value, @created_at)`
      )
      .run(row)
  }

  listByTask(taskId: string): TaskActivity[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM task_activities
         WHERE task_id = ?
         ORDER BY created_at ASC, rowid ASC`
      )
      .all(taskId) as TaskActivityRow[]
    return rows.map(mapTaskActivityRow)
  }

  listRowsByTask(taskId: string): TaskActivityRow[] {
    return this.db
      .prepare(
        `SELECT * FROM task_activities
         WHERE task_id = ?
         ORDER BY created_at ASC, rowid ASC`
      )
      .all(taskId) as TaskActivityRow[]
  }

  listRowsBetween(startIso: string, endIso: string): TaskActivityRow[] {
    return this.db
      .prepare(
        `SELECT * FROM task_activities
         WHERE created_at >= ? AND created_at < ?
         ORDER BY created_at ASC, rowid ASC`
      )
      .all(startIso, endIso) as TaskActivityRow[]
  }
}
