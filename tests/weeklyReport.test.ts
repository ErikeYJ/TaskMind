import { describe, expect, it } from 'vitest'
import { buildWeeklyReport } from '../src/shared/weeklyReport'
import type { Project, Task, TaskActivityEntry, TaskActivityType } from '../src/shared/types'

function project(id: string, name: string, color: string): Project {
  return {
    id,
    name,
    color,
    pinned: false,
    sortOrder: 0,
    archivedAt: null,
    openTaskCount: 0,
    totalTaskCount: 0,
    createdAt: '2026-11-17T00:00:00.000Z',
    updatedAt: '2026-11-17T00:00:00.000Z'
  }
}

function task(
  input: { id: string; title: string } & Omit<Partial<Task>, 'completedAt'> & {
      completedAt?: string | null
    }
): Task {
  return {
    content: '',
    client: null,
    notes: '',
    projectId: null,
    dueDate: null,
    dueTime: null,
    repeatRule: null,
    repeatNextTaskId: null,
    snoozeUntil: null,
    status: 'done',
    statusBeforeSuspend: null,
    statusBeforeDone: 'todo',
    startedAt: null,
    suspendedAt: null,
    createdAt: '2026-11-17T00:00:00.000Z',
    updatedAt: '2026-11-17T00:00:00.000Z',
    screenshots: [],
    checklist: [],
    ...input,
    completedAt: input.completedAt ?? null
  }
}

