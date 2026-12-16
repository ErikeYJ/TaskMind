import { addDays, format } from 'date-fns'
import { isProgressActivity } from './activities'
import type { Project, Task, TaskActivityEntry } from './types'

export type WeeklyReportFormat = 'text' | 'markdown'

export type WeeklyReportSectionKind = 'completed' | 'advanced'

export interface WeeklyReportGroup {
  key: string
  overrideKey: string
  kind: WeeklyReportSectionKind
  projectId: string | null
  name: string
  color: string
  isUnassigned: boolean
  tasks: Task[]
  summary: string
}

export interface WeeklyReport {
  title: string
  weekWord: string
  rangeLabel: string
  groups: WeeklyReportGroup[]
  advancedGroups: WeeklyReportGroup[]
  totalTasks: number
  projectCount: number
  unassignedCount: number
  advancedTotal: number
  advancedProjectCount: number
  advancedUnassignedCount: number
  text: string
  markdown: string
}

interface BuildWeeklyReportOptions {
  weekOffset: number | null
  weekStart: Date
  weekEnd: Date
  activities?: TaskActivityEntry[]
  summaryOverrides?: Record<string, string>
}

interface ReportTaskEntry {
  task: Task
  at: string
}

function limitedJoin(values: string[], limit = 3): string {
  if (values.length <= limit) return values.join('、')
  return `${values.slice(0, limit).join('、')}等`
}

function taskLine(task: Task): string {
  const completed = task.completedAt ? format(new Date(task.completedAt), 'MM-dd') : ''
  return [completed, task.title, task.client ? `客户：${task.client}` : '']
    .filter(Boolean)
    .join(' · ')
}

function buildSummary(
  weekWord: string,
  groupName: string,
  unassigned: boolean,
  tasks: Task[],
  kind: WeeklyReportSectionKind
): string {
  const names = tasks.map((task) => task.title)
  const taskPart = limitedJoin(names)
  const clients = Array.from(
    new Set(
      tasks
        .map((task) => task.client?.trim())
        .filter((value): value is string => Boolean(value))
    )
  )
  const clientPart = clients.length > 0 ? `，涉及客户：${limitedJoin(clients)}` : ''

  if (kind === 'advanced') {
    if (unassigned) {
      return `${weekWord}推进了 ${tasks.length} 项未关联项目的工作（尚未完成）：${taskPart}${clientPart}。`
    }
    return `${weekWord}在「${groupName}」推进了 ${tasks.length} 项工作（尚未完成）：${taskPart}${clientPart}。`
  }

  if (unassigned) {
    return `${weekWord}完成了 ${tasks.length} 项未关联项目的工作：${taskPart}${clientPart}。`
  }
  return `${weekWord}在「${groupName}」完成了 ${tasks.length} 项工作：${taskPart}${clientPart}。`
}

function buildGroups(
  entries: ReportTaskEntry[],
  projects: Project[],
  kind: WeeklyReportSectionKind,
  weekWord: string,
  overrides: Record<string, string>
): WeeklyReportGroup[] {
  const projectById = new Map(projects.map((project) => [project.id, project]))
  const groupsByProject = new Map<string, WeeklyReportGroup>()
  const unassignedTasks: Task[] = []

  for (const entry of entries) {
    const task = entry.task
    const project = task.projectId ? projectById.get(task.projectId) : undefined
    if (!project) {
      unassignedTasks.push(task)
      continue
    }
    let group = groupsByProject.get(project.id)
    if (!group) {
      group = {
        key: project.id,
        overrideKey: `${kind}:${project.id}`,
        kind,
        projectId: project.id,
        name: project.name,
        color: project.color,
        isUnassigned: false,
        tasks: [],
        summary: ''
      }
      groupsByProject.set(project.id, group)
    }
    group.tasks.push(task)
  }

  const groups: WeeklyReportGroup[] = []
  for (const project of projects) {
    const group = groupsByProject.get(project.id)
    if (!group) continue
    const built = buildSummary(weekWord, group.name, false, group.tasks, kind)
    group.summary = Object.prototype.hasOwnProperty.call(overrides, group.overrideKey)
      ? overrides[group.overrideKey]
      : built
    groups.push(group)
  }
  if (unassignedTasks.length > 0) {
    const overrideKey = `${kind}:__unassigned__`
    const built = buildSummary(weekWord, '未关联项目', true, unassignedTasks, kind)
    groups.push({
      key: '__unassigned__',
      overrideKey,
      kind,
      projectId: null,
      name: '未关联项目',
      color: '#94a3b8',
      isUnassigned: true,
      tasks: unassignedTasks,
      summary: Object.prototype.hasOwnProperty.call(overrides, overrideKey)
        ? overrides[overrideKey]
        : built
    })
  }
  return groups
}

