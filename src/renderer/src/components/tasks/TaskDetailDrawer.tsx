import { useEffect, useRef, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Check,
  CheckCircle2,
  History,
  Image as ImageIcon,
  ListChecks,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Trash2,
  UserRound,
  X
} from 'lucide-react'
import { describeActivity } from '@shared/activities'
import { ACTION_LABELS } from '@shared/constants'
import { formatShortDateTime, formatTimestamp } from '@shared/date'
import { REPEAT_LABELS } from '@shared/repeat'
import { SNOOZE_LABELS, SNOOZE_OPTIONS } from '@shared/snooze'
import type {
  ChecklistItem,
  ScreenshotMeta,
  SnoozeOption,
  Task,
  TaskAction,
  TaskActivity,
  TaskStatus
} from '@shared/types'
import { useTaskStore } from '../../stores/taskStore'
import { toastError, toastSuccess } from '../../stores/toastStore'
import {
  cn,
  filesToDataUrls,
  getErrorMessage,
  imagesFromDataTransfer
} from '../../lib/utils'
import {
  addScreenshot,
  deleteScreenshot,
  deleteTask,
  runTaskAction,
  updateTask
} from '../../lib/taskActions'
import {
  EMPTY_TASK_FORM,
  TaskFields,
  taskToForm,
  type TaskFormValue
} from './TaskFields'
import { Button } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { DueBadge, StatusBadge } from '../ui/Badges'
import { ScreenshotLightbox } from './ScreenshotLightbox'
import { ProjectBadge } from '../projects/ProjectBadge'

interface ActionSpec {
  action: TaskAction
  label: string
  icon: React.JSX.Element
  variant: 'primary' | 'secondary' | 'soft'
}

function actionsForStatus(status: TaskStatus): ActionSpec[] {
  if (status === 'todo') {
    return [
      { action: 'start', label: ACTION_LABELS.start, icon: <Play className="h-3.5 w-3.5" />, variant: 'primary' },
      { action: 'suspend', label: ACTION_LABELS.suspend, icon: <Pause className="h-3.5 w-3.5" />, variant: 'secondary' },
      { action: 'complete', label: ACTION_LABELS.complete, icon: <Check className="h-3.5 w-3.5" />, variant: 'secondary' }
    ]
  }
  if (status === 'in_progress') {
    return [
      { action: 'complete', label: ACTION_LABELS.complete, icon: <Check className="h-3.5 w-3.5" />, variant: 'primary' },
      { action: 'suspend', label: ACTION_LABELS.suspend, icon: <Pause className="h-3.5 w-3.5" />, variant: 'secondary' }
    ]
  }
  if (status === 'suspended') {
    return [
      { action: 'resume', label: ACTION_LABELS.resume, icon: <RotateCcw className="h-3.5 w-3.5" />, variant: 'primary' },
      { action: 'complete', label: ACTION_LABELS.complete, icon: <Check className="h-3.5 w-3.5" />, variant: 'secondary' }
    ]
  }
  return [
    { action: 'restore', label: ACTION_LABELS.restore, icon: <RotateCcw className="h-3.5 w-3.5" />, variant: 'primary' }
  ]
}

function Field({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div>
      <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--muted)]">
        {label}
      </div>
      <div className="mt-1 text-[13px] leading-5 text-[var(--fg)]">{children}</div>
    </div>
  )
}

