import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type TaskmindApi, type Unsubscribe } from '../shared/api'
import type { AppSettings } from '../shared/settings'
import type { BallTopTask } from '../shared/types'

function cleanError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error)
  const marker = 'Error: '
  const index = message.lastIndexOf(marker)
  return new Error(index >= 0 ? message.slice(index + marker.length) : message)
}

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  try {
    return (await ipcRenderer.invoke(channel, ...args)) as T
  } catch (error) {
    throw cleanError(error)
  }
}

function subscribe<T>(channel: string, callback: (payload: T) => void): Unsubscribe {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

function subscribeVoid(channel: string, callback: () => void): Unsubscribe {
  const listener = (): void => callback()
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: TaskmindApi = {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node
  },
  tasks: {
    list: (view, projectId = null) => invoke(IPC.tasksList, view, projectId),
    listAll: () => invoke(IPC.tasksListAll),
    counts: (projectId = null) => invoke(IPC.tasksCounts, projectId),
    search: (query) => invoke(IPC.tasksSearch, query),
    suggestProject: (input) => invoke(IPC.tasksSuggestProject, input),
    get: (id) => invoke(IPC.tasksGet, id),
    create: (input) => invoke(IPC.tasksCreate, input),
    createMany: (inputs) => invoke(IPC.tasksCreateMany, inputs),
    update: (id, patch) => invoke(IPC.tasksUpdate, id, patch),
    transition: (id, action) => invoke(IPC.tasksTransition, id, action),
    delete: (id) => invoke(IPC.tasksDelete, id),
    batchTransition: (ids, action) => invoke(IPC.tasksBatchTransition, ids, action),
    batchSetProject: (ids, projectId) => invoke(IPC.tasksBatchProject, ids, projectId),
    batchDelete: (ids) => invoke(IPC.tasksBatchDelete, ids),
    completedBetween: (startIso, endIso) => invoke(IPC.tasksCompletedBetween, startIso, endIso),
    activities: (taskId) => invoke(IPC.tasksActivities, taskId),
    activityBetween: (startIso, endIso) =>
      invoke(IPC.tasksActivityBetween, startIso, endIso),
    snooze: (id, option) => invoke(IPC.tasksSnooze, id, option),
    addChecklistItem: (taskId, title) => invoke(IPC.tasksChecklistAdd, taskId, title),
    updateChecklistItem: (id, patch) => invoke(IPC.tasksChecklistUpdate, id, patch),
    deleteChecklistItem: (id) => invoke(IPC.tasksChecklistDelete, id),
    moveChecklistItem: (id, direction) => invoke(IPC.tasksChecklistMove, id, direction),
    addScreenshot: (taskId, input) => invoke(IPC.tasksAddScreenshot, taskId, input),
    deleteScreenshot: (id) => invoke(IPC.tasksDeleteScreenshot, id)
  },
  projects: {
    list: (includeArchived = false) => invoke(IPC.projectsList, includeArchived),
    create: (input) => invoke(IPC.projectsCreate, input),
    update: (id, patch) => invoke(IPC.projectsUpdate, id, patch),
    delete: (id) => invoke(IPC.projectsDelete, id),
    move: (id, direction) => invoke(IPC.projectsMove, id, direction),
    setArchived: (id, archived) => invoke(IPC.projectsArchive, id, archived)
  },
  undo: {
    restore: (token) => invoke(IPC.undoRestore, token)
  },
  updates: {
    check: () => invoke(IPC.updatesCheck),
    openRelease: () => invoke(IPC.updatesOpenRelease),
    download: () => invoke(IPC.updatesDownload),
    install: () => invoke(IPC.updatesInstall)
  },
  ai: {
    extract: (imageDataUrls) => invoke(IPC.aiExtract, imageDataUrls),
    testConnection: () => invoke(IPC.aiTestConnection),
    setApiKey: (key) => invoke(IPC.aiSetApiKey, key)
  },
  settings: {
    get: () => invoke(IPC.settingsGet),
    update: (patch) => invoke(IPC.settingsUpdate, patch)
  },
  notifications: {
    test: () => invoke(IPC.notificationsTest)
  },
  ball: {
    getTop: () => invoke(IPC.ballGetTop),
    getLayout: () => invoke(IPC.ballGetLayout),
    setExpanded: (expanded) => invoke(IPC.ballSetExpanded, expanded),
    dragStart: () => invoke(IPC.ballDragStart),
    dragEnd: () => invoke(IPC.ballDragEnd),
    openTask: (id) => invoke(IPC.ballOpenTask, id),
    openMain: () => invoke(IPC.ballOpenMain),
    contextMenu: () => invoke(IPC.ballContextMenu),
    resetPosition: () => invoke(IPC.ballResetPosition)
  },
  backup: {
    export: () => invoke(IPC.backupExport),
    import: () => invoke(IPC.backupImport),
    runAuto: () => invoke(IPC.backupRunAuto),
    openDir: () => invoke(IPC.backupOpenDir)
  },
  app: {
    getInfo: () => invoke(IPC.appGetInfo),
    openDataDir: () => invoke(IPC.appOpenDataDir),
    copyText: (text) => invoke(IPC.appCopyText, text),
    saveTextFile: (input) => invoke(IPC.appSaveTextFile, input),
    quit: () => invoke(IPC.appQuit)
  },
  events: {
    onTasksChanged: (callback) => subscribeVoid(IPC.events.tasksChanged, callback),
    onProjectsChanged: (callback) => subscribeVoid(IPC.events.projectsChanged, callback),
    onSettingsChanged: (callback) =>
      subscribe<AppSettings>(IPC.events.settingsChanged, callback),
    onNavigateTask: (callback) => subscribe<string>(IPC.events.navigateTask, callback),
    onOpenAddTask: (callback) => subscribe(IPC.events.openAddTask, callback),
    onOpenSettings: (callback) => subscribeVoid(IPC.events.openSettings, callback),
    onBallData: (callback) => subscribe<BallTopTask[]>(IPC.events.ballData, callback),
    onDayChanged: (callback) => subscribe<string>(IPC.events.dayChanged, callback)
  }
}

contextBridge.exposeInMainWorld('taskmind', api)
