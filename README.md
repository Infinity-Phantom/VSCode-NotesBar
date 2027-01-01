# NotesBar

在 VS Code **右侧的 Secondary Side Bar** 中提供一个工作区笔记输入面板，输入内容会自动保存到当前工作区的 `.vscode/notes.md`。

## 功能

- **右侧边栏面板**：使用 VS Code 1.106 起提供的 `contributes.viewsContainers.secondarySidebar` 贡献点，位置与 GitHub Copilot Chat 所在窗口内右侧栏一致。
- **自动保存**：停止输入约 500ms 后自动写入 `<工作区>/.vscode/notes.md`；失焦、隐藏面板、按 `Ctrl/Cmd+S` 或扩展停用时也会立即保存。
- **跟随工作区**：打开哪个工作区，面板就显示该工作区的笔记；切换工作区后自动读取对应的文件。
- **未打开工作区时禁用**：没有工作区文件夹时输入框、文件夹选择和“打开文件”均不可用，也不会创建文件。
- **多根工作区**：有多个工作区文件夹时，面板顶部出现工作区下拉框，每个文件夹各自保存一份 `.vscode/notes.md`，并记住上次选择。
- **外部修改同步**：在编辑器或其他程序中修改笔记后，面板会同步更新；如果本地还有未保存的输入，会显示冲突提示，由你选择“载入磁盘版本”或“保留我的内容”。
- **在编辑器中打开**：点击面板右上角的“打开文件”，即可在普通编辑器中查看/编辑同一份笔记。

## 环境要求

- VS Code **1.106.0 或更高版本**（`secondarySidebar` 视图容器从该版本开始提供）。
- 工作区文件夹需要可写，用于创建 `.vscode` 目录和其中的笔记文件。
- 支持普通本地工作区和远程工作区；文件读写使用 `vscode.workspace.fs`。
- 从源码开发、打包需要 Node.js **22 或更高版本**（`@vscode/vsce` 4 的要求）。

## 安装

### 使用 VSIX 安装包

仓库构建后会在根目录生成 `notesbar-0.1.0.vsix`，可以：

1. 在 VS Code 扩展视图中点击 `...` → **Install from VSIX...**，选择该文件；或
2. 运行：

   ```powershell
   code --install-extension .\notesbar-0.1.0.vsix
   ```

### 从源码运行（开发模式）

```powershell
npm install
npm run build
```

然后在 VS Code 中打开本仓库，按 `F5` 启动扩展开发宿主窗口。

## 使用

1. 用 VS Code 打开一个文件夹或工作区。
2. 按 `Ctrl+Shift+P`（macOS 为 `Cmd+Shift+P`），运行 **NotesBar: 打开工作区笔记**。面板会在窗口右侧的 Secondary Side Bar 中打开并获得焦点。也可以从 VS Code 的视图入口打开。
3. 在文本框中输入内容，等待约 500ms，状态栏会显示“已自动保存”，内容写入工作区的 `.vscode/notes.md`。
4. 多根工作区时，用面板顶部的下拉框切换要同步的文件夹。

> 面板被关闭后，再次运行 **NotesBar: 打开工作区笔记** 即可恢复；对应工作区的笔记不会丢失。为不打扰已有布局，扩展不会在启动时强制展开或抢占右侧栏。如果右侧栏本身被隐藏，可运行 **View: Toggle Secondary Side Bar Visibility**（或“视图 → 外观 → 次要侧边栏”）先将其显示出来。

## 保存与冲突规则

| 场景 | 行为 |
| --- | --- |
| 正常输入 | 防抖 500ms 后自动保存；每次保存都是完整 UTF-8 文本 |
| 输入后很快失焦 / 隐藏面板 / 关闭窗口 | 立即执行待保存内容 |
| 未选择工作区 | 编辑框禁用，不读取也不写入文件 |
| 切换工作区文件夹 | 先保存当前草稿，再读取目标文件夹的 `.vscode/notes.md` |
| 文件被外部修改且本地无改动 | 自动载入磁盘上的新内容 |
| 文件被外部修改且本地有未保存改动 | 停止自动保存，提示冲突，由用户选择保留哪一版 |
| 文件被外部删除且本地无改动 | 面板清空，等待下次输入重新创建文件 |
| 保存失败 | 保留输入内容，状态栏显示错误并可点击“重试” |

