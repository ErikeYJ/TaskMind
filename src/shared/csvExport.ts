import { STATUS_LABELS } from './constants'
import { formatTimestamp, getTodayString } from './date'
import { UNASSIGNED_PROJECT_FILTER } from './projects'
import { REPEAT_LABELS } from './repeat'
import { taskBelongsToView } from './status'
import type { Project, Task, TaskView } from './types'

export const UTF8_BOM = '\uFEFF'

export type TaskCsvField =
  | 'title'
  | 'project'
  | 'client'
  | 'status'
  | 'dueDate'
  | 'dueTime'
  | 'repeat'
  | 'checklistProgress'
  | 'checklist'
  | 'createdAt'
  | 'startedAt'
  | 'completedAt'
  | 'content'
  | 'notes'

export type ProjectCsvField =
  | 'name'
  | 'color'
  | 'pinned'
  | 'archived'
  | 'openTaskCount'
  | 'totalTaskCount'
  | 'createdAt'

export interface CsvFieldOption<T extends string> {
  key: T
  label: string
  defaultSelected: boolean
}

export const TASK_CSV_FIELDS: CsvFieldOption<TaskCsvField>[] = [
  { key: 'title', label: '任务名称', defaultSelected: true },
  { key: 'project', label: '项目', defaultSelected: true },
  { key: 'client', label: '客户 / 来源', defaultSelected: true },
  { key: 'status', label: '状态', defaultSelected: true },
  { key: 'dueDate', label: '截止日期', defaultSelected: true },
  { key: 'dueTime', label: '截止时间', defaultSelected: true },
  { key: 'repeat', label: '重复规则', defaultSelected: true },
  { key: 'checklistProgress', label: '清单进度', defaultSelected: true },
  { key: 'completedAt', label: '完成时间', defaultSelected: true },
  { key: 'createdAt', label: '创建时间', defaultSelected: true },
  { key: 'startedAt', label: '开始时间', defaultSelected: false },
  { key: 'checklist', label: '清单明细（可选）', defaultSelected: false },
  { key: 'content', label: '任务内容（可选）', defaultSelected: false },
  { key: 'notes', label: '备注（可选）', defaultSelected: false }
]

export const DEFAULT_TASK_CSV_FIELDS: TaskCsvField[] = TASK_CSV_FIELDS.filter(
  (field) => field.defaultSelected
).map((field) => field.key)

export const PROJECT_CSV_FIELDS: CsvFieldOption<ProjectCsvField>[] = [
  { key: 'name', label: '项目名称', defaultSelected: true },
  { key: 'color', label: '颜色', defaultSelected: true },
  { key: 'archived', label: '归档状态', defaultSelected: true },
  { key: 'pinned', label: '是否置顶', defaultSelected: true },
  { key: 'openTaskCount', label: '未完成任务数', defaultSelected: true },
  { key: 'totalTaskCount', label: '总任务数', defaultSelected: true },
  { key: 'createdAt', label: '创建时间', defaultSelected: true }
]

export const DEFAULT_PROJECT_CSV_FIELDS: ProjectCsvField[] = PROJECT_CSV_FIELDS.filter(
  (field) => field.defaultSelected
).map((field) => field.key)

export type TaskExportScope = 'all' | 'current_view' | 'current_project'

function escapeCsv(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

function csvDocument(header: string[], rows: string[][]): string {
  const lines = [header, ...rows].map((row) => row.map(escapeCsv).join(','))
  return `${UTF8_BOM}${lines.join('\r\n')}\r\n`
}

function taskFieldValue(
  task: Task,
  field: TaskCsvField,
  projectNames: Map<string, string>
): string {
  switch (field) {
    case 'title':
      return task.title
    case 'project':
      return task.projectId ? projectNames.get(task.projectId) ?? '未关联项目' : '未关联项目'
    case 'client':
      return task.client ?? ''
    case 'status':
      return STATUS_LABELS[task.status]
    case 'dueDate':
      return task.dueDate ?? ''
    case 'dueTime':
      return task.dueTime ?? ''
    case 'repeat':
      return task.repeatRule ? REPEAT_LABELS[task.repeatRule] : ''
    case 'checklistProgress': {
      const done = task.checklist.filter((item) => item.done).length
      return task.checklist.length > 0 ? `${done}/${task.checklist.length}` : ''
    }
    case 'checklist':
      return task.checklist
        .map((item) => `${item.done ? '[x]' : '[ ]'} ${item.title}`)
        .join('；')
    case 'createdAt':
      return formatTimestamp(task.createdAt)
    case 'startedAt':
      return formatTimestamp(task.startedAt)
    case 'completedAt':
      return formatTimestamp(task.completedAt)
    case 'content':
      return task.content
    case 'notes':
      return task.notes
    default:
      return ''
  }
}

export function buildTaskCsv(
  tasks: Task[],
  projects: Project[],
  fields: TaskCsvField[] = DEFAULT_TASK_CSV_FIELDS
): string {
  const projectNames = new Map(projects.map((project) => [project.id, project.name]))
  const header = fields.map(
    (key) => TASK_CSV_FIELDS.find((field) => field.key === key)?.label ?? key
  )
  const rows = tasks.map((task) =>
    fields.map((field) => taskFieldValue(task, field, projectNames))
  )
  return csvDocument(header, rows)
}

function projectFieldValue(project: Project, field: ProjectCsvField): string {
  switch (field) {
    case 'name':
      return project.name
    case 'color':
      return project.color
    case 'pinned':
      return project.pinned ? '是' : '否'
    case 'archived':
      return project.archivedAt ? '已归档' : '正常'
    case 'openTaskCount':
      return String(project.openTaskCount)
    case 'totalTaskCount':
      return String(project.totalTaskCount)
    case 'createdAt':
      return formatTimestamp(project.createdAt)
    default:
      return ''
  }
}

export function buildProjectCsv(
  projects: Project[],
  fields: ProjectCsvField[] = DEFAULT_PROJECT_CSV_FIELDS
): string {
  const header = fields.map(
    (key) => PROJECT_CSV_FIELDS.find((field) => field.key === key)?.label ?? key
  )
  const rows = projects.map((project) =>
    fields.map((field) => projectFieldValue(project, field))
  )
  return csvDocument(header, rows)
}

export function filterTasksForExport(
  tasks: Task[],
  options: {
    scope: TaskExportScope
    view: TaskView
    projectFilterId: string | null
    today?: string
  }
): Task[] {
  if (options.scope === 'all') return tasks
  const matchesProject = (task: Task): boolean => {
    if (!options.projectFilterId) return true
    if (options.projectFilterId === UNASSIGNED_PROJECT_FILTER) return task.projectId === null
    return task.projectId === options.projectFilterId
  }
  if (options.scope === 'current_project') {
    return tasks.filter(matchesProject)
  }
  const today = options.today ?? getTodayString()
  return tasks.filter(
    (task) => matchesProject(task) && taskBelongsToView(task, options.view, today)
  )
}
