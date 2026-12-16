# TaskMind

一个面向 Windows 的本地桌面任务管理器：把微信里的客户任务截图粘进来，AI 识别后生成待办，再用桌面浮球盯住最紧急的 3 件。

> Screenshots use fake test data. 仓库和发布包都不包含任何 API Key、本机设置或用户数据。

![任务列表](docs/screenshots/main.jpg)

## 功能

- **截图变任务**：在软件里 `Ctrl+V` 粘贴微信截图，AI 自动提取任务名称、客户、内容、截止日期、时间、备注，所有字段都可以手动修改。
- **AI 多任务提取**：同一张聊天截图里如果有几件独立工作，AI 会拆成多条任务草稿，可逐条编辑后批量创建；同一件事的多条消息和多张截图会合并，重复结果自动去重。
- **多截图综合分析**：一次可以粘贴多张截图，AI 会综合全部截图提取同一个任务；新增或删除截图后会自动重新识别，并保留你手动修改过的字段，必要时可以显式覆盖。
- **任务子项与检查清单**：任务内可以添加、编辑、删除、排序子项并逐项勾选；任务卡片显示清单进度（如 2/5），全部勾选时会明确询问是否将任务标记为已完成。
- **按项目归类**：侧边栏项目列表，点击项目即可筛选项目内任务；添加任务时可直接新建项目并自动关联。系统会优先带出同一客户上次使用的项目，也会根据任务内容做本地匹配，最终仍可手动修改。任务卡片和详情都会显示所属项目。
- **项目整理**：项目支持置顶、上下移动排序、归档和恢复；归档项目隐藏但保留任务关联。还可以一键筛选「未关联项目」的任务。
- **批量操作**：任务列表支持多选，一次完成、挂起、恢复、移动到项目或删除；批量删除有二次确认并支持 10 秒内撤销。
- **全局搜索**：`Ctrl+K` 搜索任务名称、客户、内容、备注和项目名，结果可以直接用键盘上下选择和回车打开。
- **工作小结**：侧边栏打开「本周总结」，按项目汇总完成的任务，并单独列出「推进中（未完成）」的工作；支持自定义日期范围、编辑单个项目的一句话总结后复制，以及预览/编辑/复制整份纯文本或 Markdown 周报，并可导出 Markdown 文件。默认不包含任务内容和备注。
- **CSV 导出**：顶部导出按钮支持任务/项目 CSV，可选字段和全部/当前视图/当前项目范围；CSV 使用 UTF-8 带 BOM 和 CRLF，Excel 打开中文不乱码；默认不导出任务内容、备注和截图。
- **任务时间线**：自动记录创建、开始、挂起、恢复、完成、还原、项目变更、截止时间变更和稍后提醒；任务详情可查看完整活动时间线。
- **重复任务与稍后提醒**：任务支持每天、每周、每月重复，完成时自动生成下一次任务且不会重复生成；未完成任务可设置 10 分钟、1 小时或明天 09:00 的稍后提醒。
- **按紧急度排**：今日待办、未完成、进行中、已完成、挂起五个视图；逾期任务红色标记。
- **完整状态流**：开始 → 进行中；挂起 → 稍后再做；完成 → 已完成；还原 → 回到完成前状态。允许多个任务同时进行中。
- **截图随手看**：一个任务多张截图，详情页缩略图、全屏查看、缩放切换。
- **桌面浮球**：常驻桌面显示最紧急 3 条，点击直接打开任务和截图；可拖动、可调大小、贴边自动缩小吸附。
- **提醒**：每天 09:00 汇总当天到期和逾期任务，设置具体时间的任务到点再提醒；可在设置中关闭。
- **自动备份**：每天自动备份数据库和截图，默认保留最近 7 份，可调整；数据库升级前也会先备份。设置页可查看最近备份、立即备份和打开备份目录。备份导出/导入保留任务子项。
- **检查更新与自动更新**：设置页读取 GitHub 最新 Release；有新版时可尝试下载并通过 `electron-updater` 在用户确认后重启安装，下载或安装失败会回退到发布页手动下载；未签名版本会明确提示 SmartScreen 风险，不静默安装。
- **删除可撤销**：任务和项目删除后 10 秒内可在提示条中撤销；任务截图、子项和项目关联会一起恢复。
- **本地优先**：任务、截图、设置全部保存在本机；API Key 使用 Windows 安全存储加密。
- **其他**：托盘常驻、关闭到托盘、开机自启、单实例、浅色/深色、备份导出/导入。