describe('weekly report', () => {
  it('groups completed tasks by project and unassigned with safe fields only', () => {
    const gold = project('p1', '金色花园安装', '#0d9488')
    const store = project('p2', '门店维护', '#2563eb')
    const report = buildWeeklyReport(
      [
        task({
          id: 't1',
          title: '安装门窗',
          client: '李姐',
          projectId: gold.id,
          completedAt: '2026-11-18T03:00:00.000Z',
          notes: '不要出现在周报',
          checklist: [
            {
              id: 'c1',
              taskId: 't1',
              title: '子项也不要出现在周报',
              done: true,
              sortOrder: 0,
              createdAt: '2026-11-17T00:00:00.000Z',
              updatedAt: '2026-11-17T00:00:00.000Z'
            }
          ]
        }),
        task({
          id: 't2',
          title: '回访客户',
          client: '李姐',
          projectId: gold.id,
          completedAt: '2026-11-19T03:00:00.000Z'
        }),
        task({
          id: 't3',
          title: '更换门锁',
          client: '王老板',
          projectId: store.id,
          completedAt: '2026-11-20T03:00:00.000Z'
        }),
        task({
          id: 't4',
          title: '整理材料',
          completedAt: '2026-11-21T03:00:00.000Z'
        })
      ],
      [gold, store],
      {
        weekOffset: 0,
        weekStart: new Date(2026, 10, 16),
        weekEnd: new Date(2026, 10, 23)
      }
    )

    expect(report.totalTasks).toBe(4)
    expect(report.projectCount).toBe(2)
    expect(report.unassignedCount).toBe(1)
    expect(report.groups.map((group) => group.name)).toEqual([
      '金色花园安装',
      '门店维护',
      '未关联项目'
    ])
    expect(report.groups[0].summary).toContain('本周在「金色花园安装」完成了 2 项工作')
    expect(report.groups[0].summary).toContain('李姐')
    expect(report.text).not.toContain('不要出现在周报')
    expect(report.text).not.toContain('子项也不要出现在周报')
    expect(report.markdown).not.toContain('子项也不要出现在周报')
    expect(report.text).toContain('【未关联项目】完成 1 项')
    expect(report.markdown).toContain('### 金色花园安装 · 完成 2 项')
    expect(report.markdown).toContain('> 本周在「金色花园安装」完成了 2 项工作')
  })

  it('uses the selected week wording and handles empty weeks', () => {
    const empty = buildWeeklyReport([], [], {
      weekOffset: -1,
      weekStart: new Date(2026, 10, 9),
      weekEnd: new Date(2026, 10, 16)
    })
    expect(empty.title).toBe('上周工作小结')
    expect(empty.text).toContain('上周没有已完成的任务')
    expect(empty.projectCount).toBe(0)
  })

  it('separates completed work from advanced but unfinished work', () => {
    const gold = project('p1', '金色花园安装', '#0d9488')
    const done = task({
      id: 't1',
      title: '完成事项',
      projectId: gold.id,
      completedAt: '2026-11-18T03:00:00.000Z'
    })
    const restored = task({
      id: 't2',
      title: '完成后还原',
      projectId: gold.id,
      status: 'in_progress',
      completedAt: null,
      notes: '内部备注不能出现'
    })
    const advanced = task({
      id: 't3',
      title: '推进中事项',
      client: '王老板',
      projectId: gold.id,
      status: 'in_progress',
      completedAt: null
    })
    const advancedUnassigned = task({
      id: 't4',
      title: '未关联推进',
      status: 'todo',
      completedAt: null
    })
    const activity = (
      id: string,
      taskItem: Task,
      type: TaskActivityType,
      createdAt: string
    ): TaskActivityEntry => ({
      activity: {
        id,
        taskId: taskItem.id,
        type,
        fromValue: null,
        toValue: null,
        createdAt
      },
      task: taskItem
    })

    const activities: TaskActivityEntry[] = [
      activity('a1', done, 'started', '2026-11-17T02:00:00.000Z'),
      activity('a2', done, 'completed', '2026-11-18T03:00:00.000Z'),
      activity('a3', restored, 'completed', '2026-11-19T03:00:00.000Z'),
      activity('a4', restored, 'restored', '2026-11-20T03:00:00.000Z'),
      activity('a5', advanced, 'started', '2026-11-19T05:00:00.000Z'),
      activity('a6', advancedUnassigned, 'resumed', '2026-11-20T05:00:00.000Z')
    ]

    const report = buildWeeklyReport([done], [gold], {
      weekOffset: 0,
      weekStart: new Date(2026, 10, 16),
      weekEnd: new Date(2026, 10, 23),
      activities
    })

    expect(report.totalTasks).toBe(2)
    expect(report.groups[0].tasks.map((item) => item.title)).toEqual([
      '完成事项',
      '完成后还原'
    ])
    expect(report.groups[0].tasks[1].completedAt).toBe('2026-11-19T03:00:00.000Z')
    expect(report.advancedTotal).toBe(2)
    expect(report.advancedProjectCount).toBe(1)
    expect(report.advancedUnassignedCount).toBe(1)
    expect(report.advancedGroups.map((group) => group.name)).toEqual([
      '金色花园安装',
      '未关联项目'
    ])
    expect(report.advancedGroups[0].summary).toContain('推进了 1 项工作（尚未完成）')
    expect(report.advancedGroups[0].summary).not.toContain('完成了')
    expect(report.text).toContain('本周完成 2 项工作')
    expect(report.text).toContain('有 2 项工作有推进但尚未完成')
    expect(report.text).toContain('【金色花园安装】推进 1 项（尚未完成）')
    expect(report.markdown).toContain('## 本周完成')
    expect(report.markdown).toContain('## 本周推进（尚未完成）')
    expect(report.markdown).toContain('### 金色花园安装 · 推进 1 项（尚未完成）')
    expect(report.markdown).not.toContain('内部备注不能出现')
  })

  it('supports custom ranges and per-project single-line summary overrides', () => {
    const first = project('p1', '项目甲', '#0d9488')
    const second = project('p2', '项目乙', '#2563eb')
    const firstTask = task({
      id: 't1',
      title: '甲任务',
      projectId: first.id,
      completedAt: '2026-12-05T03:00:00.000Z'
    })
    const secondTask = task({
      id: 't2',
      title: '乙任务',
      projectId: second.id,
      completedAt: '2026-12-06T03:00:00.000Z'
    })

    const report = buildWeeklyReport([firstTask, secondTask], [first, second], {
      weekOffset: null,
      weekStart: new Date(2026, 11, 1),
      weekEnd: new Date(2026, 11, 11),
      summaryOverrides: { 'completed:p1': '这是手动修改后的甲项目总结' }
    })

    expect(report.title).toBe('工作小结')
    expect(report.weekWord).toBe('这段时间')
    expect(report.rangeLabel).toBe('2026.12.01 - 12.10')
    expect(report.groups[0].summary).toBe('这是手动修改后的甲项目总结')
    expect(report.groups[1].summary).toContain('在「项目乙」完成了 1 项工作')
    expect(report.text).toContain('这段时间')
    expect(report.markdown).toContain('> 这是手动修改后的甲项目总结')
  })
})
