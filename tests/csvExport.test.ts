import { describe, expect, it } from 'vitest'
import {
  buildProjectCsv,
  buildTaskCsv,
  DEFAULT_PROJECT_CSV_FIELDS,
  DEFAULT_TASK_CSV_FIELDS,
  filterTasksForExport,
  UTF8_BOM
} from '../src/shared/csvExport'
import type { Project } from '../src/shared/types'
import { makeTask } from './helpers'

function project(id: string, name: string): Project {
  return {
    id,
    name,
    color: '#0d9488',
    pinned: true,
    sortOrder: 0,
    archivedAt: null,
    openTaskCount: 2,
    totalTaskCount: 3,
    createdAt: '2026-12-01T02:00:00.000Z',
    updatedAt: '2026-12-01T02:00:00.000Z'
  }
}

describe('CSV export', () => {
  it('builds Excel-compatible task CSV with BOM and default safe fields', () => {
    const gold = project('p1', '金色花园安装')
    const task = makeTask({
      title: '安装门窗',
      client: '李姐',
      projectId: gold.id,
      status: 'done',
      dueDate: '2026-12-18',
      dueTime: '15:00',
      repeatRule: 'weekly',
      completedAt: '2026-12-18T07:00:00.000Z',
      content: '内部内容不要默认导出',
      notes: '内部备注不要默认导出',
      checklist: [
        {
          id: 'c1',
          taskId: 'task',
          title: '备料',
          done: true,
          sortOrder: 0,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z'
        }
      ]
    })

    const csv = buildTaskCsv([task], [gold])
    expect(csv.startsWith(UTF8_BOM)).toBe(true)
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv).toContain('\r\n')
    const lines = csv.slice(1).trimEnd().split('\r\n')
    expect(lines).toHaveLength(2)
    expect(lines[0].split(',')).toEqual([
      '任务名称',
      '项目',
      '客户 / 来源',
      '状态',
      '截止日期',
      '截止时间',
      '重复规则',
      '清单进度',
      '完成时间',
      '创建时间'
    ])
    expect(lines[1].split(',')).toEqual([
      '安装门窗',
      '金色花园安装',
      '李姐',
      '已完成',
      '2026-12-18',
      '15:00',
      '每周',
      '1/1',
      '2026-12-18 15:00',
      '2026-11-04 10:00'
    ])
    expect(csv).not.toContain('内部内容不要默认导出')
    expect(csv).not.toContain('内部备注不要默认导出')
    expect(DEFAULT_TASK_CSV_FIELDS).not.toContain('content')
    expect(DEFAULT_TASK_CSV_FIELDS).not.toContain('notes')
  })

  it('escapes commas, quotes and newlines and supports optional content fields', () => {
    const task = makeTask({
      title: '安装,门窗 "加急"',
      content: '第一行\n第二行',
      notes: '带,逗号'
    })
    const csv = buildTaskCsv(
      [task],
      [],
      ['title', 'content', 'notes', 'checklist']
    )
    const lines = csv.slice(1).split('\r\n')
    expect(lines[0]).toBe('任务名称,任务内容（可选）,备注（可选）,清单明细（可选）')
    expect(csv).toContain('"安装,门窗 ""加急"""')
    expect(csv).toContain('"第一行\n第二行"')
    expect(csv).toContain('"带,逗号"')
  })

  it('builds project CSV with project fields', () => {
    const gold = project('p1', '金色花园安装')
    const csv = buildProjectCsv(
      [gold, { ...project('p2', '门店维护'), archivedAt: '2026-12-02T00:00:00.000Z', pinned: false }],
      DEFAULT_PROJECT_CSV_FIELDS
    )
    const lines = csv.slice(1).trimEnd().split('\r\n')
    expect(lines[0]).toContain('项目名称,颜色,归档状态,是否置顶,未完成任务数,总任务数,创建时间')
    expect(lines[1]).toContain('金色花园安装,#0d9488,正常,是,2,3,')
    expect(lines[2]).toContain('门店维护,#0d9488,已归档,否,2,3,')
  })

  it('filters tasks by all, current view and current project scope', () => {
    const gold = project('p1', '金色花园安装')
    const today = '2026-12-16'
    const tasks = [
      makeTask({ id: 't1', title: '今日任务', status: 'todo', dueDate: today, projectId: gold.id }),
      makeTask({ id: 't2', title: '已完成任务', status: 'done', projectId: gold.id }),
      makeTask({ id: 't3', title: '未关联任务', status: 'todo', dueDate: today }),
      makeTask({ id: 't4', title: '未来任务', status: 'todo', dueDate: '2026-12-20' })
    ]

    expect(
      filterTasksForExport(tasks, {
        scope: 'all',
        view: 'today',
        projectFilterId: null,
        today
      })
    ).toHaveLength(4)
    expect(
      filterTasksForExport(tasks, {
        scope: 'current_view',
        view: 'today',
        projectFilterId: null,
        today
      }).map((task) => task.id)
    ).toEqual(['t1', 't3'])
    expect(
      filterTasksForExport(tasks, {
        scope: 'current_view',
        view: 'today',
        projectFilterId: gold.id,
        today
      }).map((task) => task.id)
    ).toEqual(['t1'])
    expect(
      filterTasksForExport(tasks, {
        scope: 'current_project',
        view: 'completed',
        projectFilterId: gold.id,
        today
      }).map((task) => task.id)
    ).toEqual(['t1', 't2'])
    expect(
      filterTasksForExport(tasks, {
        scope: 'current_project',
        view: 'today',
        projectFilterId: '__unassigned__',
        today
      }).map((task) => task.id)
    ).toEqual(['t3', 't4'])
  })
})