<p align="center">
  <img src="docs/screenshots/projects.jpg" width="49%" />
  <img src="docs/screenshots/project-dialog.jpg" width="49%" />
</p>

<p align="center">
  <img src="docs/screenshots/search.jpg" width="64%" />
</p>

<p align="center">
  <img src="docs/screenshots/ai-extract.jpg" width="49%" />
  <img src="docs/screenshots/floating-ball.jpg" width="49%" />
</p>

<p align="center">
  <img src="docs/screenshots/settings.jpg" width="49%" />
  <img src="docs/screenshots/dark-mode.jpg" width="49%" />
</p>

## 下载和安装

从 [Releases](https://github.com/ErikeYJ/TaskMind/releases) 下载：

- `TaskMind-*-x64.exe`：Windows x64 安装包
- `TaskMind-*-portable.exe`：免安装绿色版

当前版本没有做代码签名，Windows SmartScreen 可能提示，点击「更多信息 → 仍要运行」即可。安装包是 per-user 安装，不需要管理员权限；卸载默认保留 `%APPDATA%\TaskMind` 里的任务数据。

## 第一次使用

1. 启动 TaskMind，按引导填写 AI Key。
2. 默认服务是 **OpenCode Go**，模型 **`deepseek-v4.1-flash`**，Base URL 已预填；也可以改成任意兼容 OpenAI Chat Completions 的视觉模型接口。
3. 没有 Key 也可以使用：手动添加任务、贴截图、管理状态都不受影响，只是不会自动识别截图。
4. 在微信里截图，回到 TaskMind 按 `Ctrl+V`；确认 AI 结果后点「添加任务」。
5. 需要分类时，可以在左侧项目列表或添加任务窗口里新建项目；之后点项目名即可只看这个项目的任务。项目可以在编辑窗口里置顶、排序或归档。

截图只会发送给你配置的模型服务做识别；任务和截图本身保存在本机。API Key 加密保存在本机，不会写进源码、安装包或备份。

## 数据与隐私

- 数据目录：`%APPDATA%\TaskMind`
- 数据库：`taskmind.db`（SQLite）
- 截图：数据目录下的 `images/`
- 备份：设置页可导出 zip；自动备份保存在数据目录的 `backups/` 下。备份包含任务、项目、截图和设置，但**不包含 API Key**。
- 没有账号、云同步、遥测或远程日志。
- 项目仓库和 Release 产物不包含任何用户配置。

## 开发

环境要求：

- Windows 10/11 x64
- Node.js >= 22
- pnpm 10
- `better-sqlite3` 需要原生模块构建；Windows 上建议安装 Visual Studio Build Tools（C++）和 Python。Release 产物已经包含重建后的原生模块。

常用命令：

```bash
pnpm install
pnpm dev          # 开发模式
pnpm typecheck
pnpm test         # 单元测试
pnpm e2e          # 构建并运行 Electron E2E（可选 AI 联调）
pnpm dist         # 构建 NSIS 安装包 + 绿色版 + 自动更新元数据
```

发布、代码签名与自动更新流程见 [docs/RELEASE.md](docs/RELEASE.md)。

E2E 如果需要真实 AI 识别，设置环境变量（不要提交到仓库）：

```bash
TASKMIND_AI_KEY=... TEST_IMAGE_PATH=... TEST_IMAGE_PATH_2=... pnpm e2e
```

没有 Key 时 E2E 会跳过多模态识别部分，其余流程照常测试。

如果 Electron 下载慢，可以在安装时使用镜像：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ pnpm install
```

### 技术栈

- Electron + electron-vite
- React + TypeScript + Tailwind CSS
- SQLite / better-sqlite3
- Radix UI
- zod
- Vitest + Playwright Electron E2E

### 目录

```text
src/main      Electron 主进程：数据库、AI、提醒、托盘、窗口、IPC
src/preload   类型化 IPC 桥
src/renderer  React 主界面和浮球
src/shared    共享类型、日期解析、状态规则、schema
tests         Vitest 单元测试
scripts       测试图片和 Electron E2E
docs          截图
```

## 当前限制

- 没有云同步、账号体系和手机端。
- AI 识图服务需要支持图片输入；多任务拆分依赖模型判断，创建前请检查草稿。
- 安装包未签名，分享给同事时可能触发 SmartScreen 提示；自动更新同样会打开未签名安装程序，需要用户确认。

## License

[MIT](LICENSE)

Copyright (c) 2026 TaskMind contributors
