import { addDays, addHours, addMinutes, startOfDay } from 'date-fns'
import type { SnoozeOption } from './types'

export const SNOOZE_OPTIONS: SnoozeOption[] = ['10m', '1h', 'tomorrow']

export const SNOOZE_LABELS: Record<SnoozeOption, string> = {
  '10m': '10 分钟',
  '1h': '1 小时',
  tomorrow: '明天 09:00'
}

export function snoozeUntil(option: SnoozeOption, now = new Date()): Date {
  if (option === '10m') return addMinutes(now, 10)
  if (option === '1h') return addHours(now, 1)
  const tomorrow = addDays(startOfDay(now), 1)
  tomorrow.setHours(9, 0, 0, 0)
  return tomorrow
}
