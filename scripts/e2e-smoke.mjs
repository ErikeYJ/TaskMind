import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import unzipper from 'unzipper'

const require = createRequire(import.meta.url)
const electronPath = require('electron')
const root = process.cwd()
const artifacts = join(root, 'test-artifacts')
const dataDir = await mkdtemp(join(tmpdir(), 'taskmind-e2e-'))
const imagePath = process.env.TEST_IMAGE_PATH
  ? resolve(process.env.TEST_IMAGE_PATH)
  : join(artifacts, 'ai-input.png')
const secondImagePath = process.env.TEST_IMAGE_PATH_2
  ? resolve(process.env.TEST_IMAGE_PATH_2)
  : join(artifacts, 'ai-input-2.png')
const multiImagePath = process.env.TEST_IMAGE_PATH_MULTI
  ? resolve(process.env.TEST_IMAGE_PATH_MULTI)
  : join(artifacts, 'ai-input-multi.png')
const envAiKey = process.env.TASKMIND_AI_KEY?.trim() ?? ''
const inputAiKey = process.env.E2E_ENTER_KEY?.trim() ?? ''
const hasAiKey = Boolean(envAiKey || inputAiKey)

await mkdir(artifacts, { recursive: true })

let electronApp
const pageErrors = []

function log(message) {
  console.log(`[e2e] ${message}`)
}

async function setClipboardImage(filePath) {
  assert.ok(existsSync(filePath), `test image missing: ${filePath}`)
  const safePath = filePath.replace(/'/g, "''")
  let lastError
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-STA',
          '-Command',
          `$ErrorActionPreference='Stop'; Start-Sleep -Milliseconds 200; Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $img=[System.Drawing.Image]::FromFile('${safePath}'); try { [System.Windows.Forms.Clipboard]::SetImage($img); if (-not [System.Windows.Forms.Clipboard]::ContainsImage()) { throw 'clipboard image missing' } } catch { Write-Error $_.Exception.Message; exit 1 } finally { $img.Dispose() }`
        ],
        { windowsHide: true }
      )
      return
    } catch (error) {
      lastError = error
      await new Promise((resolveWait) => setTimeout(resolveWait, 600))
    }
  }
  throw lastError
}

async function autoBackupFiles() {
  try {
    const entries = await readdir(join(dataDir, 'backups'))
    return entries.filter((name) => name.startsWith('TaskMind-auto-') && name.endsWith('.zip'))
  } catch {
    return []
  }
}

async function waitForAiOutcome(page, dialog, check, label, timeoutMs = 60_000, retries = 1) {
  let attempts = 0
  const deadline = Date.now() + timeoutMs * (retries + 1)
  while (Date.now() < deadline) {
    if (await page.evaluate(check).catch(() => false)) return
    const retryButton = dialog.getByRole('button', { name: '重试识别全部' })
    if (
      attempts < retries &&
      (await retryButton.isVisible().catch(() => false))
    ) {
      attempts += 1
      log(`AI ${label} attempt failed; retrying (${attempts}/${retries})`)
      await retryButton.click().catch(() => {})
      await page.waitForTimeout(800)
      continue
    }
    await page.waitForTimeout(500)
  }
  const screenshot = join(artifacts, `ai-failure-${label}.png`)
  await page.screenshot({ path: screenshot }).catch(() => {})
  const status = await dialog
    .evaluate((element) => (element.textContent || '').slice(0, 1500))
    .catch(() => '')
  throw new Error(
    `AI ${label} did not fill the form. screenshot=${screenshot} status=${status}`
  )
}

async function dismissToasts(page) {
  for (let i = 0; i < 5; i += 1) {
    const button = page.getByRole('button', { name: '关闭提示' }).first()
    if ((await button.count()) === 0) break
    await button.click().catch(() => {})
    await page.waitForTimeout(150)
  }
}

async function stubSaveDialog(targetPath) {
  await electronApp.evaluate(({ dialog }, filePath) => {
    if (!globalThis.__taskmindOrigShowSaveDialog) {
      globalThis.__taskmindOrigShowSaveDialog = dialog.showSaveDialog
    }
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
  }, targetPath)
}

async function restoreSaveDialog() {
  await electronApp.evaluate(({ dialog }) => {
    if (globalThis.__taskmindOrigShowSaveDialog) {
      dialog.showSaveDialog = globalThis.__taskmindOrigShowSaveDialog
      delete globalThis.__taskmindOrigShowSaveDialog
    }
  })
}

