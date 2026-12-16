import type { BallDockEdge } from './settings'

export type TaskStatus = 'todo' | 'in_progress' | 'suspended' | 'done'

export type TaskView = 'today' | 'all_open' | 'in_progress' | 'completed' | 'suspended'

export type TaskAction = 'start' | 'suspend' | 'resume' | 'complete' | 'restore'

export type RepeatRule = 'daily' | 'weekly' | 'monthly'

export type SnoozeOption = '10m' | '1h' | 'tomorrow'

export type TaskActivityType =
  | 'created'
  | 'started'
  | 'suspended'
  | 'resumed'
  | 'completed'
  | 'restored'
  | 'project_changed'
  | 'due_changed'
  | 'snoozed'

export interface TaskActivity {
  id: string
  taskId: string
  type: TaskActivityType
  fromValue: string | null
  toValue: string | null
  createdAt: string
}

export interface TaskActivityEntry {
  activity: TaskActivity
  task: Task
}

export interface ScreenshotMeta {
  id: string
  taskId: string
  fileName: string
  thumbName: string | null
  mimeType: string
  width: number | null
  height: number | null
  createdAt: string
  url: string
  thumbUrl: string
}

export interface Project {
  id: string
  name: string
  color: string
  pinned: boolean
  sortOrder: number
  archivedAt: string | null
  openTaskCount: number
  totalTaskCount: number
  createdAt: string
  updatedAt: string
}

export interface ProjectSuggestion {
  projectId: string
  reason: 'client' | 'content'
}

export interface SuggestProjectInput {
  client?: string | null
  title?: string
  content?: string
  notes?: string
}

export interface CreateProjectInput {
  name: string
  color: string
}

export interface UpdateProjectInput {
  name?: string
  color?: string
  pinned?: boolean
}

export interface ChecklistItem {
  id: string
  taskId: string
  title: string
  done: boolean
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface UpdateChecklistItemInput {
  title?: string
  done?: boolean
}

export interface Task {
  id: string
  title: string
  content: string
  client: string | null
  notes: string
  projectId: string | null
  dueDate: string | null
  dueTime: string | null
  repeatRule: RepeatRule | null
  repeatNextTaskId: string | null
  snoozeUntil: string | null
  status: TaskStatus
  statusBeforeSuspend: TaskStatus | null
  statusBeforeDone: TaskStatus | null
  startedAt: string | null
  suspendedAt: string | null
  completedAt: string | null
  createdAt: string
  updatedAt: string
  screenshots: ScreenshotMeta[]
  checklist: ChecklistItem[]
}

export interface ScreenshotInput {
  dataUrl: string
  fileName?: string
}

export interface CreateTaskInput {
  title: string
  content?: string
  client?: string | null
  notes?: string
  projectId?: string | null
  dueDate?: string | null
  dueTime?: string | null
  repeatRule?: RepeatRule | null
  screenshots?: ScreenshotInput[]
}

export interface UpdateTaskInput {
  title?: string
  content?: string
  client?: string | null
  notes?: string
  projectId?: string | null
  dueDate?: string | null
  dueTime?: string | null
  repeatRule?: RepeatRule | null
}

export interface TaskCounts {
  today: number
  all_open: number
  in_progress: number
  completed: number
  suspended: number
}

export interface AiTaskExtraction {
  title: string
  content: string
  client: string | null
  dueDate: string | null
  dueTime: string | null
  notes: string
  confidence: number | null
}

export interface AiExtractionError {
  code: 'NO_KEY' | 'NO_TASK' | 'BAD_RESPONSE' | 'NETWORK' | 'HTTP' | 'UNKNOWN'
  message: string
}

export type AiExtractionResult =
  | { ok: true; tasks: AiTaskExtraction[] }
  | { ok: false; error: AiExtractionError }

export interface AiConnectionResult {
  ok: boolean
  message: string
  latencyMs: number | null
}

export interface BallTopTask {
  id: string
  title: string
  status: TaskStatus
  dueDate: string | null
  dueTime: string | null
}

export interface BallLayout {
  expanded: boolean
  windowWidth: number
  windowHeight: number
  ballX: number
  ballY: number
  ballSize: number
  docked: boolean
  dockEdge: BallDockEdge
}

export interface AppInfo {
  name: string
  version: string
  electronVersion: string
  dataDir: string
  platform: string
  packaged: boolean
}

export interface BackupResult {
  ok: boolean
  path?: string
  message: string
}

export interface DeleteUndoResult {
  ok: boolean
  undoToken?: string
  message?: string
}

export interface UndoResult {
  ok: boolean
  message: string
}

export interface BatchTaskResult {
  updated: number
  skipped: number
}

export interface BatchDeleteResult {
  deleted: number
  undoTokens: string[]
}

export interface UpdateCheckResult {
  ok: boolean
  message: string
  currentVersion: string
  latestVersion?: string
  updateAvailable?: boolean
  releaseName?: string
  releaseUrl?: string
  notes?: string
  publishedAt?: string
}

export interface UpdateOpenResult {
  ok: boolean
  message: string
}

export interface UpdateDownloadResult {
  ok: boolean
  message: string
  readyToInstall?: boolean
  fallbackToRelease?: boolean
}

export interface UpdateInstallResult {
  ok: boolean
  message: string
}

export interface ImportResult {
  ok: boolean
  message: string
  restartRequired?: boolean
}

export interface SaveTextFileFilter {
  name: string
  extensions: string[]
}

export interface SaveTextFileInput {
  defaultName: string
  content: string
  filters?: SaveTextFileFilter[]
}

export interface SaveTextFileResult {
  ok: boolean
  path?: string
  message: string
}