笔记文件为 UTF-8 纯文本（使用 `.md` 扩展名，方便直接作为 Markdown 查看）。换行按文本框的标准 `\n` 保存。

本仓库的 `.gitignore` 忽略了 `.vscode/notes.md`，避免在开发本扩展时把测试笔记提交进仓库。如果你希望团队共享某个工作区的笔记，可以在目标项目中自行调整忽略规则。

## 项目结构

```text
src/
  extension.ts           扩展入口：注册 WebviewView Provider 与打开命令
  notesViewProvider.ts   工作区选择、读写、防抖保存、文件监听、冲突处理、宿主消息
  html.ts                Webview HTML 模板与内容安全策略
  protocol.ts            宿主与 Webview 的消息协议
  folders.ts             多根工作区选择逻辑
  webview/main.ts        面板前端交互
media/
  icon.svg / icon.png    便利贴与羽毛笔插件图标（SVG 源文件、128×128 PNG）
  notesbar.svg           侧边栏与命令使用的 24×24 单色图标
  main.css               面板的主题自适应样式
test/                    清单、消息协议、文件夹选择、Webview DOM 测试
test/integration/        真实 VS Code Extension Host 端到端测试
```

## 开发脚本

| 命令 | 作用 |
| --- | --- |
| `npm run typecheck` | TypeScript 严格类型检查 |
| `npm test` | 类型检查、构建并运行单元测试与 Webview DOM 测试 |
| `npm run test:integration` | 在真实 VS Code 的 Extension Host 中运行端到端测试 |
| `npm run test:all` | 依次运行上述全部测试 |
| `npm run build` | 用 esbuild 打包扩展到 `dist/`（开发模式，带 source map） |
| `npm run watch` | 监听源码并持续打包 |
| `npm run package` | 类型检查、生产构建并生成 `.vsix` 安装包 |

## 测试说明

- `npm test` 不需要打开编辑器窗口：使用 Node 测试与 JSDOM 验证清单贡献点、消息协议、多根工作区选择、输入防抖与保存请求、序号确认（防止旧响应覆盖新输入）、冲突按钮、未打开工作区时的禁用状态等。
- `npm run test:integration` 会启动两次隔离的 VS Code Extension Development Host：
  - 多根工作区场景：自动保存、连续快速输入后立即保存、工作区文件夹切换与独立笔记、外部修改同步、冲突的两个解决方向、在编辑器中打开、退出时保存待写入内容；
  - 空窗口场景：确认未打开工作区时不可编辑，输入与文件动作都被忽略。
- 集成测试优先使用本机已安装的 VS Code，也可以通过环境变量 `NOTESBAR_VSCODE_EXE` 指定可执行文件；找不到时会由 `@vscode/test-electron` 下载。该测试需要图形桌面会话，运行时会临时打开并自动关闭测试窗口。
- 文件监听只监听当前文件夹的 `.vscode/notes.md`，不使用轮询。

## 自动发布

推送到 `main` 或手动运行 **Publish Extension** workflow 时，GitHub Actions 会通过 GitHub OIDC 与 Visual Studio Marketplace Trusted Publishing 发布扩展，不需要保存 PAT。发布者 `Infinity-Phantom` 的 Marketplace Trusted Publishing 策略需要与以下信息一致：

- Repository owner：`Infinity-Phantom`
- Repository：`VSCode-NotesBar`
- Workflow：`publish.yml`
- Environment：`production`

workflow 位于 `.github/workflows/publish.yml`，使用 Node.js 22 和 `@vscode/vsce` 4+ 的 `publish --oidc`。

扩展采用最新版清单写法：不显式声明 `activationEvents`，由视图贡献点自动生成 `onView:notesbar.notes` 激活事件；`views` 中的视图类型为 `webview`。扩展列表图标使用 `media/icon.png`，活动栏、视图和命令使用 `media/notesbar.svg` 单色图标（由 VS Code 按主题着色）。`secondarySidebar` 贡献点参考 [VS Code 1.106 发布说明](https://code.visualstudio.com/updates/v1_106#_view-containers-in-secondary-side-bar)。

## 许可

MIT

## Bug反馈

请到[GitHub Issues](https://github.com/infinity-phantom/VSCode-NotesBar/issues)反馈bug。

## 特别说明

本VSCode插件由DeepSeek Harness辅助生成
