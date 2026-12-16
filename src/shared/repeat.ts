import { addDays, addMonths, startOfDay } from 'date-fns'
import { parseLocalDate, toDateString } from './date'
import type { RepeatRule } from './types'

export const REPEAT_RULES: RepeatRule[] = ['daily', 'weekly', 'monthly']

export const REPEAT_LABELS: Record<RepeatRule, string> = {
  daily: '每天',
  weekly: '每周',
  monthly: '每月'
}

/**
 * 计算重复任务的下一次截止日期。
 * 以「原截止日期」和「完成当天」中较晚的一天为基准，避免逾期很久后
 * 生成的下一次任务仍然在过去。
 */
export function nextOccurrenceDate(
  dueDate: string | null,
  rule: RepeatRule,
  completedAt: Date
): string {
  const completedBase = startOfDay(completedAt)
  const due = parseLocalDate(dueDate)
  const base =
    due && toDateString(due) > toDateString(completedBase) ? startOfDay(due) : completedBase

  if (rule === 'daily') return toDateString(addDays(base, 1))
  if (rule === 'weekly') return toDateString(addDays(base, 7))
  return toDateString(addMonths(base, 1))
}