export function buildWeeklyReport(
  tasks: Task[],
  projects: Project[],
  options: BuildWeeklyReportOptions
): WeeklyReport {
  const custom = options.weekOffset === null
  const weekWord = custom
    ? '这段时间'
    : options.weekOffset === 0
      ? '本周'
      : options.weekOffset === -1
        ? '上周'
        : '这一周'
  const title = custom
    ? '工作小结'
    : options.weekOffset === 0
      ? '本周工作小结'
      : options.weekOffset === -1
        ? '上周工作小结'
        : '工作小结'
  const displayEnd = addDays(options.weekEnd, -1)
  const rangeLabel = `${format(options.weekStart, 'yyyy.MM.dd')} - ${format(displayEnd, 'MM.dd')}`
  const startMs = options.weekStart.getTime()
  const endMs = options.weekEnd.getTime()
  const overrides = options.summaryOverrides ?? {}

  const completedById = new Map<string, ReportTaskEntry>()
  for (const task of tasks) {
    if (task.status !== 'done' || !task.completedAt) continue
    const time = new Date(task.completedAt).getTime()
    if (Number.isNaN(time) || time < startMs || time >= endMs) continue
    completedById.set(task.id, { task, at: task.completedAt })
  }
  for (const entry of options.activities ?? []) {
    if (entry.activity.type !== 'completed') continue
    const at = entry.activity.createdAt
    const time = new Date(at).getTime()
    if (Number.isNaN(time) || time < startMs || time >= endMs) continue
    const existing = completedById.get(entry.task.id)
    if (existing && existing.at >= at) continue
    completedById.set(entry.task.id, {
      task: { ...entry.task, status: 'done', completedAt: at },
      at
    })
  }
  const completedEntries = Array.from(completedById.values()).sort((a, b) =>
    a.at < b.at ? -1 : a.at > b.at ? 1 : 0
  )

  const advancedById = new Map<string, ReportTaskEntry>()
  for (const entry of options.activities ?? []) {
    if (!isProgressActivity(entry.activity.type)) continue
    const existing = advancedById.get(entry.task.id)
    if (!existing) {
      advancedById.set(entry.task.id, {
        task: entry.task,
        at: entry.activity.createdAt
      })
    } else if (entry.activity.createdAt > existing.at) {
      existing.at = entry.activity.createdAt
    }
  }
  const advancedEntries = Array.from(advancedById.values())
    .filter((entry) => entry.task.status !== 'done' && !completedById.has(entry.task.id))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))

  const groups = buildGroups(completedEntries, projects, 'completed', weekWord, overrides)
  const advancedGroups = buildGroups(
    advancedEntries,
    projects,
    'advanced',
    weekWord,
    overrides
  )

  const totalTasks = completedEntries.length
  const projectCount = groups.filter((group) => !group.isUnassigned).length
  const unassignedCount = groups.find((group) => group.isUnassigned)?.tasks.length ?? 0
  const advancedTotal = advancedEntries.length
  const advancedProjectCount = advancedGroups.filter((group) => !group.isUnassigned).length
  const advancedUnassignedCount =
    advancedGroups.find((group) => group.isUnassigned)?.tasks.length ?? 0

  const textLines: string[] = [title, `日期：${rangeLabel}`, '']
  const markdownLines: string[] = [`## ${title}`, `**日期：${rangeLabel}**`, '']
  if (totalTasks === 0 && advancedTotal === 0) {
    textLines.push(`${weekWord}没有已完成的任务。`)
    markdownLines.push(`${weekWord}没有已完成的任务。`)
  } else {
    const completedOverview =
      totalTasks > 0
        ? `${weekWord}完成 ${totalTasks} 项工作，涉及 ${projectCount} 个项目${
            unassignedCount > 0 ? `，另有 ${unassignedCount} 项未关联项目` : ''
          }。`
        : ''
    const advancedOverview =
      advancedTotal > 0
        ? `${weekWord}有 ${advancedTotal} 项工作有推进但尚未完成${
            advancedProjectCount > 0 ? `，涉及 ${advancedProjectCount} 个项目` : ''
          }${advancedUnassignedCount > 0 ? `，另有 ${advancedUnassignedCount} 项未关联项目` : ''}。`
        : ''
    const overview =
      [completedOverview, advancedOverview].filter(Boolean).join('') ||
      `${weekWord}没有已完成的任务。`
    textLines.push(overview, '')
    markdownLines.push(overview, '')

    if (totalTasks > 0) {
      if (advancedTotal > 0) {
        textLines.push(`【${weekWord}完成】`, '')
        markdownLines.push(`## ${weekWord}完成`, '')
      }
      for (const group of groups) {
        textLines.push(`【${group.name}】完成 ${group.tasks.length} 项`)
        markdownLines.push(`### ${group.name} · 完成 ${group.tasks.length} 项`, '')
        for (const task of group.tasks) {
          const line = taskLine(task)
          textLines.push(`- ${line}`)
          markdownLines.push(`- ${line}`)
        }
        textLines.push(`一句话：${group.summary}`, '')
        markdownLines.push(`> ${group.summary}`, '')
      }
    }

    if (advancedTotal > 0) {
      textLines.push(`【${weekWord}推进（尚未完成）】`, '')
      markdownLines.push(`## ${weekWord}推进（尚未完成）`, '')
      for (const group of advancedGroups) {
        textLines.push(`【${group.name}】推进 ${group.tasks.length} 项（尚未完成）`)
        markdownLines.push(
          `### ${group.name} · 推进 ${group.tasks.length} 项（尚未完成）`,
          ''
        )
        for (const task of group.tasks) {
          const line = taskLine(task)
          textLines.push(`- ${line}`)
          markdownLines.push(`- ${line}`)
        }
        textLines.push(`一句话：${group.summary}`, '')
        markdownLines.push(`> ${group.summary}`, '')
      }
    }
  }

  return {
    title,
    weekWord,
    rangeLabel,
    groups,
    advancedGroups,
    totalTasks,
    projectCount,
    unassignedCount,
    advancedTotal,
    advancedProjectCount,
    advancedUnassignedCount,
    text: textLines.join('\n').trim(),
    markdown: markdownLines.join('\n').trim()
  }
}