export function TaskDetailDrawer(): React.JSX.Element {
  const open = useTaskStore((state) => state.detailOpen)
  const task = useTaskStore((state) => state.detailTask)
  const closeDetail = useTaskStore((state) => state.closeDetail)
  const projects = useTaskStore((state) => state.allProjects)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<TaskFormValue>(EMPTY_TASK_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [busyAction, setBusyAction] = useState<TaskAction | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmScreenshot, setConfirmScreenshot] = useState<ScreenshotMeta | null>(null)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [uploading, setUploading] = useState(false)
  const [activities, setActivities] = useState<TaskActivity[]>([])
  const [activitiesLoading, setActivitiesLoading] = useState(false)
  const [nextTask, setNextTask] = useState<Task | null>(null)
  const [nextTaskLoading, setNextTaskLoading] = useState(false)
  const [snoozeBusy, setSnoozeBusy] = useState<SnoozeOption | 'clear' | null>(null)
  const [newChecklistTitle, setNewChecklistTitle] = useState('')
  const [checklistBusy, setChecklistBusy] = useState<string | null>(null)
  const [editingChecklistId, setEditingChecklistId] = useState<string | null>(null)
  const [editingChecklistTitle, setEditingChecklistTitle] = useState('')
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (task) {
      setForm(taskToForm(task))
      setFormError(null)
    }
    setEditing(false)
    setActivities([])
    setNextTask(null)
    setNewChecklistTitle('')
    setChecklistBusy(null)
    setEditingChecklistId(null)
    setEditingChecklistTitle('')
  }, [task?.id])

  useEffect(() => {
    if (!open || !task) return
    let cancelled = false
    setActivitiesLoading(true)
    window.taskmind.tasks
      .activities(task.id)
      .then((list) => {
        if (!cancelled) setActivities(list)
      })
      .catch(() => {
        if (!cancelled) setActivities([])
      })
      .finally(() => {
        if (!cancelled) setActivitiesLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, task?.id, task?.updatedAt, task?.status])

  useEffect(() => {
    if (!open || !task) return
    const nextId = task.repeatNextTaskId
    if (!nextId) {
      setNextTask(null)
      setNextTaskLoading(false)
      return
    }
    let cancelled = false
    setNextTaskLoading(true)
    window.taskmind.tasks
      .get(nextId)
      .then((next) => {
        if (!cancelled) setNextTask(next)
      })
      .catch(() => {
        if (!cancelled) setNextTask(null)
      })
      .finally(() => {
        if (!cancelled) setNextTaskLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, task?.id, task?.repeatNextTaskId, task?.updatedAt])

  useEffect(() => {
    if (!open) {
      setEditing(false)
      setLightboxIndex(null)
      setConfirmDelete(false)
      setConfirmScreenshot(null)
    }
  }, [open])

  if (!task) return <></>

  const project = task.projectId
    ? projects.find((item) => item.id === task.projectId)
    : undefined

  const startEditing = (): void => {
    setForm(taskToForm(task))
    setFormError(null)
    setEditing(true)
  }

  const cancelEditing = (): void => {
    setForm(taskToForm(task))
    setFormError(null)
    setEditing(false)
  }

  const save = async (): Promise<void> => {
    if (!form.title.trim()) {
      setFormError('任务名称不能为空')
      return
    }
    setSaving(true)
    setFormError(null)
    const updated = await updateTask(task.id, {
      title: form.title.trim(),
      projectId: form.projectId || null,
      client: form.client.trim() || null,
      content: form.content,
      notes: form.notes,
      dueDate: form.dueDate || null,
      dueTime: form.dueTime || null,
      repeatRule: form.repeatRule || null
    })
    setSaving(false)
    if (updated) {
      setForm(taskToForm(updated))
      setEditing(false)
    }
  }

  const handleAction = async (action: TaskAction): Promise<void> => {
    setBusyAction(action)
    await runTaskAction(task.id, action)
    setBusyAction(null)
  }

  const handleSnooze = async (option: SnoozeOption | null): Promise<void> => {
    setSnoozeBusy(option ?? 'clear')
    try {
      await window.taskmind.tasks.snooze(task.id, option)
      await useTaskStore.getState().refreshAfterChange()
      toastSuccess(option ? `已设置稍后提醒：${SNOOZE_LABELS[option]}` : '已取消稍后提醒')
    } catch (err) {
      toastError(getErrorMessage(err, '设置稍后提醒失败'))
    } finally {
      setSnoozeBusy(null)
    }
  }

  const refreshTask = async (): Promise<void> => {
    await useTaskStore.getState().refreshAfterChange()
  }

  const addChecklistItem = async (): Promise<void> => {
    const title = newChecklistTitle.trim()
    if (!title) return
    setChecklistBusy('add')
    try {
      await window.taskmind.tasks.addChecklistItem(task.id, title)
      setNewChecklistTitle('')
      await refreshTask()
    } catch (err) {
      toastError(getErrorMessage(err, '添加子项失败'))
    } finally {
      setChecklistBusy(null)
    }
  }

  const toggleChecklistItem = async (item: ChecklistItem): Promise<void> => {
    setChecklistBusy(item.id)
    try {
      await window.taskmind.tasks.updateChecklistItem(item.id, { done: !item.done })
      await refreshTask()
    } catch (err) {
      toastError(getErrorMessage(err, '更新子项失败'))
    } finally {
      setChecklistBusy(null)
    }
  }

  const startEditChecklistItem = (item: ChecklistItem): void => {
    setEditingChecklistId(item.id)
    setEditingChecklistTitle(item.title)
  }

  const saveChecklistItem = async (item: ChecklistItem): Promise<void> => {
    const title = editingChecklistTitle.trim()
    if (!title) {
      toastError('子项内容不能为空')
      return
    }
    setChecklistBusy(item.id)
    try {
      await window.taskmind.tasks.updateChecklistItem(item.id, { title })
      setEditingChecklistId(null)
      setEditingChecklistTitle('')
      await refreshTask()
    } catch (err) {
      toastError(getErrorMessage(err, '保存子项失败'))
    } finally {
      setChecklistBusy(null)
    }
  }

  const deleteChecklistItem = async (item: ChecklistItem): Promise<void> => {
    setChecklistBusy(item.id)
    try {
      await window.taskmind.tasks.deleteChecklistItem(item.id)
      if (editingChecklistId === item.id) {
        setEditingChecklistId(null)
        setEditingChecklistTitle('')
      }
      await refreshTask()
    } catch (err) {
      toastError(getErrorMessage(err, '删除子项失败'))
    } finally {
      setChecklistBusy(null)
    }
  }

  const moveChecklistItem = async (
    item: ChecklistItem,
    direction: 'up' | 'down'
  ): Promise<void> => {
    setChecklistBusy(item.id)
    try {
      await window.taskmind.tasks.moveChecklistItem(item.id, direction)
      await refreshTask()
    } catch (err) {
      toastError(getErrorMessage(err, '调整顺序失败'))
    } finally {
      setChecklistBusy(null)
    }
  }

  const handleFiles = async (files: File[]): Promise<void> => {
    if (files.length === 0) return
    const remaining = 12 - task.screenshots.length
    if (remaining <= 0) {
      toastError('每个任务最多 12 张截图')
      return
    }
    const dataUrls = await filesToDataUrls(files.slice(0, remaining))
    setUploading(true)
    for (const dataUrl of dataUrls) {
      const ok = await addScreenshot(task.id, dataUrl)
      if (!ok) break
    }
    setUploading(false)
  }

  const handleDrop = (event: React.DragEvent): void => {
    event.preventDefault()
    event.stopPropagation()
    void handleFiles(imagesFromDataTransfer(event.dataTransfer))
  }

  const removeScreenshot = async (): Promise<void> => {
    if (!confirmScreenshot) return
    await deleteScreenshot(confirmScreenshot.id)
    setConfirmScreenshot(null)
  }

  const confirmDeleteTask = async (): Promise<void> => {
    const ok = await deleteTask(task.id)
    if (ok) {
      setConfirmDelete(false)
      closeDetail()
    }
  }

  const actions = actionsForStatus(task.status)
  const canEdit = !editing
  const checklistDone = task.checklist.filter((item) => item.done).length
  const checklistAllDone =
    task.checklist.length > 0 && checklistDone === task.checklist.length

  return (
    <>
      <Dialog.Root
        open={open}
        onOpenChange={(next) => {
          if (!next) closeDetail()
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay fixed inset-0 z-40 animate-fade-in" />
          <Dialog.Content
            className="fixed right-0 top-0 z-50 flex h-full w-full max-w-[600px] flex-col border-l border-[var(--border)] bg-[var(--surface)] shadow-2xl animate-slide-in"
            onDrop={handleDrop}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes('Files')) event.preventDefault()
            }}
          >
            <Dialog.Title className="sr-only">{task.title}</Dialog.Title>
            <Dialog.Description className="sr-only">任务详情</Dialog.Description>

            <div className="shrink-0 border-b border-[var(--border)] px-6 pb-4 pt-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={task.status} />
                    <DueBadge task={task} />
                    {project ? <ProjectBadge project={project} /> : null}
                    {task.client ? (
                      <span className="inline-flex max-w-[260px] items-center gap-1 rounded-full bg-[var(--surface-soft)] px-2 py-0.5 text-[11px] text-[var(--muted)]">
                        <UserRound className="h-3 w-3 shrink-0" />
                        <span className="truncate">{task.client}</span>
                      </span>
                    ) : null}
                  </div>
                  <h2 className="mt-2 break-words pr-2 text-[20px] font-semibold leading-8 tracking-tight text-[var(--fg)]">
                    {task.title}
                  </h2>
                </div>
                <Dialog.Close asChild>
                  <Button variant="ghost" size="icon" title="关闭">
                    <X className="h-5 w-5" />
                  </Button>
                </Dialog.Close>
              </div>

              {!editing ? (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {actions.map((item) => (
                    <Button
                      key={item.action}
                      size="sm"
                      variant={item.variant}
                      loading={busyAction === item.action}
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleAction(item.action)}
                    >
                      {item.icon}
                      {item.label}
                    </Button>
                  ))}
                  <span className="mx-1 h-5 w-px bg-[var(--border)]" />
                  <Button size="sm" variant="ghost" onClick={startEditing} disabled={!canEdit}>
                    <Pencil className="h-3.5 w-3.5" />
                    编辑
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-[var(--danger)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    删除
                  </Button>
                </div>
              ) : null}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
              {editing ? (
                <div className="space-y-4">
                  <TaskFields
                    value={form}
                    onChange={(patch) => setForm((current) => ({ ...current, ...patch }))}
                    disabled={saving}
                    autoFocus
                    compact
                  />
                  {formError ? (
                    <p className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
                      {formError}
                    </p>
                  ) : null}
                  <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4">
                    <Button variant="ghost" size="md" onClick={cancelEditing} disabled={saving}>
                      取消
                    </Button>
                    <Button variant="primary" size="md" loading={saving} onClick={() => void save()}>
                      保存修改
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 gap-x-4 gap-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
                    <Field label="项目">{project ? <ProjectBadge project={project} /> : '—'}</Field>
                    <Field label="客户 / 来源">{task.client || '—'}</Field>
                    <Field label="截止">
                      <DueBadge task={task} showIcon={false} />
                    </Field>
                    <Field label="创建时间">{formatTimestamp(task.createdAt) || '—'}</Field>
                    <Field label="开始时间">{formatTimestamp(task.startedAt) || '—'}</Field>
                    <Field label="挂起时间">{formatTimestamp(task.suspendedAt) || '—'}</Field>
                    <Field label="完成时间">{formatTimestamp(task.completedAt) || '—'}</Field>
                  </div>

                  {task.repeatRule ||
                  task.status === 'todo' ||
                  task.status === 'in_progress' ||
                  task.snoozeUntil ? (
                    <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {task.repeatRule ? (
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                            <Repeat className="h-3.5 w-3.5" />
                            重复
                          </div>
                          <div className="mt-2 text-sm font-medium text-[var(--fg)]">
                            {REPEAT_LABELS[task.repeatRule]}
                          </div>
                          <div className="mt-1 text-xs leading-5 text-[var(--muted)]">
                            {nextTask ? (
                              <button
                                type="button"
                                className="text-left text-[var(--primary)] underline-offset-2 hover:underline"
                                onClick={() =>
                                  void useTaskStore.getState().openTaskById(nextTask.id)
                                }
                              >
                                下一次任务：{nextTask.title}
                                {nextTask.dueDate
                                  ? `（${nextTask.dueDate}${
                                      nextTask.dueTime ? ` ${nextTask.dueTime}` : ''
                                    }）`
                                  : ''}
                              </button>
                            ) : task.repeatNextTaskId ? (
                              nextTaskLoading ? (
                                '正在读取下一次任务…'
                              ) : (
                                '下一次任务已删除或不存在'
                              )
                            ) : (
                              '完成后会自动生成下一次任务'
                            )}
                          </div>
                        </div>
                      ) : null}
                      {task.status === 'todo' ||
                      task.status === 'in_progress' ||
                      task.snoozeUntil ? (
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                            <Bell className="h-3.5 w-3.5" />
                            稍后提醒
                          </div>
                          {task.snoozeUntil ? (
                            <div className="mt-2 flex items-center justify-between gap-2 text-xs text-[var(--fg)]">
                              <span>已设置：{formatShortDateTime(task.snoozeUntil)}</span>
                              <button
                                type="button"
                                className="shrink-0 text-[10px] text-[var(--muted)] underline-offset-2 hover:text-[var(--fg)] hover:underline disabled:opacity-50"
                                onClick={() => void handleSnooze(null)}
                                disabled={Boolean(snoozeBusy)}
                              >
                                取消
                              </button>
                            </div>
                          ) : null}
                          {task.status === 'todo' || task.status === 'in_progress' ? (
                            <>
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {SNOOZE_OPTIONS.map((option) => (
                                  <Button
                                    key={option}
                                    size="xs"
                                    variant="secondary"
                                    loading={snoozeBusy === option}
                                    disabled={Boolean(snoozeBusy)}
                                    onClick={() => void handleSnooze(option)}
                                  >
                                    {SNOOZE_LABELS[option]}
                                  </Button>
                                ))}
                              </div>
                              <p className="mt-2 text-[10px] leading-4 text-[var(--muted)]">
                                到时间会重新触发通知；挂起和已完成的任务不会提醒。
                              </p>
                            </>
                          ) : null}
                        </div>
                      ) : null}
                    </section>
                  ) : null}

                  <section>
                    <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      任务内容
                    </h3>
                    <div className="whitespace-pre-wrap break-words rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm leading-6 text-[var(--fg)]">
                      {task.content || '没有填写任务内容'}
                    </div>
                  </section>

                  {task.notes ? (
                    <section>
                      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                        备注
                      </h3>
                      <div className="whitespace-pre-wrap break-words rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-4 text-sm leading-6 text-[var(--fg)]">
                        {task.notes}
                      </div>
                    </section>
                  ) : null}

                  <section>
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                        <ListChecks className="h-3.5 w-3.5" />
                        检查清单
                        {task.checklist.length > 0
                          ? ` (${checklistDone}/${task.checklist.length})`
                          : ''}
                      </h3>
                    </div>
                    <div className="rounded-xl border border-[var(--border)] p-3">
                      {task.checklist.length === 0 ? (
                        <p className="px-1 pb-1 text-xs text-[var(--muted)]">
                          还没有子项，可以把联系客户、备料、上门安装等步骤拆开逐项勾选。
                        </p>
                      ) : (
                        <ul className="space-y-1">
                          {task.checklist.map((item, index) => (
                            <li
                              key={item.id}
                              className="group flex items-center gap-2 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-[var(--surface-hover)]"
                            >
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={item.done}
                                aria-label={`切换子项 ${item.title}`}
                                disabled={Boolean(checklistBusy)}
                                className={cn(
                                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors disabled:opacity-50',
                                  item.done
                                    ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-fg)]'
                                    : 'border-[var(--border-strong)] bg-[var(--surface)] text-transparent'
                                )}
                                onClick={() => void toggleChecklistItem(item)}
                              >
                                <Check className="h-3 w-3" />
                              </button>
                              {editingChecklistId === item.id ? (
                                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                  <input
                                    className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-[var(--fg)] outline-none focus:border-[var(--primary)]"
                                    value={editingChecklistTitle}
                                    onChange={(event) =>
                                      setEditingChecklistTitle(event.target.value)
                                    }
                                    onKeyDown={(event) => {
                                      if (event.key === 'Enter') {
                                        event.preventDefault()
                                        void saveChecklistItem(item)
                                      } else if (event.key === 'Escape') {
                                        setEditingChecklistId(null)
                                        setEditingChecklistTitle('')
                                      }
                                    }}
                                    maxLength={200}
                                    disabled={Boolean(checklistBusy)}
                                    aria-label="编辑子项"
                                    autoFocus
                                  />
                                  <Button
                                    size="xs"
                                    variant="primary"
                                    disabled={Boolean(checklistBusy)}
                                    onClick={() => void saveChecklistItem(item)}
                                  >
                                    保存
                                  </Button>
                                  <Button
                                    size="xs"
                                    variant="ghost"
                                    disabled={Boolean(checklistBusy)}
                                    onClick={() => {
                                      setEditingChecklistId(null)
                                      setEditingChecklistTitle('')
                                    }}
                                  >
                                    取消
                                  </Button>
                                </div>
                              ) : (
                                <>
                                  <span
                                    className={cn(
                                      'min-w-0 flex-1 text-[13px] leading-5',
                                      item.done
                                        ? 'text-[var(--muted)] line-through'
                                        : 'text-[var(--fg)]'
                                    )}
                                  >
                                    {item.title}
                                  </span>
                                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                                    <button
                                      type="button"
                                      title="上移"
                                      aria-label={`上移子项 ${item.title}`}
                                      disabled={index === 0 || Boolean(checklistBusy)}
                                      className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--fg)] disabled:opacity-30"
                                      onClick={() => void moveChecklistItem(item, 'up')}
                                    >
                                      <ArrowUp className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      title="下移"
                                      aria-label={`下移子项 ${item.title}`}
                                      disabled={
                                        index === task.checklist.length - 1 ||
                                        Boolean(checklistBusy)
                                      }
                                      className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--fg)] disabled:opacity-30"
                                      onClick={() => void moveChecklistItem(item, 'down')}
                                    >
                                      <ArrowDown className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      title="编辑子项"
                                      aria-label={`编辑子项 ${item.title}`}
                                      disabled={Boolean(checklistBusy)}
                                      className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--fg)] disabled:opacity-30"
                                      onClick={() => startEditChecklistItem(item)}
                                    >
                                      <Pencil className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      title="删除子项"
                                      aria-label={`删除子项 ${item.title}`}
                                      disabled={Boolean(checklistBusy)}
                                      className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:opacity-30"
                                      onClick={() => void deleteChecklistItem(item)}
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  </div>
                                </>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="mt-2 flex items-center gap-1.5 border-t border-[var(--border)] pt-2">
                        <input
                          className="h-9 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--fg)] outline-none transition placeholder:text-[var(--muted)] focus:border-[var(--primary)] focus:ring-2 focus:ring-teal-500/15 disabled:opacity-50"
                          value={newChecklistTitle}
                          onChange={(event) => setNewChecklistTitle(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault()
                              void addChecklistItem()
                            }
                          }}
                          placeholder="添加子项，例如：联系客户 / 备料 / 上门安装"
                          maxLength={200}
                          disabled={Boolean(checklistBusy)}
                          aria-label="添加子项"
                        />
                        <Button
                          size="xs"
                          variant="secondary"
                          loading={checklistBusy === 'add'}
                          disabled={Boolean(checklistBusy) || !newChecklistTitle.trim()}
                          onClick={() => void addChecklistItem()}
                        >
                          <Plus className="h-3 w-3" />
                          添加
                        </Button>
                      </div>
                    </div>
                    {checklistAllDone && task.status !== 'done' ? (
                      <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-300">
                        <span className="flex items-center gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          清单已全部勾选，是否将任务标记为已完成？
                        </span>
                        <Button
                          size="xs"
                          variant="primary"
                          loading={busyAction === 'complete'}
                          disabled={Boolean(busyAction)}
                          onClick={() => void handleAction('complete')}
                        >
                          标记完成
                        </Button>
                      </div>
                    ) : null}
                  </section>

                  <section>
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                        <ImageIcon className="h-3.5 w-3.5" />
                        截图 {task.screenshots.length > 0 ? `(${task.screenshots.length})` : ''}
                      </h3>
                      <Button
                        size="xs"
                        variant="secondary"
                        loading={uploading}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Plus className="h-3 w-3" />
                        添加截图
                      </Button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        multiple
                        className="hidden"
                        onChange={(event) => {
                          const files = Array.from(event.target.files ?? []).filter((file) =>
                            file.type.startsWith('image/')
                          )
                          event.target.value = ''
                          void handleFiles(files)
                        }}
                      />
                    </div>

                    {task.screenshots.length > 0 ? (
                      <div className="grid grid-cols-2 gap-2">
                        {task.screenshots.map((shot, index) => (
                          <div
                            key={shot.id}
                            className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-soft)]"
                          >
                            <button
                              type="button"
                              className="h-full w-full"
                              onClick={() => setLightboxIndex(index)}
                              title="查看大图"
                            >
                              <img
                                src={shot.thumbUrl}
                                alt=""
                                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                                onError={(event) => {
                                  if (event.currentTarget.dataset.fallback !== '1') {
                                    event.currentTarget.dataset.fallback = '1'
                                    event.currentTarget.src = shot.url
                                  }
                                }}
                              />
                            </button>
                            <button
                              type="button"
                              className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-lg bg-black/45 text-white/85 opacity-0 transition-opacity hover:bg-black/65 group-hover:opacity-100"
                              onClick={() => setConfirmScreenshot(shot)}
                              title="删除截图"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-soft)] px-4 py-8 text-center transition-colors hover:border-[var(--primary)] hover:bg-[var(--primary-soft)]/30"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <ImageIcon className="mb-2 h-6 w-6 text-[var(--muted)]" />
                        <span className="text-xs font-medium text-[var(--fg)]">
                          点击添加截图
                        </span>
                        <span className="mt-1 text-[11px] text-[var(--muted)]">
                          也可以直接 Ctrl+V 粘贴微信截图
                        </span>
                      </button>
                    )}
                    {task.screenshots.length > 0 ? (
                      <p className="mt-2 text-[11px] text-[var(--muted)]">
                        按 Ctrl+V 可以继续追加截图。
                      </p>
                    ) : null}
                  </section>

                  <section>
                    <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      <History className="h-3.5 w-3.5" />
                      活动时间线
                    </h3>
                    {activitiesLoading && activities.length === 0 ? (
                      <div className="rounded-xl border border-[var(--border)] p-4 text-xs text-[var(--muted)]">
                        正在读取活动记录…
                      </div>
                    ) : activities.length === 0 ? (
                      <div className="rounded-xl border border-[var(--border)] p-4 text-xs text-[var(--muted)]">
                        暂无活动记录
                      </div>
                    ) : (
                      <ol className="space-y-2.5 rounded-xl border border-[var(--border)] p-4">
                        {activities.map((activity) => (
                          <li key={activity.id} className="flex gap-2.5 text-xs">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--primary)]" />
                            <div className="min-w-0 flex-1">
                              <div className="text-[var(--fg)]">{describeActivity(activity)}</div>
                              <div className="mt-0.5 font-mono text-[10px] text-[var(--muted)]">
                                {formatTimestamp(activity.createdAt)}
                              </div>
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>
                </div>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <ConfirmDialog
        open={confirmDelete}
        title="删除这个任务？"
        description="任务内容和所有截图会一起删除，删除后 10 秒内可以撤销。"
        confirmLabel="删除"
        danger
        onOpenChange={setConfirmDelete}
        onConfirm={() => void confirmDeleteTask()}
      />

      <ConfirmDialog
        open={Boolean(confirmScreenshot)}
        title="删除这张截图？"
        description="截图文件会从本地删除，无法恢复。"
        confirmLabel="删除"
        danger
        onOpenChange={(next) => {
          if (!next) setConfirmScreenshot(null)
        }}
        onConfirm={() => void removeScreenshot()}
      />

      {lightboxIndex !== null && task.screenshots[lightboxIndex] ? (
        <ScreenshotLightbox
          images={task.screenshots}
          index={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onIndexChange={setLightboxIndex}
        />
      ) : null}
    </>
  )
}
