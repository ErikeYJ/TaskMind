import type { AppSettings, SettingsPatch } from './settings'
import type {
  AiConnectionResult,
  AiExtractionResult,
  AppInfo,
  BackupResult,
  BallLayout,
  BallTopTask,
  BatchDeleteResult,
  BatchTaskResult,
  CreateProjectInput,
  CreateTaskInput,
  DeleteUndoResult,
  ImportResult,
  Project,
  ProjectSuggestion,
  ScreenshotInput,
  ScreenshotMeta,
  SaveTextFileInput,
  SaveTextFileResult,
  SnoozeOption,
  Task,
  TaskAction,
  TaskActivity,
  TaskActivityEntry,
  TaskCounts,
  TaskView,
  SuggestProjectInput,
  UndoResult,
  UpdateCheckResult,
  UpdateChecklistItemInput,
  UpdateDownloadResult,
  UpdateInstallResult,
  UpdateOpenResult,
  UpdateProjectInput,
  UpdateTaskInput
} from './types'

export const IPC = {
  tasksList: 'tasks:list',
  tasksListAll: 'tasks:listAll',
  tasksCounts: 'tasks:counts',
  tasksSearch: 'tasks:search',
  tasksSuggestProject: 'tasks:suggestProject',
  tasksBatchTransition: 'tasks:batchTransition',
  tasksBatchProject: 'tasks:batchProject',
  tasksBatchDelete: 'tasks:batchDelete',
  tasksCompletedBetween: 'tasks:completedBetween',
  tasksActivities: 'tasks:activities',
  tasksActivityBetween: 'tasks:activityBetween',
  tasksSnooze: 'tasks:snooze',
  tasksChecklistAdd: 'tasks:checklistAdd',
  tasksChecklistUpdate: 'tasks:checklistUpdate',
  tasksChecklistDelete: 'tasks:checklistDelete',
  tasksChecklistMove: 'tasks:checklistMove',
  projectsList: 'projects:list',
  projectsCreate: 'projects:create',
  projectsUpdate: 'projects:update',
  projectsDelete: 'projects:delete',
  projectsMove: 'projects:move',
  projectsArchive: 'projects:archive',
  tasksGet: 'tasks:get',
  tasksCreate: 'tasks:create',
  tasksCreateMany: 'tasks:createMany',
  tasksUpdate: 'tasks:update',
  tasksTransition: 'tasks:transition',
  tasksDelete: 'tasks:delete',
  tasksAddScreenshot: 'tasks:addScreenshot',
  tasksDeleteScreenshot: 'tasks:deleteScreenshot',
  aiExtract: 'ai:extract',
  aiTestConnection: 'ai:testConnection',
  aiSetApiKey: 'ai:setApiKey',
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  notificationsTest: 'notifications:test',
  ballGetTop: 'ball:getTop',
  ballGetLayout: 'ball:getLayout',
  ballSetExpanded: 'ball:setExpanded',
  ballDragStart: 'ball:dragStart',
  ballDragEnd: 'ball:dragEnd',
  ballOpenTask: 'ball:openTask',
  ballOpenMain: 'ball:openMain',
  ballContextMenu: 'ball:contextMenu',
  ballResetPosition: 'ball:resetPosition',
  backupExport: 'backup:export',
  backupImport: 'backup:import',
  backupRunAuto: 'backup:runAuto',
  backupOpenDir: 'backup:openDir',
  undoRestore: 'undo:restore',
  updatesCheck: 'updates:check',
  updatesOpenRelease: 'updates:openRelease',
  updatesDownload: 'updates:download',
  updatesInstall: 'updates:install',
  appGetInfo: 'app:getInfo',
  appCopyText: 'app:copyText',
  appSaveTextFile: 'app:saveTextFile',
  appOpenDataDir: 'app:openDataDir',
  appQuit: 'app:quit',
  events: {
    tasksChanged: 'event:tasksChanged',
    projectsChanged: 'event:projectsChanged',
    settingsChanged: 'event:settingsChanged',
    navigateTask: 'event:navigateTask',
    openAddTask: 'event:openAddTask',
    openSettings: 'event:openSettings',
    ballData: 'event:ballData',
    dayChanged: 'event:dayChanged'
  }
} as const

export type Unsubscribe = () => void

export interface OpenAddTaskPayload {
  imageDataUrl?: string
}

