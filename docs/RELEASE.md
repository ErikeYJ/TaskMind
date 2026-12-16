# TaskMind 发布、代码签名与自动更新

## 发布产物

每次发布 Windows 版本时，`pnpm dist` 会在 `release/` 下生成：

- `TaskMind-<version>-x64.exe`：NSIS x64 安装包（自动更新使用）
- `TaskMind-<version>-x64.exe.blockmap`：增量更新元数据（建议随 Release 一起上传）
- `latest.yml`：electron-updater 读取的版本与校验信息（**必须上传**）
- `TaskMind-<version>-portable.exe`：免安装绿色版（不参与自动更新）
- `SHA256SUMS.txt`：安装包和绿色版的 SHA256 校验和

`electron-builder.yml` 已配置 GitHub publish（`owner: ErikeYJ`，`repo: TaskMind`，`releaseType: release`）。打包时会把 `app-update.yml` 写入 `resources/`，供已安装的客户端读取；仓库和安装包不包含任何 API Key 或本地任务数据。

## 构建

```bash
# 可选：下载 Electron / NSIS 失败时使用镜像
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ \
ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/ \
pnpm dist
```

构建并验证：

```bash
pnpm typecheck
pnpm test
# 打包版 E2E（可选 AI Key）
E2E_EXECUTABLE=release/win-unpacked/TaskMind.exe pnpm exec node scripts/e2e-smoke.mjs

cd release
sha256sum TaskMind-<version>-x64.exe TaskMind-<version>-portable.exe | sed 's/  / */' > SHA256SUMS.txt
sha256sum -c SHA256SUMS.txt
```

## GitHub Release

```bash
gh release create v<version> \
  --target main \
  --title "TaskMind v<version>" \
  --latest \
  --notes-file <release-notes.md> \
  release/TaskMind-<version>-x64.exe \
  release/TaskMind-<version>-x64.exe.blockmap \
  release/latest.yml \
  release/TaskMind-<version>-portable.exe \
  release/SHA256SUMS.txt
```

`latest.yml` 中的 `path` / `sha512` 必须和上传的安装包一致；缺少 `latest.yml` 时客户端自动更新会失败并回退到发布页。

## 代码签名

当前仓库默认不包含证书，因此生成的安装包未签名：

- Windows SmartScreen 可能提示「未知发布者」，需要点击「更多信息 → 仍要运行」。
- 设置页更新区域会明确提示当前版本未签名，并说明不会静默安装；下载完成后由用户点击「重启并安装更新」。
- 代码签名不会改变应用功能；未签名版本仍可正常手动下载安装。

配置 Authenticode 证书（OV/EV `.pfx`）后，`electron-builder` 会自动签名 exe 和 NSIS 安装包：

```bash
# 本地或 CI 中设置，不要提交到仓库
export CSC_LINK=/path/to/certificate.pfx       # 或 base64 编码内容
export CSC_KEY_PASSWORD=your-cert-password
pnpm dist
```

验证签名（Windows SDK `signtool`）：

```bash
signtool verify /pa /v release/TaskMind-<version>-x64.exe
```

建议同时启用时间戳服务（electron-builder 默认会请求公共时间戳服务）。签名证书和密码只通过 CI Secrets / 本地环境变量传入，不写入仓库、Release 或备份。

## 自动更新流程

- 设置页「检查更新」仍通过 GitHub 公开 Release API 检查版本，不发送任何本地任务、截图或设置。
- 有新版时显示「下载并安装更新」和「打开发布页」入口；下载使用 `electron-updater`，关闭了静默下载/退出自动安装。
- 下载成功后由用户点击「重启并安装更新」，调用非静默安装；任何失败都会提示并保留「打开发布页」手动下载入口。
- 只从公开 GitHub Release 读取 `latest.yml` 和安装包；更新检查失败或断网不会影响应用启动和正常使用。
- 当前版本未签名时，在更新区域明确提示 SmartScreen 风险，不静默更新。

## 体积与内存优化约定

- `dependencies` 只保留主进程运行时需要外部加载的模块（`archiver`、`better-sqlite3`、`electron-updater`、`unzipper`）；React、Radix、图标、`date-fns`、`zod` 等由 electron-vite 打包进 `out/`，放在 `devDependencies`，避免被 electron-builder 重复复制。
- `electron-builder.yml` 限制 `electronLanguages` 为 `zh-CN`/`en-US`，裁剪 `better-sqlite3` 的非 Windows x64 预编译文件、源码和构建产物，并使用 `compression: maximum`。
- 浮球在隐藏时销毁窗口（不再保留 renderer 进程），重新显示时按保存位置/大小创建；隐藏状态下重置位置直接写入设置。
- renderer 导入大于 3 MB 的截图时会先缩放/压缩为 JPEG，关闭添加任务窗口后清空暂存图片状态，降低内存峰值。
- 发布前用 `pnpm test`、开发版/打包版 E2E 和实际安装包大小对比回归。
