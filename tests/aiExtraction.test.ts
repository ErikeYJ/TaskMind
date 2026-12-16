import { describe, expect, it } from 'vitest'
import {
  dedupeAiTasks,
  normalizeAiTaskList,
  parseAiTaskResponse
} from '../src/shared/aiExtraction'

describe('AI task response parsing', () => {
  it('parses multiple tasks from the tasks wrapper', () => {
    const content = JSON.stringify({
      tasks: [
        {
          title: '安装门窗',
          content: '明天下午3点去金色花园5栋101',
          client: '李姐',
          dueDate: '2026-11-05',
          dueTime: '15:00',
          notes: '带玻璃胶',
          confidence: 0.9
        },
        {
          title: '维修门锁',
          content: '后天下午2点去阳光小区3栋202',
          client: '王老板',
          dueDate: '2026-11-06',
          dueTime: '14:00',
          notes: '',
          confidence: 0.8
        }
      ]
    })
    const result = parseAiTaskResponse(content)
    expect(result.kind).toBe('ok')
    if (result.kind !== 'ok') return
    expect(result.tasks).toHaveLength(2)
    expect(result.tasks.map((task) => task.title)).toEqual(['安装门窗', '维修门锁'])
    expect(result.tasks[1].client).toBe('王老板')
    expect(result.tasks[1].dueDate).toBe('2026-11-06')
    expect(result.tasks[0].confidence).toBe(0.9)
  })

  it('supports legacy single-task responses, arrays and fenced JSON', () => {
    const legacy = parseAiTaskResponse(
      JSON.stringify({ title: '单人任务', dueDate: '2026-11-05', dueTime: '09:00' })
    )
    expect(legacy.kind).toBe('ok')
    if (legacy.kind === 'ok') {
      expect(legacy.tasks).toHaveLength(1)
      expect(legacy.tasks[0].title).toBe('单人任务')
    }

    const fenced = parseAiTaskResponse(
      '```json\n' + JSON.stringify({ tasks: [{ title: '围栏任务' }] }) + '\n```'
    )
    expect(fenced.kind).toBe('ok')
    if (fenced.kind === 'ok') expect(fenced.tasks[0].title).toBe('围栏任务')

    const array = parseAiTaskResponse(JSON.stringify([{ title: '数组任务' }]))
    expect(array.kind).toBe('ok')
    if (array.kind === 'ok') expect(array.tasks[0].title).toBe('数组任务')
  })

  it('deduplicates repeated tasks but keeps distinct tasks with similar titles', () => {
    const base = {
      title: '安装门窗',
      content: '金色花园 5 栋 101',
      client: '李姐',
      dueDate: '2026-11-05',
      dueTime: '15:00',
      notes: '',
      confidence: null
    }
    const deduped = dedupeAiTasks([
      base,
      { ...base, title: ' 安装门窗 ', content: '金色花园  5 栋 101' },
      { ...base, title: '安装门窗', content: '阳光小区 3 栋 202' }
    ])
    expect(deduped).toHaveLength(2)
    expect(deduped.map((task) => task.content)).toEqual([
      '金色花园 5 栋 101',
      '阳光小区 3 栋 202'
    ])
  })

  it('filters invalid entries, empty task lists and caps the result', () => {
    expect(parseAiTaskResponse('not json')).toEqual({ kind: 'invalid-json' })
    expect(parseAiTaskResponse(JSON.stringify({ tasks: [] }))).toEqual({
      kind: 'ok',
      tasks: []
    })
    const normalized = normalizeAiTaskList({
      tasks: [
        { title: '   ' },
        { title: '有效任务', dueDate: 'not-a-date', dueTime: '15:00' }
      ]
    })
    expect(normalized).toHaveLength(1)
    expect(normalized[0].dueDate).not.toBe('not-a-date')

    const many = Array.from({ length: 12 }, (_, index) => ({
      title: `任务 ${index + 1}`
    }))
    expect(normalizeAiTaskList({ tasks: many })).toHaveLength(8)
  })
})