export interface TaskmindApi {
  platform: string
  versions: {
    electron: string
    chrome: string
    node: string
  }
  tasks: {
    list(view: TaskView, projectId?: string | null): Promise<Task[]>
    listAll(): Promise<Task[]>
    counts(projectId?: string | null): Promise<TaskCounts>
    search(query: string): Promise<Task[]>
    suggestProject(input: SuggestProjectInput): Promise<ProjectSuggestion | null>
    get(id: string): Promise<Task | null>
    create(input: CreateTaskInput): Promise<Task>
    createMany(inputs: CreateTaskInput[]): Promise<Task[]>
    update(id: string, patch: UpdateTaskInput): Promise<Task>
    transition(id: string, action: TaskAction): Promise<Task>
    delete(id: string): Promise<DeleteUndoResult>
    batchTransition(ids: string[], action: TaskAction): Promise<BatchTaskResult>
    batchSetProject(ids: string[], projectId: string | null): Promise<BatchTaskResult>
    batchDelete(ids: string[]): Promise<BatchDeleteResult>
    completedBetween(startIso: string, endIso: string): Promise<Task[]>
    activities(taskId: string): Promise<TaskActivity[]>
    activityBetween(startIso: string, endIso: string): Promise<TaskActivityEntry[]>
    snooze(id: string, option: SnoozeOption | null): Promise<Task>
    addChecklistItem(taskId: string, title: string): Promise<Task>
    updateChecklistItem(id: string, patch: UpdateChecklistItemInput): Promise<Task>
    deleteChecklistItem(id: string): Promise<Task>
    moveChecklistItem(id: string, direction: 'up' | 'down'): Promise<Task>
    addScreenshot(taskId: string, input: ScreenshotInput): Promise<ScreenshotMeta>
    deleteScreenshot(id: string): Promise<void>
  }
  projects: {
    list(includeArchived?: boolean): Promise<Project[]>
    create(input: CreateProjectInput): Promise<Project>
    update(id: string, patch: UpdateProjectInput): Promise<Project>
    delete(id: string): Promise<DeleteUndoResult>
    move(id: string, direction: 'up' | 'down'): Promise<void>
    setArchived(id: string, archived: boolean): Promise<Project>
  }
  undo: {
    restore(token: string): Promise<UndoResult>
  }
  updates: {
    check(): Promise<UpdateCheckResult>
    openRelease(): Promise<UpdateOpenResult>
    download(): Promise<UpdateDownloadResult>
    install(): Promise<UpdateInstallResult>
  }
  ai: {
    extract(imageDataUrls: string[]): Promise<AiExtractionResult>
    testConnection(): Promise<AiConnectionResult>
    setApiKey(key: string): Promise<{ ok: boolean; message: string }>
  }
  settings: {
    get(): Promise<AppSettings>
    update(patch: SettingsPatch): Promise<AppSettings>
  }
  notifications: {
    test(): Promise<{ ok: boolean; message: string }>
  }
  ball: {
    getTop(): Promise<BallTopTask[]>
    getLayout(): Promise<BallLayout>
    setExpanded(expanded: boolean): Promise<BallLayout>
    dragStart(): Promise<void>
    dragEnd(): Promise<{ moved: boolean }>
    openTask(id: string): Promise<void>
    openMain(): Promise<void>
    contextMenu(): Promise<void>
    resetPosition(): Promise<void>
  }
  backup: {
    export(): Promise<BackupResult>
    import(): Promise<ImportResult>
    runAuto(): Promise<BackupResult>
    openDir(): Promise<BackupResult>
  }
  app: {
    getInfo(): Promise<AppInfo>
    openDataDir(): Promise<void>
    copyText(text: string): Promise<void>
    saveTextFile(input: SaveTextFileInput): Promise<SaveTextFileResult>
    quit(): Promise<void>
  }
  events: {
    onTasksChanged(callback: () => void): Unsubscribe
    onProjectsChanged(callback: () => void): Unsubscribe
    onSettingsChanged(callback: (settings: AppSettings) => void): Unsubscribe
    onNavigateTask(callback: (taskId: string) => void): Unsubscribe
    onOpenAddTask(callback: (payload: OpenAddTaskPayload) => void): Unsubscribe
    onOpenSettings(callback: () => void): Unsubscribe
    onBallData(callback: (tasks: BallTopTask[]) => void): Unsubscribe
    onDayChanged(callback: (today: string) => void): Unsubscribe
  }
}
