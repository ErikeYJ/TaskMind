import { useEffect, useMemo, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import {
  Download,
  FileSpreadsheet,
  FolderKanban,
  Loader2,
  X
} from 'lucide-react'
import { VIEW_LABELS } from '@shared/constants'
import { getTodayString, toDateString } from '@shared/date'
import { UNASSIGNED_PROJECT_FILTER } from '@shared/projects'
import {
  buildProjectCsv,
  buildTaskCsv,
  DEFAULT_PROJECT_CSV_FIELDS,
  DEFAULT_TASK_CSV_FIELDS,
  filterTasksForExport,
  PROJECT_CSV_FIELDS,
  TASK_CSV_FIELDS,
  type ProjectCsvField,
  type TaskCsvField,
  type TaskExportScope
} from '@shared/csvExport'
import type { Project, Task } from '@shared/types'
import { useTaskStore } from '../../stores/taskStore'
import { toastError, toastSuccess } from '../../stores/toastStore'
import { getErrorMessage } from '../../lib/utils'
import { Button } from '../ui/Button'
import { cn } from '../../lib/utils'

type ExportTab = 'tasks' | 'projects'

export function ExportDialog(): React.JSX.Element | null {
  const open = useTaskStore((state) => state.exportOpen)
  const closeExport = useTaskStore((state) => state.closeExport)
  const view = useTaskStore((state) => state.view)
  const projectFilterId = useTaskStore((state) => state.projectFilterId)
  const storeProjects = useTaskStore((state) => state.allProjects)

  const [tab, setTab] = useState<ExportTab>('tasks')
  const [scope, setScope] = useState<TaskExportScope>('all')
  const [taskFields, setTaskFields] = useState<TaskCsvField[]>([
    ...DEFAULT_TASK_CSV_FIELDS
  ])
  const [projectFields, setProjectFields] = useState<ProjectCsvField[]>([
    ...DEFAULT_PROJECT_CSV_FIELDS
  ])
  const [allTasks, setAllTasks] = useState<Task[]>([])
  const [allProjects, setAllProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setTab('tasks')
    setScope('all')
    setTaskFields([...DEFAULT_TASK_CSV_FIELDS])
    setProjectFields([...DEFAULT_PROJECT_CSV_FIELDS])
    setError(null)
    setBusy(false)
    let cancelled = false
    setLoading(true)
    Promise.all([window.taskmind.tasks.listAll(), window.taskmind.projects.list(true)])
      .then(([tasks, projects]) => {
        if (cancelled) return
        setAllTasks(tasks)
        setAllProjects(projects)
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, '读取导出数据失败'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open])

  const currentProjectLabel = useMemo(() => {
    if (!projectFilterId) return null
    if (projectFilterId === UNASSIGNED_PROJECT_FILTER) return '未关联项目'
    const project =
      allProjects.find((item) => item.id === projectFilterId) ??
      storeProjects.find((item) => item.id === projectFilterId)
    return project?.name ?? '当前项目'
  }, [projectFilterId, allProjects, storeProjects])

  const scopedTasks = useMemo(
    () =>
      filterTasksForExport(allTasks, {
        scope,
        view,
        projectFilterId,
        today: getTodayString()
      }),
    [allTasks, scope, view, projectFilterId]
  )

  if (!open) return null

  const toggleTaskField = (key: TaskCsvField): void => {
    setTaskFields((current) => {
      const next = current.includes(key)
        ? current.filter((item) => item !== key)
        : [...current, key]
      return TASK_CSV_FIELDS.map((field) => field.key).filter((fieldKey) =>
        next.includes(fieldKey)
      )
    })
  }

  const toggleProjectField = (key: ProjectCsvField): void => {
    setProjectFields((current) => {
      const next = current.includes(key)
        ? current.filter((item) => item !== key)
        : [...current, key]
      return PROJECT_CSV_FIELDS.map((field) => field.key).filter((fieldKey) =>
        next.includes(fieldKey)
      )
    })
  }

  const exportFile = async (): Promise<void> => {
    if (tab === 'tasks' && taskFields.length === 0) {
      toastError('请至少选择一个任务字段')
      return
    }
    if (tab === 'projects' && projectFields.length === 0) {
      toastError('请至少选择一个项目字段')
      return
    }
    if (tab === 'tasks' && scopedTasks.length === 0) {
      toastError('当前范围没有可导出的任务')
      return
    }
    setBusy(true)
    try {
      const stem = toDateString(new Date()).replace(/-/g, '')
      const result =
        tab === 'tasks'
          ? await window.taskmind.app.saveTextFile({
              defaultName: `TaskMind-任务-${stem}.csv`,
              content: buildTaskCsv(scopedTasks, allProjects, taskFields),
              filters: [{ name: 'CSV 文件', extensions: ['csv'] }]
            })
          : await window.taskmind.app.saveTextFile({
              defaultName: `TaskMind-项目-${stem}.csv`,
              content: buildProjectCsv(allProjects, projectFields),
              filters: [{ name: 'CSV 文件', extensions: ['csv'] }]
            })
      if (result.ok) {
        toastSuccess(tab === 'tasks' ? '已导出任务 CSV' : '已导出项目 CSV')
        closeExport()
      } else if (result.message !== '已取消导出') {
        toastError(result.message)
      }
    } catch (err) {
      toastError(getErrorMessage(err, '导出 CSV 失败'))
    } finally {
      setBusy(false)
    }
  }

  const currentViewScopeLabel = `当前视图（${VIEW_LABELS[view]}）`
  const currentProjectScopeLabel = currentProjectLabel
    ? `当前项目（${currentProjectLabel}）`
    : '当前项目（未选择）'

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) closeExport()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay fixed inset-0 z-[140] animate-fade-in" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[145] flex max-h-[90vh] w-[720px] max-w-[calc(100vw-48px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow)] animate-scale-in">
          <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[var(--border)] px-6 py-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary)]">
                <Download className="h-5 w-5" />
              </div>
              <div>
                <Dialog.Title className="text-base font-semibold text-[var(--fg)]">
                  导出数据
                </Dialog.Title>
                <Dialog.Description className="mt-0.5 text-xs leading-5 text-[var(--muted)]">
                  导出任务或项目 CSV（UTF-8 带 BOM，可直接用 Excel 打开）。默认不包含任务内容、备注和截图。
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" title="关闭">
                <X className="h-5 w-5" />
              </Button>
            </Dialog.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-16 text-sm text-[var(--muted)]">
                <Loader2 className="h-4 w-4 animate-spin" />
                正在读取任务和项目…
              </div>
            ) : error ? (
              <div className="rounded-xl border border-[var(--danger)]/25 bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger)]">
                {error}
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-1">
                  {(
                    [
                      { key: 'tasks', label: '任务 CSV', icon: <FileSpreadsheet className="h-3.5 w-3.5" /> },
                      { key: 'projects', label: '项目 CSV', icon: <FolderKanban className="h-3.5 w-3.5" /> }
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={cn(
                        'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors',
                        tab === item.key
                          ? 'bg-[var(--surface)] text-[var(--primary)] shadow-sm'
                          : 'text-[var(--muted)] hover:text-[var(--fg)]'
                      )}
                      onClick={() => setTab(item.key)}
                    >
                      {item.icon}
                      {item.label}
                    </button>
                  ))}
                </div>

                {tab === 'tasks' ? (
                  <>
                    <section>
                      <div className="mb-2 text-xs font-semibold text-[var(--fg)]">
                        导出范围
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={cn(
                            'rounded-xl border px-3 py-2 text-xs font-medium transition-colors',
                            scope === 'all'
                              ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]'
                              : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]'
                          )}
                          onClick={() => setScope('all')}
                        >
                          全部任务（{allTasks.length}）
                        </button>
                        <button
                          type="button"
                          className={cn(
                            'rounded-xl border px-3 py-2 text-xs font-medium transition-colors',
                            scope === 'current_view'
                              ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]'
                              : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]'
                          )}
                          onClick={() => setScope('current_view')}
                        >
                          {currentViewScopeLabel}
                        </button>
                        <button
                          type="button"
                          disabled={!projectFilterId}
                          className={cn(
                            'rounded-xl border px-3 py-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                            scope === 'current_project'
                              ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]'
                              : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]'
                          )}
                          onClick={() => setScope('current_project')}
                        >
                          {currentProjectScopeLabel}
                        </button>
                      </div>
                      <p className="mt-2 text-[11px] text-[var(--muted)]">
                        将导出 {scopedTasks.length} 条任务。选择「当前项目」前请先在侧边栏筛选项目。
                      </p>
                    </section>

                    <section>
                      <div className="mb-2 flex items-center justify-between">
                        <div className="text-xs font-semibold text-[var(--fg)]">
                          导出字段
                        </div>
                        <div className="flex gap-2 text-[11px]">
                          <button
                            type="button"
                            className="text-[var(--primary)] underline-offset-2 hover:underline"
                            onClick={() =>
                              setTaskFields(TASK_CSV_FIELDS.map((field) => field.key))
                            }
                          >
                            全选
                          </button>
                          <button
                            type="button"
                            className="text-[var(--muted)] underline-offset-2 hover:text-[var(--fg)] hover:underline"
                            onClick={() => setTaskFields([...DEFAULT_TASK_CSV_FIELDS])}
                          >
                            恢复默认
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {TASK_CSV_FIELDS.map((field) => (
                          <label
                            key={field.key}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-[var(--fg)] transition-colors hover:bg-[var(--surface-hover)]"
                          >
                            <input
                              type="checkbox"
                              className="h-3.5 w-3.5 accent-teal-600"
                              checked={taskFields.includes(field.key)}
                              onChange={() => toggleTaskField(field.key)}
                            />
                            {field.label}
                          </label>
                        ))}
                      </div>
                      <p className="mt-2 rounded-lg bg-[var(--surface-soft)] px-3 py-2 text-[11px] leading-5 text-[var(--muted)]">
                        默认不导出任务内容、备注和截图；如需要可勾选「任务内容（可选）」或「备注（可选）」。
                      </p>
                    </section>
                  </>
                ) : (
                  <section>
                    <div className="mb-2 flex items-center justify-between">
                      <div className="text-xs font-semibold text-[var(--fg)]">
                        导出字段（共 {allProjects.length} 个项目）
                      </div>
                      <div className="flex gap-2 text-[11px]">
                        <button
                          type="button"
                          className="text-[var(--primary)] underline-offset-2 hover:underline"
                          onClick={() =>
                            setProjectFields(PROJECT_CSV_FIELDS.map((field) => field.key))
                          }
                        >
                          全选
                        </button>
                        <button
                          type="button"
                          className="text-[var(--muted)] underline-offset-2 hover:text-[var(--fg)] hover:underline"
                          onClick={() => setProjectFields([...DEFAULT_PROJECT_CSV_FIELDS])}
                        >
                          恢复默认
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {PROJECT_CSV_FIELDS.map((field) => (
                        <label
                          key={field.key}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-[var(--fg)] transition-colors hover:bg-[var(--surface-hover)]"
                        >
                          <input
                            type="checkbox"
                            className="h-3.5 w-3.5 accent-teal-600"
                            checked={projectFields.includes(field.key)}
                            onChange={() => toggleProjectField(field.key)}
                          />
                          {field.label}
                        </label>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--border)] bg-[var(--surface)] px-6 py-4">
            <Button variant="ghost" size="md" onClick={closeExport} disabled={busy}>
              取消
            </Button>
            <Button
              variant="primary"
              size="md"
              loading={busy}
              disabled={loading || Boolean(error)}
              onClick={() => void exportFile()}
            >
              <Download className="h-3.5 w-3.5" />
              {tab === 'tasks' ? '导出任务 CSV' : '导出项目 CSV'}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
