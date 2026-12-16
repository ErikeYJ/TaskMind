import { STATUS_LABELS } from './constants'
import { formatShortDateTime } from './date'
import type { TaskActivity, TaskActivityType, TaskStatus } from './types'

export const ACTIVITY_LABELS: Record<TaskActivityType, string> = {
  created: '创建任务',
  started: '开始任务',
  suspended: '挂起任务',
  resumed: '恢复任务',
  completed: '完成任务',
  restored: '还原任务',
  project_changed: '项目变更',
  due_changed: '截止时间变更',
  snoozed: '稍后提醒'
}

export const PROGRESS_ACTIVITY_TYPES: TaskActivityType[] = ['started', 'suspended', 'resumed']

export function isProgressActivity(type: TaskActivityType): boolean {
  return PROGRESS_ACTIVITY_TYPES.includes(type)
}

function statusText(value: string | null): string | null {
  if (!value) return null
  return value in STATUS_LABELS ? STATUS_LABELS[value as TaskStatus] : value
}

export function describeActivity(
  activity: Pick<TaskActivity, 'type' | 'fromValue' | 'toValue'>
): string {
  const from = activity.fromValue
  const to = activity.toValue
  switch (activity.type) {
    case 'created':
      return '创建了任务'
    case 'started':
      return from && to
        ? `开始任务（${statusText(from)} → ${statusText(to)}）`
        : '开始了任务'
    case 'suspended':
      return from && to
        ? `挂起任务（${statusText(from)} → ${statusText(to)}）`
        : '挂起了任务'
    case 'resumed':
      return from && to
        ? `恢复任务（${statusText(from)} → ${statusText(to)}）`
        : '恢复了任务'
    case 'completed':
      return from ? `完成了任务（${statusText(from)} → 已完成）` : '完成了任务'
    case 'restored':
      return to ? `还原任务（已完成 → ${statusText(to)}）` : '还原了任务'
    case 'project_changed':
      if (from && to) return `项目从「${from}」改为「${to}」`
      if (to) return `关联到项目「${to}」`
      if (from) return `从项目「${from}」移出`
      return '调整了项目'
    case 'due_changed':
      if (from && to) return `截止时间从 ${from} 改为 ${to}`
      if (to) return `设置截止时间为 ${to}`
      if (from) return `清除了截止时间 ${from}`
      return '调整了截止时间'
    case 'snoozed':
      return to ? `稍后提醒：${formatShortDateTime(to)}` : '设置了稍后提醒'
    default:
      return '更新了任务'
  }
}
