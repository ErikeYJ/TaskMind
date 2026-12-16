import { isValidDateString, isValidTimeString, parseNaturalDate } from './date'
import { aiExtractionSchema } from './schemas'
import type { AiTaskExtraction } from './types'

export const MAX_AI_TASKS = 8

function stripJsonFence(content: string): string {
  const trimmed = content.trim()
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)
  if (fenced) return fenced[1].trim()
  const objectStart = trimmed.indexOf('{')
  const arrayStart = trimmed.indexOf('[')
  let start = -1
  if (objectStart >= 0 && arrayStart >= 0) start = Math.min(objectStart, arrayStart)
  else start = Math.max(objectStart, arrayStart)
  if (start >= 0) {
    const objectEnd = trimmed.lastIndexOf('}')
    const arrayEnd = trimmed.lastIndexOf(']')
    const end = Math.max(objectEnd, arrayEnd)
    if (end > start) return trimmed.slice(start, end + 1)
  }
  return trimmed
}

export function normalizeAiTaskExtraction(raw: unknown): AiTaskExtraction | null {
  const parsed = aiExtractionSchema.safeParse(raw)
  if (!parsed.success) return null
  const data = parsed.data

  const title = (data.title ?? '').trim()
  if (!title) return null

  let dueDate = typeof data.dueDate === 'string' ? data.dueDate.trim() : null
  let dueTime = typeof data.dueTime === 'string' ? data.dueTime.trim() : null

  if (dueDate && !isValidDateString(dueDate)) {
    const natural = parseNaturalDate(`${dueDate} ${dueTime ?? ''}`)
    dueDate = natural.dueDate
    dueTime = dueTime ?? natural.dueTime
  }

  if (dueTime && !isValidTimeString(dueTime)) {
    const natural = parseNaturalDate(dueTime)
    dueTime = natural.dueTime
    if (!dueDate) dueDate = natural.dueDate
  }

  if (!dueDate) {
    dueDate = null
    dueTime = null
  } else if (dueTime && !isValidTimeString(dueTime)) {
    dueTime = null
  }

  return {
    title: title.slice(0, 200),
    content: (data.content ?? '').trim().slice(0, 20_000),
    client: data.client?.trim() || null,
    dueDate,
    dueTime,
    notes: (data.notes ?? '').trim().slice(0, 10_000),
    confidence:
      typeof data.confidence === 'number' && Number.isFinite(data.confidence)
        ? Math.max(0, Math.min(1, data.confidence))
        : null
  }
}

function taskFingerprint(task: AiTaskExtraction): string {
  const normalize = (value: string | null): string =>
    (value ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
  return [
    normalize(task.title),
    normalize(task.client),
    task.dueDate ?? '',
    task.dueTime ?? '',
    normalize(task.content),
    normalize(task.notes)
  ].join('|')
}

export function dedupeAiTasks(tasks: AiTaskExtraction[]): AiTaskExtraction[] {
  const seen = new Set<string>()
  const result: AiTaskExtraction[] = []
  for (const task of tasks) {
    const key = taskFingerprint(task)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(task)
  }
  return result
}

export function normalizeAiTaskList(raw: unknown): AiTaskExtraction[] {
  const candidates: unknown[] = []
  if (Array.isArray(raw)) {
    candidates.push(...raw)
  } else if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>
    if (Array.isArray(record.tasks)) {
      candidates.push(...record.tasks)
    } else {
      candidates.push(raw)
    }
  }
  const normalized = candidates
    .map((item) => normalizeAiTaskExtraction(item))
    .filter((item): item is AiTaskExtraction => Boolean(item))
  return dedupeAiTasks(normalized).slice(0, MAX_AI_TASKS)
}

export type AiTaskParseResult =
  | { kind: 'invalid-json' }
  | { kind: 'ok'; tasks: AiTaskExtraction[] }

export function parseAiTaskResponse(content: string): AiTaskParseResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(stripJsonFence(content))
  } catch {
    return { kind: 'invalid-json' }
  }
  return { kind: 'ok', tasks: normalizeAiTaskList(parsed) }
}
