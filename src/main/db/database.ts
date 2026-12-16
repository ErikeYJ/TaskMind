import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export type AppDatabase = Database.Database
export const SCHEMA_VERSION = 5

const SCHEMA_V1 = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  client TEXT,
  notes TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  due_time TEXT,
  status TEXT NOT NULL CHECK (status IN ('todo','in_progress','suspended','done')),
  status_before_suspend TEXT,
  status_before_done TEXT,
  started_at TEXT,
  suspended_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_status_due ON tasks(status, due_date, due_time);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date, due_time);

CREATE TABLE IF NOT EXISTS screenshots (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  thumb_name TEXT,
  mime_type TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_screenshots_task ON screenshots(task_id);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_log (
  key TEXT PRIMARY KEY,
  fired_at TEXT NOT NULL
);
`

function migrate(db: AppDatabase): void {
  const version = db.pragma('user_version', { simple: true }) as number
  if (version < 1) {
    db.exec(SCHEMA_V1)
    db.pragma('user_version = 1')
  }

  if (version < 2) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL COLLATE NOCASE,
        color TEXT NOT NULL DEFAULT '#0d9488',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_name ON projects(name COLLATE NOCASE);
    `)

    const columns = db.prepare('PRAGMA table_info(tasks)').all() as Array<{ name: string }>
    if (!columns.some((column) => column.name === 'project_id')) {
      db.exec(`
        ALTER TABLE tasks
        ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE SET NULL;
      `)
    }
    db.exec(`CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);`)
    db.pragma('user_version = 2')
  }

  if (version < 3) {
    const columnInfo = db.prepare('PRAGMA table_info(projects)').all() as Array<{ name: string }>
    if (!columnInfo.some((column) => column.name === 'pinned')) {
      db.exec('ALTER TABLE projects ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;')
    }
    if (!columnInfo.some((column) => column.name === 'sort_order')) {
      db.exec('ALTER TABLE projects ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;')
    }
    if (!columnInfo.some((column) => column.name === 'archived_at')) {
      db.exec('ALTER TABLE projects ADD COLUMN archived_at TEXT;')
    }
    db.exec(
      'CREATE INDEX IF NOT EXISTS idx_projects_order ON projects(archived_at, pinned, sort_order);'
    )
    db.pragma('user_version = 3')
  }

  if (version < 4) {
    const taskColumns = db.prepare('PRAGMA table_info(tasks)').all() as Array<{ name: string }>
    if (!taskColumns.some((column) => column.name === 'repeat_rule')) {
      db.exec('ALTER TABLE tasks ADD COLUMN repeat_rule TEXT;')
    }
    if (!taskColumns.some((column) => column.name === 'repeat_next_task_id')) {
      db.exec('ALTER TABLE tasks ADD COLUMN repeat_next_task_id TEXT;')
    }
    if (!taskColumns.some((column) => column.name === 'snooze_until')) {
      db.exec('ALTER TABLE tasks ADD COLUMN snooze_until TEXT;')
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS task_activities (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        from_value TEXT,
        to_value TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_task_activities_task
        ON task_activities(task_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_task_activities_created
        ON task_activities(created_at);

      INSERT INTO task_activities (id, task_id, type, from_value, to_value, created_at)
        SELECT lower(hex(randomblob(16))), t.id, 'created', NULL, 'todo', t.created_at
        FROM tasks t
        WHERE NOT EXISTS (SELECT 1 FROM task_activities a WHERE a.task_id = t.id);

      INSERT INTO task_activities (id, task_id, type, from_value, to_value, created_at)
        SELECT lower(hex(randomblob(16))), t.id, 'started', 'todo', 'in_progress', t.started_at
        FROM tasks t
        WHERE t.started_at IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM task_activities a WHERE a.task_id = t.id AND a.type = 'started'
          );

      INSERT INTO task_activities (id, task_id, type, from_value, to_value, created_at)
        SELECT lower(hex(randomblob(16))), t.id, 'suspended', NULL, 'suspended', t.suspended_at
        FROM tasks t
        WHERE t.suspended_at IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM task_activities a WHERE a.task_id = t.id AND a.type = 'suspended'
          );

      INSERT INTO task_activities (id, task_id, type, from_value, to_value, created_at)
        SELECT lower(hex(randomblob(16))), t.id, 'completed', NULL, 'done', t.completed_at
        FROM tasks t
        WHERE t.completed_at IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM task_activities a WHERE a.task_id = t.id AND a.type = 'completed'
          );
    `)
    db.pragma('user_version = 4')
  }

  if (version < 5) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS task_checklist_items (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_task_checklist_task
        ON task_checklist_items(task_id, sort_order);
    `)
    db.pragma(`user_version = ${SCHEMA_VERSION}`)
  }
}

export function openDatabase(filePath: string): AppDatabase {
  mkdirSync(dirname(filePath), { recursive: true })
  const db = new Database(filePath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  migrate(db)
  return db
}