async function main() {
  const packagedExecutable = process.env.E2E_EXECUTABLE?.trim()
  log(packagedExecutable ? `launching packaged app: ${packagedExecutable}` : 'launching dev build')
  electronApp = await electron.launch({
    executablePath: packagedExecutable || electronPath,
    args: packagedExecutable ? [] : [root],
    cwd: packagedExecutable ? resolve(packagedExecutable, '..') : root,
    env: {
      ...process.env,
      TASKMIND_DATA_DIR: dataDir,
      TASKMIND_AI_KEY: envAiKey
    },
    timeout: 40_000
  })

  await new Promise((resolveWait) => setTimeout(resolveWait, 1200))
  const windows = electronApp.windows()
  const mainPage = windows.find((page) => !page.url().includes('#/ball'))
  assert(mainPage, 'main window did not open')
  mainPage.setDefaultTimeout(15_000)
  mainPage.on('pageerror', (error) => pageErrors.push(String(error)))

  log(`main window: ${mainPage.url()}`)
  await mainPage.waitForLoadState('domcontentloaded')

  const onboarding = mainPage.getByRole('dialog').filter({ hasText: '欢迎使用 TaskMind' })
  await onboarding.waitFor({ timeout: 20_000 })
  await mainPage.screenshot({ path: join(artifacts, '01-onboarding.png') })
  if (inputAiKey) {
    const keyInput = onboarding.locator('input[type="password"]')
    if ((await keyInput.count()) > 0) {
      await keyInput.fill(inputAiKey)
    }
  }
  await onboarding.getByRole('button', { name: '保存并开始' }).click()
  await onboarding.waitFor({ state: 'hidden', timeout: 15_000 })
  await mainPage.getByText('今日待办', { exact: true }).first().waitFor()
  await mainPage.screenshot({ path: join(artifacts, '02-main-empty.png') })

  log('creating a project and associating a new task')
  await mainPage.getByTitle('新建项目').click()
  const projectDialog = mainPage.getByRole('dialog').filter({ hasText: '新建项目' })
  await projectDialog.waitFor()
  await projectDialog.locator('#project-name').fill('E2E 项目')
  await mainPage.screenshot({ path: join(artifacts, '02a-project-dialog.png') })
  await projectDialog.getByRole('button', { name: '创建项目' }).click()
  await mainPage.getByText('项目已创建').waitFor({ timeout: 15_000 })
  await projectDialog.waitFor({ state: 'hidden' })

  const projectRow = mainPage
    .locator('button')
    .filter({ hasText: 'E2E 项目' })
    .first()
  await projectRow.waitFor({ timeout: 10_000 })
  await projectRow.click()
  await mainPage.getByRole('heading', { name: 'E2E 项目' }).waitFor({ timeout: 10_000 })

  await mainPage.getByRole('button', { name: '添加任务' }).first().click()
  const projectTaskDialog = mainPage.getByRole('dialog').filter({ hasText: '添加任务' })
  await projectTaskDialog.waitFor()
  const selectedProject = await projectTaskDialog
    .locator('#task-project option:checked')
    .textContent()
  assert.equal(selectedProject?.trim(), 'E2E 项目', 'project filter was not the default for the new task')
  await projectTaskDialog.locator('#task-title').fill('E2E 项目任务')
  await projectTaskDialog.locator('#task-client').fill('历史客户')
  await projectTaskDialog.locator('#task-content').fill('这条任务应该在 E2E 项目下。')
  await projectTaskDialog.getByRole('button', { name: '添加任务' }).click()
  await mainPage.getByText('任务已添加').waitFor({ timeout: 15_000 })
  await projectTaskDialog.waitFor({ state: 'hidden' })

  const projectTaskCard = mainPage
    .locator('div[role="button"]')
    .filter({ hasText: 'E2E 项目任务' })
    .first()
  await projectTaskCard.waitFor({ timeout: 10_000 })
  await projectTaskCard.getByText('E2E 项目', { exact: true }).waitFor()
  await dismissToasts(mainPage)
  await mainPage.waitForTimeout(250)
  await mainPage.screenshot({ path: join(artifacts, '03-project-task.png') })

  await projectTaskCard.click()
  const projectTaskDetail = mainPage.getByRole('dialog').filter({ hasText: 'E2E 项目任务' })
  await projectTaskDetail.waitFor({ timeout: 10_000 })
  await projectTaskDetail.getByText('E2E 项目', { exact: true }).first().waitFor()
  await projectTaskDetail.getByRole('button', { name: '关闭' }).click()
  await projectTaskDetail.waitFor({ state: 'hidden' })

  log('editing the project and checking the task badge updates')
  await projectRow.hover()
  await mainPage.getByRole('button', { name: '编辑项目：E2E 项目' }).click()
  const editProjectDialog = mainPage.getByRole('dialog').filter({ hasText: '编辑项目' })
  await editProjectDialog.waitFor()
  await editProjectDialog.locator('#project-name').fill('E2E 项目 2')
  await editProjectDialog.getByRole('button', { name: '保存项目' }).click()
  await mainPage.getByText('项目已保存').waitFor({ timeout: 15_000 })
  await editProjectDialog.waitFor({ state: 'hidden' })
  await mainPage.getByRole('heading', { name: 'E2E 项目 2' }).waitFor({ timeout: 10_000 })
  await projectTaskCard.getByText('E2E 项目 2', { exact: true }).waitFor()
  await dismissToasts(mainPage)

  await mainPage.getByRole('button', { name: '查看全部' }).click()
  await mainPage.getByRole('heading', { name: '未完成' }).waitFor({ timeout: 10_000 })

  log('testing inline project creation and automatic project suggestion')
  await mainPage.getByRole('button', { name: '添加任务' }).first().click()
  const inlineDialog = mainPage.getByRole('dialog').filter({ hasText: '添加任务' })
  await inlineDialog.waitFor()
  await inlineDialog.locator('#task-title').fill('即时项目任务')
  await inlineDialog.getByRole('button', { name: '新建项目' }).click()
  const cancelProjectDialog = mainPage
    .getByRole('dialog')
    .filter({ has: mainPage.locator('#project-name') })
  await cancelProjectDialog.waitFor({ timeout: 10_000 })
  await cancelProjectDialog.getByRole('button', { name: '取消' }).click()
  await cancelProjectDialog.waitFor({ state: 'hidden' })
  assert.equal(
    await inlineDialog.locator('#task-title').inputValue(),
    '即时项目任务',
    'canceling project creation should preserve the task form'
  )

  await inlineDialog.getByRole('button', { name: '新建项目' }).click()
  const createInlineProject = mainPage
    .getByRole('dialog')
    .filter({ has: mainPage.locator('#project-name') })
  await createInlineProject.waitFor({ timeout: 10_000 })
  await createInlineProject.locator('#project-name').fill('即时项目')
  await createInlineProject.getByRole('button', { name: '创建项目' }).click()
  await mainPage.getByText('项目已创建').waitFor({ timeout: 15_000 })
  await createInlineProject.waitFor({ state: 'hidden' })
  await mainPage.waitForFunction(
    () => {
      const select = document.querySelector('#task-project')
      return (
        select instanceof HTMLSelectElement &&
        select.selectedOptions[0]?.textContent?.trim() === '即时项目'
      )
    },
    undefined,
    { timeout: 10_000 }
  )
  await inlineDialog.locator('#task-content').fill('在添加任务时直接新建项目。')
  await inlineDialog.getByRole('button', { name: '添加任务' }).click()
  await mainPage.getByText('任务已添加').waitFor({ timeout: 15_000 })
  await inlineDialog.waitFor({ state: 'hidden' })
  await dismissToasts(mainPage)
  const inlineProjectTask = mainPage
    .locator('div[role="button"]')
    .filter({ hasText: '即时项目任务' })
    .first()
  await inlineProjectTask.waitFor({ timeout: 10_000 })
  await inlineProjectTask.getByText('即时项目', { exact: true }).waitFor()

  log('testing automatic project suggestion and manual override')
  await mainPage.getByRole('button', { name: '添加任务' }).first().click()
  const suggestionDialog = mainPage.getByRole('dialog').filter({ hasText: '添加任务' })
  await suggestionDialog.waitFor()
  await suggestionDialog.locator('#task-client').fill('历史客户')
  await mainPage.waitForFunction(
    () => {
      const select = document.querySelector('#task-project')
      return (
        select instanceof HTMLSelectElement &&
        select.selectedOptions[0]?.textContent?.trim() === 'E2E 项目 2'
      )
    },
    undefined,
    { timeout: 10_000 }
  )
  await suggestionDialog.locator('#task-project').selectOption({ label: '不关联项目' })
  await mainPage.waitForTimeout(900)
  assert.equal(
    await suggestionDialog.locator('#task-project option:checked').textContent(),
    '不关联项目',
    'manual project choice was overridden by a suggestion'
  )
  await suggestionDialog.getByRole('button', { name: '取消' }).click()
  await suggestionDialog.waitFor({ state: 'hidden' })

  log('testing project pinning, archiving and restoration')
  const inlineProjectRow = mainPage
    .locator('button')
    .filter({ hasText: '即时项目' })
    .first()
  await inlineProjectRow.hover()
  await mainPage.getByRole('button', { name: '编辑项目：即时项目' }).click()
  const inlineProjectEdit = mainPage
    .getByRole('dialog')
    .filter({ has: mainPage.locator('#project-name') })
  await inlineProjectEdit.waitFor({ timeout: 10_000 })
  await inlineProjectEdit.getByRole('button', { name: '置顶', exact: true }).click()
  await mainPage.waitForTimeout(400)
  await inlineProjectEdit.getByRole('button', { name: '取消' }).click()
  await inlineProjectEdit.waitFor({ state: 'hidden' })

  const pinnedProjectRow = mainPage
    .locator('button')
    .filter({ hasText: '即时项目' })
    .first()
  const otherProjectRow = mainPage
    .locator('button')
    .filter({ hasText: 'E2E 项目 2' })
    .first()
  const pinnedBox = await pinnedProjectRow.boundingBox()
  const otherBox = await otherProjectRow.boundingBox()
  assert(pinnedBox && otherBox && pinnedBox.y < otherBox.y, 'pinned project was not moved first')

  await pinnedProjectRow.hover()
  await mainPage.getByRole('button', { name: '编辑项目：即时项目' }).click()
  const archiveProjectDialog = mainPage
    .getByRole('dialog')
    .filter({ has: mainPage.locator('#project-name') })
  await archiveProjectDialog.waitFor({ timeout: 10_000 })
  await archiveProjectDialog.getByRole('button', { name: '归档项目' }).click()
  await mainPage.getByText('项目已归档', { exact: true }).waitFor({ timeout: 10_000 })
  await archiveProjectDialog.waitFor({ state: 'hidden' })
  await inlineProjectTask.getByText('即时项目', { exact: true }).waitFor()
  await mainPage.getByRole('button', { name: /已归档 1/ }).click()
  const archivedProjectRow = mainPage.getByTitle('查看或恢复项目：即时项目')
  await archivedProjectRow.waitFor({ timeout: 10_000 })
  await archivedProjectRow.click()
  const restoreProjectDialog = mainPage
    .getByRole('dialog')
    .filter({ has: mainPage.locator('#project-name') })
  await restoreProjectDialog.waitFor({ timeout: 10_000 })
  await restoreProjectDialog.getByRole('button', { name: '恢复项目' }).click()
  await mainPage.getByText('项目已恢复').waitFor({ timeout: 10_000 })
  await restoreProjectDialog.waitFor({ state: 'hidden' })
  await mainPage.getByRole('button', { name: '编辑项目：即时项目' }).waitFor()

  log('testing batch task operations')
  for (const title of ['批量任务 1', '批量任务 2', '批量任务 3', '批量任务 4']) {
    await mainPage.getByRole('button', { name: '添加任务' }).first().click()
    const batchDialog = mainPage.getByRole('dialog').filter({ hasText: '添加任务' })
    await batchDialog.waitFor()
    await batchDialog.locator('#task-title').fill(title)
    await batchDialog.getByRole('button', { name: '添加任务' }).click()
    await mainPage.getByText('任务已添加').waitFor({ timeout: 15_000 })
    await batchDialog.waitFor({ state: 'hidden' })
    await dismissToasts(mainPage)
  }

  await mainPage.getByRole('button', { name: '多选' }).click()
  await mainPage.getByRole('checkbox', { name: '选择任务 批量任务 1' }).click()
  await mainPage.getByRole('checkbox', { name: '选择任务 批量任务 2' }).click()
  await mainPage.getByRole('button', { name: '完成', exact: true }).click()
  await mainPage.getByText('已更新 2 个任务').last().waitFor({ timeout: 15_000 })
  await mainPage.getByRole('button', { name: /已完成/ }).first().click()
  await mainPage.getByRole('heading', { name: '已完成' }).waitFor({ timeout: 10_000 })
  await mainPage
    .locator('div[role="button"]')
    .filter({ hasText: '批量任务 1' })
    .first()
    .waitFor({ timeout: 10_000 })
  await mainPage
    .locator('div[role="button"]')
    .filter({ hasText: '批量任务 2' })
    .first()
    .waitFor({ timeout: 10_000 })
  await mainPage.getByRole('button', { name: /未完成/ }).first().click()
  await mainPage.getByRole('heading', { name: '未完成' }).waitFor({ timeout: 10_000 })

  await mainPage.getByRole('button', { name: '多选' }).click()
  await mainPage.getByRole('checkbox', { name: '选择任务 批量任务 3' }).click()
  await mainPage.getByRole('checkbox', { name: '选择任务 批量任务 4' }).click()
  await mainPage.getByLabel('批量移动到项目').selectOption({ label: '即时项目' })
  await mainPage.getByText('已移动 2 个任务').waitFor({ timeout: 15_000 })
  const batchTask3 = mainPage
    .locator('div[role="button"]')
    .filter({ hasText: '批量任务 3' })
    .first()
  const batchTask4 = mainPage
    .locator('div[role="button"]')
    .filter({ hasText: '批量任务 4' })
    .first()
  await batchTask3.getByText('即时项目', { exact: true }).waitFor({ timeout: 10_000 })
  await batchTask4.getByText('即时项目', { exact: true }).waitFor({ timeout: 10_000 })

  await mainPage.getByRole('button', { name: '多选' }).click()
  await mainPage.getByRole('checkbox', { name: '选择任务 批量任务 3' }).click()
  await mainPage.getByRole('checkbox', { name: '选择任务 批量任务 4' }).click()
  await mainPage.getByRole('button', { name: '删除', exact: true }).click()
  const batchDeleteDialog = mainPage
    .getByRole('dialog')
    .filter({ hasText: '删除选中的 2 个任务？' })
  await batchDeleteDialog.waitFor({ timeout: 10_000 })
  await batchDeleteDialog.getByRole('button', { name: '删除任务' }).click()
  await mainPage.getByText('已删除 2 个任务').waitFor({ timeout: 15_000 })
  await mainPage.getByRole('button', { name: '撤销', exact: true }).click()
  await mainPage.getByText('已恢复 2 个任务').waitFor({ timeout: 15_000 })
  await batchTask3.getByText('即时项目', { exact: true }).waitFor({ timeout: 10_000 })
  await batchTask4.getByText('即时项目', { exact: true }).waitFor({ timeout: 10_000 })

  await mainPage.getByRole('button', { name: '多选' }).click()
  await mainPage.getByRole('checkbox', { name: '选择任务 批量任务 3' }).click()
  await mainPage.getByRole('checkbox', { name: '选择任务 批量任务 4' }).click()
  await mainPage.getByRole('button', { name: '完成', exact: true }).click()
  await mainPage.getByText('已更新 2 个任务').last().waitFor({ timeout: 15_000 })
  await dismissToasts(mainPage)

  log('starting a task to verify the weekly advanced section')
  const progressCard = mainPage
    .locator('div[role="button"]')
    .filter({ hasText: '即时项目任务' })
    .first()
  await progressCard.waitFor({ timeout: 10_000 })
  await progressCard.getByRole('button', { name: '开始' }).click()
  await mainPage.getByText('开始成功').last().waitFor({ timeout: 15_000 })
  await dismissToasts(mainPage)

  log('testing weekly report preview and copy')
  await mainPage.getByRole('button', { name: '本周总结' }).click()
  const weeklyDialog = mainPage.getByRole('dialog').filter({ hasText: '整份周报预览' })
  await weeklyDialog.waitFor({ timeout: 10_000 })
  await weeklyDialog.getByText('批量任务 3', { exact: true }).first().waitFor({ timeout: 10_000 })
  await weeklyDialog.getByText('批量任务 4', { exact: true }).first().waitFor({ timeout: 10_000 })
  await weeklyDialog.getByText('即时项目', { exact: true }).first().waitFor({ timeout: 10_000 })
  await weeklyDialog.getByText('未关联项目', { exact: true }).first().waitFor({ timeout: 10_000 })

  await weeklyDialog.getByRole('button', { name: '复制一句话' }).first().click()
  await mainPage.getByText('已复制到剪贴板').last().waitFor({ timeout: 10_000 })
  await dismissToasts(mainPage)

  await weeklyDialog.getByRole('button', { name: 'Markdown', exact: true }).click()
  await mainPage.waitForTimeout(250)
  const weeklyPreview = weeklyDialog.locator('textarea[aria-label="整份周报预览"]')
  const markdownPreview = await weeklyPreview.inputValue()
  assert.ok(markdownPreview.includes('### 即时项目'), 'weekly report markdown missing project heading')
  assert.ok(markdownPreview.includes('批量任务 3'), 'weekly report markdown missing task')
  assert.ok(
    markdownPreview.includes('## 本周推进（尚未完成）'),
    'weekly report markdown missing advanced section'
  )
  assert.ok(
    markdownPreview.includes('即时项目任务'),
    'weekly report markdown missing advanced task'
  )
  await weeklyDialog.getByText(/推进中（未完成 1 项）/).waitFor({ timeout: 10_000 })
  await weeklyDialog.getByRole('button', { name: '复制整份周报' }).click()
  await mainPage.getByText('已复制到剪贴板').last().waitFor({ timeout: 10_000 })
  await dismissToasts(mainPage)
  await mainPage.waitForTimeout(250)
  await mainPage.screenshot({ path: join(artifacts, '13-weekly-report.png') })

  await weeklyDialog.getByRole('button', { name: '上一周' }).click()
  await weeklyDialog.getByText('上周还没有完成的任务').waitFor({ timeout: 10_000 })
  await weeklyDialog.getByRole('button', { name: '回到本周' }).click()
  await weeklyDialog.getByText('完成 4 项', { exact: true }).waitFor({ timeout: 10_000 })

  const projectSummaryInput = weeklyDialog.getByLabel('即时项目 完成一句话总结')
  await projectSummaryInput.fill('E2E 修改后的一句话')
  await mainPage.waitForTimeout(300)
  const editedPreview = await weeklyPreview.inputValue()
  assert.ok(
    editedPreview.includes('E2E 修改后的一句话'),
    'edited project summary did not update the full report preview'
  )
  assert.ok(
    editedPreview.includes('本周完成了 2 项未关联项目的工作'),
    'editing one project summary changed another project'
  )
  await weeklyDialog.getByRole('button', { name: '恢复默认' }).click()
  await mainPage.waitForTimeout(250)
  const resetPreview = await weeklyPreview.inputValue()
  assert.ok(
    !resetPreview.includes('E2E 修改后的一句话'),
    'restoring default summary failed'
  )

  log('testing weekly custom date range')
  await weeklyDialog.getByRole('button', { name: '自定义范围' }).click()
  const rangeStartInput = weeklyDialog.getByLabel('开始日期')
  const rangeEndInput = weeklyDialog.getByLabel('结束日期')
  await rangeStartInput.waitFor({ timeout: 10_000 })
  await rangeStartInput.fill('2099-01-02')
  await rangeEndInput.fill('2099-01-01')
  await weeklyDialog.getByRole('button', { name: '应用' }).click()
  await weeklyDialog.getByText('开始日期不能晚于结束日期').waitFor({ timeout: 10_000 })
  const todayString = await mainPage.evaluate(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  })
  await rangeStartInput.fill(todayString)
  await rangeEndInput.fill(todayString)
  await weeklyDialog.getByRole('button', { name: '应用' }).click()
  await weeklyDialog.getByText('完成 4 项', { exact: true }).waitFor({ timeout: 10_000 })
  const customPreview = await weeklyPreview.inputValue()
  assert.ok(customPreview.includes('工作小结'), 'custom range preview missing title')
  assert.ok(customPreview.includes('这段时间'), 'custom range preview missing custom wording')
  await weeklyDialog.getByRole('button', { name: '回到本周' }).click()
  await weeklyDialog.getByText('完成 4 项', { exact: true }).waitFor({ timeout: 10_000 })
  await weeklyDialog.getByRole('button', { name: '导出 Markdown 文件' }).waitFor({
    timeout: 10_000
  })

  if (process.env.E2E_TEST_EXPORT === '1') {
    const weeklyMarkdownPath = join(artifacts, 'weekly-e2e.md')
    await rm(weeklyMarkdownPath, { force: true })
    await stubSaveDialog(weeklyMarkdownPath)
    try {
      await weeklyDialog.getByRole('button', { name: '导出 Markdown 文件' }).click()
      await mainPage.getByText('已导出 Markdown 文件').last().waitFor({ timeout: 20_000 })
      const exportedMarkdown = await readFile(weeklyMarkdownPath, 'utf8')
      assert.ok(exportedMarkdown.includes('工作小结'), 'weekly markdown export missing content')
    } finally {
      await restoreSaveDialog()
    }
    await rm(weeklyMarkdownPath, { force: true })
    await dismissToasts(mainPage)
  }

  await weeklyDialog.getByRole('button', { name: '关闭' }).click()
  await weeklyDialog.waitFor({ state: 'hidden' })

  log('adding a manual task')
  await mainPage.getByRole('button', { name: '添加任务' }).first().click()
  const addDialog = mainPage.getByRole('dialog').filter({ hasText: '添加任务' })
  await addDialog.waitFor()
  await addDialog.locator('#task-title').fill('E2E 手动任务')
  await addDialog.locator('#task-client').fill('测试客户')
  await addDialog.locator('#task-content').fill('这是手动添加的测试任务，明天上门。')
  await addDialog.locator('#task-notes').fill('带好工具，提前打电话。')
  await addDialog.getByRole('button', { name: '明天' }).click()
  await addDialog.getByRole('button', { name: '添加任务' }).click()
  await mainPage.getByText('任务已添加').waitFor({ timeout: 15_000 })
  await addDialog.waitFor({ state: 'hidden' })
  await mainPage.screenshot({ path: join(artifacts, '03-task-added.png') })

  log('testing the unassigned project filter')
  await mainPage.getByRole('button', { name: '未关联项目' }).click()
  await mainPage.getByRole('heading', { name: '未关联项目' }).waitFor({ timeout: 10_000 })
  await mainPage
    .locator('div[role="button"]')
    .filter({ hasText: 'E2E 手动任务' })
    .first()
    .waitFor({ timeout: 10_000 })
  await mainPage.getByRole('button', { name: '查看全部' }).click()
  await mainPage.getByRole('heading', { name: '未完成' }).waitFor({ timeout: 10_000 })

  log('testing status transitions')
  const card = mainPage
    .locator('div[role="button"]')
    .filter({ hasText: 'E2E 手动任务' })
    .first()
  await card.getByRole('button', { name: '开始' }).click()
  await mainPage.getByText('开始成功').waitFor({ timeout: 15_000 })
  await mainPage.screenshot({ path: join(artifacts, '04-in-progress.png') })

  await mainPage.getByRole('button', { name: /已完成/ }).first().click()
  // 等待视图切换，此时任务不在这里
  await mainPage.waitForTimeout(400)
  await mainPage.getByRole('button', { name: /未完成/ }).first().click()
  await mainPage.waitForTimeout(500)
  const inProgressCard = mainPage
    .locator('div[role="button"]')
    .filter({ hasText: 'E2E 手动任务' })
    .first()
  await inProgressCard.getByRole('button', { name: '完成' }).click()
  await mainPage.getByText('完成成功').waitFor({ timeout: 15_000 })

  await mainPage.getByRole('button', { name: /已完成/ }).first().click()
  await mainPage.waitForTimeout(500)
  const completedCard = mainPage
    .locator('div[role="button"]')
    .filter({ hasText: 'E2E 手动任务' })
    .first()
  await completedCard.getByRole('button', { name: '还原' }).click()
  await mainPage.getByText('还原成功').waitFor({ timeout: 15_000 })
  await mainPage.screenshot({ path: join(artifacts, '05-restored.png') })

  if (hasAiKey) {
    log('testing clipboard/file paste + multi-image AI extraction')
    await mainPage.getByRole('button', { name: '添加任务' }).first().click()
    const aiDialog = mainPage.getByRole('dialog').filter({ hasText: '添加任务' })
    await aiDialog.waitFor()
    await aiDialog.locator('#task-title').click()
    try {
      await setClipboardImage(imagePath)
      await new Promise((resolveWait) => setTimeout(resolveWait, 350))
      await mainPage.keyboard.press('Control+V')
      log('first screenshot added through the system clipboard')
    } catch {
      log('system clipboard unavailable, using the file picker fallback')
      await aiDialog.locator('input[type="file"]').setInputFiles(imagePath)
    }
    await waitForAiOutcome(
      mainPage,
      aiDialog,
      () => {
        const input = document.querySelector('#task-title')
        return input instanceof HTMLInputElement && input.value.trim().length > 0
      },
      'first-image'
    )

    log('editing the title before adding a second screenshot')
    const manualTitle = 'E2E 手改标题'
    await aiDialog.locator('#task-title').fill(manualTitle)
    await mainPage.waitForTimeout(200)

    log('adding a second screenshot to the same task')
    await aiDialog.locator('input[type="file"]').setInputFiles(secondImagePath)
    await waitForAiOutcome(
      mainPage,
      aiDialog,
      () => {
        const content = document.querySelector('#task-content')
        const notes = document.querySelector('#task-notes')
        const contentValue =
          content instanceof HTMLTextAreaElement ? content.value : ''
        const notesValue = notes instanceof HTMLTextAreaElement ? notes.value : ''
        return contentValue.includes('2468') || notesValue.includes('2468')
      },
      'second-image'
    )
    const preservedTitle = await aiDialog.locator('#task-title').inputValue()
    log(`title after re-recognition: ${preservedTitle}`)
    assert.equal(preservedTitle, manualTitle, 'AI overwrote the manually edited title')
    const overrideButton = aiDialog.getByRole('button', { name: '覆盖手改字段' })
    await overrideButton.waitFor({ timeout: 10_000 })
    await mainPage.waitForTimeout(200)
    await mainPage.screenshot({ path: join(artifacts, '06-ai-manual-preserved.png') })

    log('applying the AI result explicitly over the manual title')
    await overrideButton.click()
    await overrideButton.waitFor({ state: 'hidden', timeout: 10_000 })
    const aiTitle = await aiDialog.locator('#task-title').inputValue()
    log(`AI title after explicit override: ${aiTitle}`)
    assert.ok(aiTitle.length > 2, 'AI did not fill a title')
    assert.notEqual(aiTitle, manualTitle, 'explicit override did not apply the AI title')
    await mainPage.waitForTimeout(300)
    await mainPage.screenshot({ path: join(artifacts, '06-ai-filled.png') })
    await aiDialog.getByRole('button', { name: '添加任务' }).click()
    await mainPage.getByText('任务已添加').waitFor({ timeout: 15_000 })
    await aiDialog.waitFor({ state: 'hidden' })
    await mainPage.waitForTimeout(350)
    await mainPage.screenshot({ path: join(artifacts, '06b-ai-task-added.png') })

    await dismissToasts(mainPage)

    log('testing global search with Ctrl+K')
    await mainPage.keyboard.press('Control+K')
    const searchDialog = mainPage.getByRole('dialog').filter({ hasText: '搜索全部任务' })
    await searchDialog.waitFor({ timeout: 10_000 })
    await searchDialog.locator('#global-search').fill('2468')
    await searchDialog.getByText(aiTitle, { exact: false }).first().waitFor({ timeout: 10_000 })
    await mainPage.waitForTimeout(200)
    await mainPage.screenshot({ path: join(artifacts, '06a-global-search.png') })
    await mainPage.keyboard.press('Enter')
    await searchDialog.waitFor({ state: 'hidden', timeout: 10_000 })

    log('opening AI task detail and screenshot lightbox')
    const aiDetail = mainPage.getByRole('dialog').filter({ hasText: aiTitle })
    await aiDetail.waitFor({ timeout: 10_000 })
    await mainPage.waitForTimeout(300)
    await mainPage.screenshot({ path: join(artifacts, '06c-ai-detail.png') })
    const thumbImage = aiDetail.locator('button[title="查看大图"] img').first()
    await thumbImage.waitFor({ timeout: 10_000 })
    await mainPage.waitForTimeout(500)
    const naturalWidth = await thumbImage.evaluate((image) =>
      image instanceof HTMLImageElement ? image.naturalWidth : 0
    )
    log(`screenshot thumbnail naturalWidth: ${naturalWidth}`)
    assert.ok(naturalWidth > 0, 'screenshot image did not load through taskmind-media')
    const thumbButton = aiDetail.locator('button[title="查看大图"]').first()
    await thumbButton.scrollIntoViewIfNeeded()
    await thumbButton.click({ force: true })
    const lightbox = mainPage.getByRole('dialog', { name: '截图预览' })
    await lightbox.waitFor({ state: 'visible', timeout: 10_000 })
    await mainPage.waitForTimeout(250)
    await mainPage.screenshot({ path: join(artifacts, '06d-lightbox.png') })
    await lightbox.locator('button[title="关闭"]').click()
    await lightbox.waitFor({ state: 'hidden' })
    await mainPage.waitForTimeout(200)

    log('testing task delete undo')
    await aiDetail.getByRole('button', { name: '删除', exact: true }).click()
    const confirmDeleteTask = mainPage
      .getByRole('dialog')
      .filter({ hasText: '删除这个任务？' })
    await confirmDeleteTask.waitFor({ timeout: 10_000 })
    await confirmDeleteTask.getByRole('button', { name: '删除', exact: true }).click()
    await mainPage.getByText('任务已删除').waitFor({ timeout: 10_000 })
    await aiDetail.waitFor({ state: 'hidden' })
    await mainPage.getByRole('button', { name: '撤销', exact: true }).click()
    await mainPage.getByText('任务已恢复').waitFor({ timeout: 10_000 })

    const restoredAiCard = mainPage
      .locator('div[role="button"]')
      .filter({ hasText: aiTitle })
      .first()
    await restoredAiCard.waitFor({ timeout: 10_000 })
    await restoredAiCard.click()
    const restoredAiDetail = mainPage.getByRole('dialog').filter({ hasText: aiTitle })
    await restoredAiDetail.waitFor({ timeout: 10_000 })
    assert.equal(
      await restoredAiDetail.locator('button[title="查看大图"]').count(),
      2,
      'task undo did not restore both screenshots'
    )
    await restoredAiDetail.getByRole('button', { name: '关闭' }).click()
    await restoredAiDetail.waitFor({ state: 'hidden' })
    await mainPage.waitForTimeout(250)
  } else {
    log('no AI key provided, skipping AI paste test')
  }

  log('testing floating ball')
  await new Promise((resolveWait) => setTimeout(resolveWait, 800))
  const ballPage = electronApp.windows().find((page) => page.url().includes('#/ball'))
  assert(ballPage, 'ball window did not open')
  ballPage.setDefaultTimeout(10_000)
  await ballPage.locator('button').first().hover()
  await ballPage.getByText('最紧急', { exact: false }).waitFor({ timeout: 10_000 })
  await ballPage.waitForTimeout(300)
  await ballPage.screenshot({ path: join(artifacts, '07-ball-expanded.png') })

  log('testing ball drag')
  const ballButton = ballPage.locator('button[title^="最紧急"]')
  await ballButton.click()
  await ballPage.getByText('最紧急', { exact: false }).first().waitFor({ state: 'hidden' })
  await ballPage.waitForTimeout(300)
  const beforeBall = await ballPage.evaluate(() => ({ x: window.screenX, y: window.screenY }))
  await ballPage.evaluate(() => window.taskmind.ball.dragStart())
  const cursorOutput = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-STA',
      '-Command',
      'Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $p=[System.Windows.Forms.Cursor]::Position; [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(($p.X-60),($p.Y-30)); Write-Output "$($p.X),$($p.Y)"'
    ],
    { windowsHide: true, encoding: 'utf8' }
  ).trim()
  await ballPage.waitForTimeout(350)
  const dragResult = await ballPage.evaluate(() => window.taskmind.ball.dragEnd())
  assert.equal(dragResult.moved, true, 'dragEnd did not report movement')
  const afterBall = await ballPage.evaluate(() => ({ x: window.screenX, y: window.screenY }))
  log(`ball position ${JSON.stringify(beforeBall)} -> ${JSON.stringify(afterBall)}`)
  assert.ok(
    beforeBall.x !== afterBall.x || beforeBall.y !== afterBall.y,
    'ball did not move after drag'
  )
  const [cursorX, cursorY] = cursorOutput.split(',').map(Number)
  if (Number.isFinite(cursorX) && Number.isFinite(cursorY)) {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-STA',
        '-Command',
        `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${cursorX},${cursorY})`
      ],
      { windowsHide: true }
    )
  }

  log('testing real mouse drag while the urgent panel is open')
  await ballButton.hover()
  await ballPage.getByText('最紧急', { exact: false }).waitFor({ timeout: 10_000 })
  await ballPage.waitForTimeout(300)
  const ballBox = await ballButton.boundingBox()
  assert(ballBox, 'ball button has no bounding box')
  const expandedWindowPos = await ballPage.evaluate(() => ({
    x: window.screenX,
    y: window.screenY
  }))
  const centerX = Math.round(expandedWindowPos.x + ballBox.x + ballBox.width / 2)
  const centerY = Math.round(expandedWindowPos.y + ballBox.y + ballBox.height / 2)
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-STA',
      '-Command',
      `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class MouseSim { [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, IntPtr e); }'; $orig=[System.Windows.Forms.Cursor]::Position; [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${centerX},${centerY}); Start-Sleep -Milliseconds 120; [MouseSim]::mouse_event(0x0002,0,0,0,[IntPtr]::Zero); for ($i=1; $i -le 8; $i++) { [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point((${centerX} - 6*$i),(${centerY} - 3*$i)); Start-Sleep -Milliseconds 20 }; [MouseSim]::mouse_event(0x0004,0,0,0,[IntPtr]::Zero); Start-Sleep -Milliseconds 150; [System.Windows.Forms.Cursor]::Position = $orig`
    ],
    { windowsHide: true }
  )
  await ballPage.waitForTimeout(450)
  await ballPage.getByText('最紧急', { exact: false }).first().waitFor({ state: 'hidden' })
  const collapsedLayout = await ballPage.evaluate(() => window.taskmind.ball.getLayout())
  const collapsedWindowPos = await ballPage.evaluate(() => ({
    x: window.screenX,
    y: window.screenY
  }))
  const collapsedCenterX = collapsedWindowPos.x + collapsedLayout.ballSize / 2
  const collapsedCenterY = collapsedWindowPos.y + collapsedLayout.ballSize / 2
  log(
    `real mouse drag center ${centerX},${centerY} -> ${Math.round(collapsedCenterX)},${Math.round(collapsedCenterY)}`
  )
  assert.equal(collapsedLayout.expanded, false, 'panel did not collapse when dragging')
  assert.ok(
    Math.abs(centerX - collapsedCenterX) > 5 || Math.abs(centerY - collapsedCenterY) > 5,
    'real mouse drag did not move the ball'
  )

  await ballButton.hover()
  await ballPage.getByText('最紧急', { exact: false }).waitFor({ timeout: 10_000 })
  await ballPage.waitForTimeout(250)
  const ballTaskButton = ballPage
    .getByRole('button')
    .filter({ hasText: 'E2E 手动任务' })
    .first()
  await ballTaskButton.click()
  await mainPage.getByRole('dialog').filter({ hasText: 'E2E 手动任务' }).waitFor({
    timeout: 10_000
  })
  await mainPage.screenshot({ path: join(artifacts, '08-ball-navigated.png') })
  await mainPage.getByRole('dialog').getByRole('button', { name: '关闭' }).click()

  log('testing settings dialog')
  await mainPage.getByRole('button', { name: '设置' }).first().click()
  const settingsDialog = mainPage.getByRole('dialog').filter({ hasText: 'AI 识别' })
  await settingsDialog.waitFor({ timeout: 10_000 })
  await mainPage.waitForTimeout(350)
  await mainPage.screenshot({ path: join(artifacts, '09-settings.png') })

  log('testing automatic backup')
  let backups = await autoBackupFiles()
  for (let attempt = 0; attempt < 120 && backups.length === 0; attempt += 1) {
    await new Promise((resolveWait) => setTimeout(resolveWait, 500))
    backups = await autoBackupFiles()
  }
  assert.ok(backups.length > 0, 'startup automatic backup was not created')
  const beforeManual = backups.length
  await settingsDialog.getByRole('button', { name: '立即备份' }).click()
  await mainPage.getByText('自动备份已生成').waitFor({ timeout: 30_000 })
  for (let attempt = 0; attempt < 60; attempt += 1) {
    backups = await autoBackupFiles()
    if (backups.length > beforeManual) break
    await new Promise((resolveWait) => setTimeout(resolveWait, 500))
  }
  assert.ok(backups.length > beforeManual, 'manual automatic backup was not created')
  await settingsDialog.getByText('最近自动备份').waitFor({ timeout: 10_000 })
  await mainPage.waitForTimeout(250)
  await mainPage.screenshot({ path: join(artifacts, '09a-auto-backup.png') })

  if (process.env.E2E_TEST_UPDATES === '1') {
    log('testing update check')
    await settingsDialog.getByRole('button', { name: '检查更新' }).click()
    const updateStatus = settingsDialog
      .getByText(/当前已是最新版本|发现新版本|检查更新失败|暂时没有可用的版本信息|GitHub 请求受限/)
      .first()
    await updateStatus.waitFor({ timeout: 30_000 })
    const updateText = (await updateStatus.textContent())?.trim() ?? ''
    log(`update status: ${updateText}`)
    assert.ok(updateText.length > 0)
    if (updateText.includes('发现新版本')) {
      await settingsDialog.getByRole('button', { name: '打开发布页' }).waitFor()
    }
  }

  const notifyResult = await mainPage.evaluate(() => window.taskmind.notifications.test())
  log(`notification test: ${JSON.stringify(notifyResult)}`)
  assert.equal(notifyResult.ok, true, 'notification test failed')

  log('testing ball size and edge docking')
  await mainPage.evaluate(() => window.taskmind.settings.update({ ball: { dock: 'none' } }))
  await ballPage.waitForTimeout(400)
  await ballPage.evaluate(() => window.taskmind.ball.setExpanded(false))
  await ballPage.waitForTimeout(250)
  const sizeSlider = settingsDialog.locator('input[aria-label="浮球大小"]')
  await sizeSlider.focus()
  await sizeSlider.press('End')
  let currentBallSize = 0
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const current = await mainPage.evaluate(() => window.taskmind.settings.get())
    currentBallSize = current.ball.size
    if (currentBallSize === 120) break
    await new Promise((resolveWait) => setTimeout(resolveWait, 100))
  }
  assert.equal(currentBallSize, 120, 'ball size setting did not update')
  await ballPage.waitForTimeout(500)
  const resizedBall = await ballPage.evaluate(() => ({
    x: window.screenX,
    y: window.screenY,
    size: window.outerWidth,
    screenWidth: screen.availWidth
  }))
  log(`ball size after slider: ${JSON.stringify(resizedBall)}`)
  assert.ok(resizedBall.size >= 110, 'ball window did not resize')

  const startCenterX = Math.round(resizedBall.x + resizedBall.size / 2)
  const startCenterY = Math.round(resizedBall.y + resizedBall.size / 2)
  const dockTargetX = Math.round(resizedBall.screenWidth - 2)
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-STA',
      '-Command',
      `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class MouseSim2 { [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, IntPtr e); }'; $orig=[System.Windows.Forms.Cursor]::Position; [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${startCenterX},${startCenterY}); Start-Sleep -Milliseconds 120; [MouseSim2]::mouse_event(0x0002,0,0,0,[IntPtr]::Zero); for ($i=1; $i -le 10; $i++) { $nx = [int]((${startCenterX} + (${dockTargetX} - ${startCenterX}) * $i / 10)); [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point($nx,${startCenterY}); Start-Sleep -Milliseconds 25 }; [MouseSim2]::mouse_event(0x0004,0,0,0,[IntPtr]::Zero); Start-Sleep -Milliseconds 150; [System.Windows.Forms.Cursor]::Position = $orig`
    ],
    { windowsHide: true }
  )
  await ballPage.waitForTimeout(600)
  const dockedState = await ballPage.evaluate(() => ({
    x: window.screenX,
    y: window.screenY,
    size: window.outerWidth
  }))
  const dockedSettings = await mainPage.evaluate(() => window.taskmind.settings.get())
  log(
    `docked state: ${JSON.stringify(dockedState)} dock=${dockedSettings.ball.dock}`
  )
  assert.equal(dockedSettings.ball.dock, 'right', 'ball did not dock to the right edge')
  assert.ok(dockedState.size < 120, 'docked ball did not shrink')
  await ballPage.screenshot({ path: join(artifacts, '11-ball-docked.png') })

  if (process.env.E2E_TEST_BACKUP === '1') {
    log('testing backup export')
    const backupPath = join(artifacts, 'backup-e2e.zip')
    await rm(backupPath, { force: true })
    await settingsDialog.getByRole('button', { name: '导出备份' }).click()
    await mainPage.waitForTimeout(1000)
    const sendKeysPath = backupPath.replace(/\\/g, '/')
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-STA',
        '-Command',
        `Add-Type -AssemblyName System.Windows.Forms; Start-Sleep -Milliseconds 300; [System.Windows.Forms.SendKeys]::SendWait('%n'); Start-Sleep -Milliseconds 150; [System.Windows.Forms.SendKeys]::SendWait('^a'); [System.Windows.Forms.SendKeys]::SendWait('${sendKeysPath}'); [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')`
      ],
      { windowsHide: true }
    )
    await mainPage.getByText('备份已导出').waitFor({ timeout: 20_000 })
    assert.ok(existsSync(backupPath), 'backup zip was not created')
    const archive = await unzipper.Open.file(backupPath)
    const entryNames = archive.files.map((entry) => entry.path)
    assert.ok(entryNames.includes('taskmind.db'), 'backup missing taskmind.db')
    assert.ok(entryNames.includes('settings.json'), 'backup missing settings.json')
    assert.ok(
      entryNames.some((name) => name.startsWith('images/')),
      'backup missing images'
    )
    log(`backup entries: ${entryNames.slice(0, 6).join(', ')}`)
    await rm(backupPath, { force: true })
  }

  await settingsDialog.getByRole('button', { name: '深色' }).click()
  await mainPage.waitForTimeout(350)
  await settingsDialog.getByRole('button', { name: '完成' }).click()
  await mainPage.waitForTimeout(350)
  await mainPage.screenshot({ path: join(artifacts, '10-main-dark.png') })

  log('testing project delete undo')
  const renamedProjectRow = mainPage
    .locator('button')
    .filter({ hasText: 'E2E 项目 2' })
    .first()
  await renamedProjectRow.hover()
  await mainPage.getByRole('button', { name: '编辑项目：E2E 项目 2' }).click()
  const editRenamedProject = mainPage.getByRole('dialog').filter({ hasText: '编辑项目' })
  await editRenamedProject.waitFor({ timeout: 10_000 })
  await editRenamedProject.getByRole('button', { name: '删除', exact: true }).click()
  const confirmDeleteProject = mainPage
    .getByRole('dialog')
    .filter({ hasText: '删除这个项目？' })
  await confirmDeleteProject.waitFor({ timeout: 10_000 })
  await confirmDeleteProject.getByRole('button', { name: '删除项目' }).click()
  await mainPage.getByText('项目已删除，任务已保留').waitFor({ timeout: 15_000 })
  await mainPage.getByRole('button', { name: /未完成/ }).first().click()
  await mainPage.getByRole('heading', { name: '未完成' }).waitFor({ timeout: 10_000 })
  const preservedProjectTask = mainPage
    .locator('div[role="button"]')
    .filter({ hasText: 'E2E 项目任务' })
    .first()
  await preservedProjectTask.waitFor({ timeout: 10_000 })
  assert.equal(
    await mainPage.getByText('E2E 项目 2', { exact: true }).count(),
    0,
    'project badge remained after deleting the project'
  )
  await mainPage.getByRole('button', { name: '撤销', exact: true }).click()
  await mainPage.getByText('项目已恢复').waitFor({ timeout: 10_000 })
  const restoredProjectRow = mainPage
    .locator('button')
    .filter({ hasText: 'E2E 项目 2' })
    .first()
  await restoredProjectRow.waitFor({ timeout: 10_000 })
  await preservedProjectTask.getByText('E2E 项目 2', { exact: true }).waitFor({
    timeout: 10_000
  })
  await mainPage.screenshot({ path: join(artifacts, '12-project-restored.png') })

  log('testing repeat task, snooze and activity timeline')
  await mainPage.getByRole('button', { name: '添加任务' }).first().click()
  const repeatDialog = mainPage.getByRole('dialog').filter({ hasText: '添加任务' })
  await repeatDialog.waitFor()
  await repeatDialog.locator('#task-title').fill('E2E 重复任务')
  await repeatDialog.locator('#task-client').fill('重复客户')
  await repeatDialog.getByRole('button', { name: '明天' }).click()
  await repeatDialog.locator('#task-repeat').selectOption('weekly')
  await repeatDialog.getByRole('button', { name: '添加任务' }).click()
  await mainPage.getByText('任务已添加').last().waitFor({ timeout: 15_000 })
  await repeatDialog.waitFor({ state: 'hidden' })
  await dismissToasts(mainPage)

  const repeatCard = mainPage
    .locator('div[role="button"]')
    .filter({ hasText: 'E2E 重复任务' })
    .first()
  await repeatCard.waitFor({ timeout: 10_000 })
  await repeatCard.click()
  const repeatDetail = mainPage.getByRole('dialog').filter({ hasText: 'E2E 重复任务' })
  await repeatDetail.waitFor({ timeout: 10_000 })
  await repeatDetail.getByText('活动时间线').waitFor({ timeout: 10_000 })
  await repeatDetail.getByText('创建了任务').waitFor({ timeout: 10_000 })
  await repeatDetail.getByText('每周', { exact: true }).waitFor({ timeout: 10_000 })

  await repeatDetail.getByRole('button', { name: '10 分钟' }).click()
  await mainPage.getByText('已设置稍后提醒：10 分钟').last().waitFor({ timeout: 10_000 })
  await repeatDetail.getByText('已设置：').waitFor({ timeout: 10_000 })
  await dismissToasts(mainPage)
  await mainPage.waitForTimeout(250)
  await mainPage.screenshot({ path: join(artifacts, '14-task-timeline-snooze.png') })
  await repeatDetail.getByRole('button', { name: '取消', exact: true }).click()
  await mainPage.getByText('已取消稍后提醒').last().waitFor({ timeout: 10_000 })
  await dismissToasts(mainPage)
  await repeatDetail.getByRole('button', { name: '关闭' }).click()
  await repeatDetail.waitFor({ state: 'hidden' })

  await repeatCard.getByRole('button', { name: '完成' }).click()
  await mainPage.getByText('完成成功').last().waitFor({ timeout: 15_000 })
  await dismissToasts(mainPage)
  await repeatCard.waitFor({ timeout: 10_000 })
  await repeatCard.click()
  const nextRepeatDetail = mainPage.getByRole('dialog').filter({ hasText: 'E2E 重复任务' })
  await nextRepeatDetail.waitFor({ timeout: 10_000 })
  await nextRepeatDetail.getByText('完成后会自动生成下一次任务').waitFor({ timeout: 10_000 })
  await nextRepeatDetail.getByText('创建了任务').waitFor({ timeout: 10_000 })
  await nextRepeatDetail.getByRole('button', { name: '关闭' }).click()
  await nextRepeatDetail.waitFor({ state: 'hidden' })

  await mainPage.getByRole('button', { name: /已完成/ }).first().click()
  await mainPage.getByRole('heading', { name: '已完成' }).waitFor({ timeout: 10_000 })
  const completedRepeatCard = mainPage
    .locator('div[role="button"]')
    .filter({ hasText: 'E2E 重复任务' })
    .first()
  await completedRepeatCard.waitFor({ timeout: 10_000 })
  await completedRepeatCard.click()
  const originalRepeatDetail = mainPage.getByRole('dialog').filter({ hasText: 'E2E 重复任务' })
  await originalRepeatDetail.waitFor({ timeout: 10_000 })
  await originalRepeatDetail.getByText(/完成了任务/).first().waitFor({ timeout: 10_000 })
  await originalRepeatDetail
    .getByRole('button', { name: /下一次任务：E2E 重复任务/ })
    .waitFor({ timeout: 10_000 })
  await mainPage.waitForTimeout(250)
  await mainPage.screenshot({ path: join(artifacts, '15-repeat-next-task.png') })
  await originalRepeatDetail.getByRole('button', { name: '关闭' }).click()
  await originalRepeatDetail.waitFor({ state: 'hidden' })
  await mainPage.getByRole('button', { name: /未完成/ }).first().click()
  await mainPage.getByRole('heading', { name: '未完成' }).waitFor({ timeout: 10_000 })

  log('testing checklist items, reorder and completion prompt')
  await mainPage.getByRole('button', { name: '添加任务' }).first().click()
  const checklistDialog = mainPage.getByRole('dialog').filter({ hasText: '添加任务' })
  await checklistDialog.waitFor()
  await checklistDialog.locator('#task-title').fill('E2E 清单任务')
  await checklistDialog.locator('#task-client').fill('清单客户')
  await checklistDialog.getByRole('button', { name: '添加任务' }).click()
  await mainPage.getByText('任务已添加').last().waitFor({ timeout: 15_000 })
  await checklistDialog.waitFor({ state: 'hidden' })
  await dismissToasts(mainPage)

  const checklistCard = mainPage
    .locator('div[role="button"]')
    .filter({ hasText: 'E2E 清单任务' })
    .first()
  await checklistCard.waitFor({ timeout: 10_000 })
  await checklistCard.click()
  const checklistDetail = mainPage.getByRole('dialog').filter({ hasText: 'E2E 清单任务' })
  await checklistDetail.waitFor({ timeout: 10_000 })
  const checklistSection = checklistDetail
    .locator('section')
    .filter({ hasText: '检查清单' })
  const addItemInput = checklistDetail.getByLabel('添加子项')
  await addItemInput.fill('联系客户')
  await addItemInput.press('Enter')
  await checklistSection.getByText('联系客户', { exact: true }).waitFor({ timeout: 10_000 })
  await addItemInput.fill('备料')
  await checklistDetail.getByRole('button', { name: '添加', exact: true }).click()
  await checklistSection.getByText('备料', { exact: true }).waitFor({ timeout: 10_000 })
  await addItemInput.fill('上门安装')
  await addItemInput.press('Enter')
  await checklistSection.getByText('上门安装', { exact: true }).waitFor({ timeout: 10_000 })

  await checklistDetail
    .getByRole('button', { name: '编辑子项 备料' })
    .click({ force: true })
  const editItemInput = checklistDetail.getByRole('textbox', {
    name: '编辑子项',
    exact: true
  })
  await editItemInput.fill('准备材料')
  await checklistDetail.getByRole('button', { name: '保存', exact: true }).click()
  await checklistSection.getByText('准备材料', { exact: true }).waitFor({ timeout: 10_000 })

  await checklistDetail
    .getByRole('button', { name: '上移子项 上门安装' })
    .click({ force: true })
  await mainPage.waitForTimeout(300)
  const reordered = await checklistSection.locator('li').allTextContents()
  assert.ok(
    reordered[1].includes('上门安装') && reordered[2].includes('准备材料'),
    `checklist reorder failed: ${JSON.stringify(reordered)}`
  )

  await checklistDetail
    .getByRole('button', { name: '删除子项 准备材料' })
    .click({ force: true })
  await mainPage.waitForTimeout(300)
  assert.equal(
    await checklistSection.getByText('准备材料', { exact: true }).count(),
    0,
    'checklist delete failed'
  )

  await checklistDetail
    .getByRole('checkbox', { name: '切换子项 联系客户' })
    .click()
  await mainPage.waitForFunction(() => {
    const checkbox = document.querySelector('[aria-label="切换子项 联系客户"]')
    return checkbox?.getAttribute('aria-checked') === 'true'
  })
  await mainPage.waitForTimeout(250)
  await mainPage.screenshot({ path: join(artifacts, '16-checklist.png') })
  await checklistDetail.getByRole('button', { name: '关闭' }).click()
  await checklistDetail.waitFor({ state: 'hidden' })
  await checklistCard.getByText('1/2', { exact: true }).waitFor({ timeout: 10_000 })

  await checklistCard.click()
  const checklistDetailAgain = mainPage
    .getByRole('dialog')
    .filter({ hasText: 'E2E 清单任务' })
  await checklistDetailAgain.waitFor({ timeout: 10_000 })
  await checklistDetailAgain
    .getByRole('checkbox', { name: '切换子项 上门安装' })
    .click()
  await checklistDetailAgain
    .getByText('清单已全部勾选，是否将任务标记为已完成？')
    .waitFor({ timeout: 10_000 })
  await checklistDetailAgain.getByRole('button', { name: '标记完成' }).click()
  await mainPage.getByText('完成成功').last().waitFor({ timeout: 15_000 })
  await dismissToasts(mainPage)
  await checklistDetailAgain.getByRole('button', { name: '关闭' }).click()
  await checklistDetailAgain.waitFor({ state: 'hidden' })
  await checklistCard.waitFor({ state: 'hidden', timeout: 10_000 })

  log('testing export dialog and CSV options')
  await mainPage.getByRole('button', { name: '导出数据' }).click()
  const exportDialog = mainPage.getByRole('dialog').filter({ hasText: '导出字段' })
  await exportDialog.waitFor({ timeout: 10_000 })
  await exportDialog.getByText('任务 CSV', { exact: true }).waitFor({ timeout: 10_000 })
  const contentOption = exportDialog.getByLabel('任务内容（可选）')
  const notesOption = exportDialog.getByLabel('备注（可选）')
  assert.equal(await contentOption.isChecked(), false, 'task content should be off by default')
  assert.equal(await notesOption.isChecked(), false, 'task notes should be off by default')
  await contentOption.check()
  assert.equal(await contentOption.isChecked(), true)
  await contentOption.uncheck()

  await exportDialog.getByRole('button', { name: '项目 CSV' }).click()
  await exportDialog.getByLabel('项目名称').waitFor({ timeout: 10_000 })
  await exportDialog.getByRole('button', { name: '任务 CSV' }).click()
  await contentOption.waitFor({ timeout: 10_000 })

  if (process.env.E2E_TEST_EXPORT === '1') {
    const csvPath = join(artifacts, 'export-e2e.csv')
    await rm(csvPath, { force: true })
    await stubSaveDialog(csvPath)
    try {
      await exportDialog.getByRole('button', { name: '导出任务 CSV' }).click()
      await mainPage.getByText('已导出任务 CSV').last().waitFor({ timeout: 20_000 })
      const csvContent = await readFile(csvPath, 'utf8')
      assert.equal(csvContent.charCodeAt(0), 0xfeff, 'CSV export missing UTF-8 BOM')
      assert.ok(csvContent.includes('任务名称'), 'CSV export missing header')
      assert.ok(csvContent.includes('E2E 清单任务'), 'CSV export missing task')
    } finally {
      await restoreSaveDialog()
    }
    await rm(csvPath, { force: true })
    await exportDialog.waitFor({ state: 'hidden', timeout: 10_000 })
  } else {
    await exportDialog.getByRole('button', { name: '关闭' }).click()
    await exportDialog.waitFor({ state: 'hidden' })
  }
  await dismissToasts(mainPage)

  if (hasAiKey && existsSync(multiImagePath)) {
    log('testing AI multi-task extraction')
    await mainPage.getByRole('button', { name: '添加任务' }).first().click()
    const multiDialog = mainPage.getByRole('dialog').filter({ hasText: '添加任务' })
    await multiDialog.waitFor()
    await multiDialog.locator('input[type="file"]').setInputFiles(multiImagePath)
    await waitForAiOutcome(
      mainPage,
      multiDialog,
      () => {
        const inputs = Array.from(
          document.querySelectorAll('input[id^="draft-"][id$="-title"]')
        )
        return (
          inputs.length >= 2 &&
          inputs.slice(0, 2).every((input) => input instanceof HTMLInputElement && input.value.trim().length > 0)
        )
      },
      'multi-task',
      60_000,
      2
    )
    const multiCount = await multiDialog
      .locator('input[id^="draft-"][id$="-title"]')
      .count()
    log(`AI multi-task drafts: ${multiCount}`)
    assert.ok(multiCount >= 2, 'AI did not split the screenshot into multiple task drafts')
    const editedDraftTitle = 'E2E 多任务第二条'
    await multiDialog.locator('#draft-1-title').fill(editedDraftTitle)
    await mainPage.waitForTimeout(250)
    await mainPage.screenshot({ path: join(artifacts, '17-ai-multi-drafts.png') })
    await multiDialog
      .getByRole('button', { name: new RegExp(`^添加 ${multiCount} 个任务$`) })
      .click()
    await mainPage
      .getByText(`已添加 ${multiCount} 个任务`)
      .last()
      .waitFor({ timeout: 20_000 })
    await multiDialog.waitFor({ state: 'hidden' })
    await dismissToasts(mainPage)
    await mainPage
      .locator('div[role="button"]')
      .filter({ hasText: editedDraftTitle })
      .first()
      .waitFor({ timeout: 10_000 })
  } else if (hasAiKey) {
    log('multi-task test image missing, skipping multi-task AI test')
  }

  log('testing ball hide/show lifecycle')
  await mainPage.evaluate(() => window.taskmind.settings.update({ ball: { visible: false } }))
  await mainPage.waitForTimeout(700)
  assert.equal(
    electronApp.windows().filter((w) => !w.isClosed() && w.url().includes('#/ball')).length,
    0,
    'ball window was not destroyed when hidden'
  )
  await mainPage.evaluate(() => window.taskmind.settings.update({ ball: { visible: true } }))
  await mainPage.waitForTimeout(1500)
  const recreatedBall = electronApp
    .windows()
    .find((w) => !w.isClosed() && w.url().includes('#/ball'))
  assert.ok(recreatedBall, 'ball window was not recreated when enabled')
  recreatedBall.setDefaultTimeout(10_000)
  await recreatedBall.locator('button').first().hover()
  await recreatedBall.getByText('最紧急', { exact: false }).waitFor({ timeout: 10_000 })
  await recreatedBall.locator('button').first().click().catch(() => {})

  assert.deepEqual(pageErrors, [], `renderer errors: ${pageErrors.join('\n')}`)
  log('E2E smoke test passed')
}

try {
  await main()
} finally {
  if (electronApp) {
    await electronApp.close().catch(() => {})
  }
  await rm(dataDir, { recursive: true, force: true }).catch(() => {})
}
