# NotesBar

[English](#english) | [简体中文](#简体中文)

---

## English

Workspace notes in VS Code's **right-hand Secondary Side Bar**, autosaved to `.vscode/notes.md`.

### Features

- **Right-hand sidebar panel**: Uses the `contributes.viewsContainers.secondarySidebar` contribution point available since VS Code 1.106, placing NotesBar in the same in-window Secondary Side Bar as GitHub Copilot Chat.
- **Autosave**: Writes to `<workspace>/.vscode/notes.md` about 500 ms after you stop typing. Pending text is also flushed on blur, when the panel is hidden, with `Ctrl/Cmd+S`, and when the extension shuts down.
- **Follows the workspace**: Shows the note for the active workspace and loads the matching file when the workspace changes.
- **Disabled without a workspace**: The editor, folder selector, and "Open file" action are unavailable when no workspace folder is open, and no file is created.
- **Multi-root workspaces**: Each workspace folder keeps its own `.vscode/notes.md`. A selector appears at the top of the panel and remembers the last folder used.
- **External changes**: Edits made in an editor or another program are reflected in the panel. If unsaved local text exists, autosave stops and a conflict prompt lets you choose which version to keep.
- **Open in editor**: Select "Open file" in the panel to view or edit the same note in a regular editor.
- **English and Simplified Chinese UI**: NotesBar follows the VS Code display language. Chinese locales use Simplified Chinese; all other languages use English.

### Requirements

- VS Code **1.106.0 or later** (`secondarySidebar` view containers were introduced in that release).
- A writable workspace folder for `.vscode/notes.md`.
- Local and remote workspaces are supported through `vscode.workspace.fs`.
- Node.js **22 or later** for building, packaging, and publishing (`@vscode/vsce` 4).

### Installation

#### From a VSIX package

Building the repository creates `notesbar-0.2.0.vsix` in the project root. You can:

1. In the Extensions view, select `...` → **Install from VSIX...**, then choose the file; or
2. Run:

   ```powershell
   code --install-extension .\notesbar-0.2.0.vsix
   ```

#### From source (development)

```powershell
npm install
npm run build
```

Open this repository in VS Code and press `F5` to launch the Extension Development Host.

### Usage

1. Open a folder or workspace in VS Code.
2. Press `Ctrl+Shift+P` (`Cmd+Shift+P` on macOS) and run **NotesBar: Open Workspace Notes**. The panel opens in the right-hand Secondary Side Bar and receives focus. You can also open it from the VS Code Views entry points.
3. Start typing. After about 500 ms the status shows "Autosaved" and the text is written to `.vscode/notes.md`.
4. In a multi-root workspace, use the selector at the top of the panel to choose the folder to sync.

> If you close the panel, run **NotesBar: Open Workspace Notes** again to bring it back; the note for that workspace is preserved. NotesBar does not force the Secondary Side Bar open at startup. If the sidebar is hidden, run **View: Toggle Secondary Side Bar Visibility** first.

### Saving and conflict rules

| Situation | Behavior |
| --- | --- |
| Normal typing | Saves after a 500 ms debounce; each save writes the complete UTF-8 text |
| Blur, panel hidden, or window closed shortly after typing | Pending text is saved immediately |
| No workspace selected | Editor is disabled; no file is read or written |
| Switching workspace folders | Saves the current draft first, then loads `.vscode/notes.md` in the target folder |
| File changed externally, no local changes | Loads the new content from disk automatically |
| File changed externally with unsaved local edits | Stops autosave, shows a conflict, and asks which version to keep |
| File deleted externally, no local changes | Clears the panel; the next edit recreates the file |
| Save failure | Keeps the text, shows an error, and offers Retry |

Notes are UTF-8 plain text saved with a `.md` extension so they also work as Markdown. Line endings are saved as the textarea's standard `\n`.

This repository's `.gitignore` ignores `.vscode/notes.md` so test notes are not committed while developing NotesBar. Adjust that rule in your own project if you want to share workspace notes with your team.

### Project structure

```text
src/
  extension.ts           Extension entry: WebviewView provider and open command
  notesViewProvider.ts   Workspace selection, file I/O, debounced saves, watcher, conflicts, host messages
  html.ts                Webview HTML template and content security policy
  protocol.ts            Host/webview message protocol
  folders.ts             Multi-root workspace folder selection
  i18n.ts                English and Simplified Chinese messages
  webview/main.ts        Panel frontend
media/
  icon.svg / icon.png    Sticky-note and quill icon (SVG source, 128×128 PNG)
  notesbar.svg           24×24 monochrome icon for the sidebar and commands
  main.css               Theme-aware panel styles
package.nls.json         English manifest strings
package.nls.zh-cn.json   Simplified Chinese manifest strings
test/                    Manifest, protocol, folder selection, i18n, and Webview DOM tests
test/integration/        Real VS Code Extension Host end-to-end tests
```

### Development scripts

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Strict TypeScript type checking |
| `npm test` | Type checks, builds, and runs unit and Webview DOM tests |
| `npm run test:integration` | Runs end-to-end tests in a real VS Code Extension Host |
| `npm run test:all` | Runs all of the tests above |
| `npm run build` | Bundles the extension into `dist/` with esbuild (development mode, with source maps) |
| `npm run watch` | Watches sources and rebuilds continuously |
| `npm run package` | Type checks, runs a production build, and creates a `.vsix` package |

### Testing

- `npm test` needs no editor window: Node tests and JSDOM cover manifest contribution points and localization, the message protocol, multi-root folder selection, debounced save requests, sequence acknowledgements that keep stale responses from overwriting new input, conflict actions, the disabled state without a workspace, and English/Chinese UI strings.
- `npm run test:integration` launches two isolated VS Code Extension Development Hosts:
  - Multi-root scenario: autosave, rapid edits followed by an immediate save, switching folders with independent notes, external change sync, both conflict resolution paths, opening the note in an editor, and flushing pending text on shutdown;
  - Empty-window scenario: editing is disabled and input/file actions are ignored without a workspace.
- Integration tests prefer a local VS Code installation, or use the executable from the `NOTESBAR_VSCODE_EXE` environment variable. If neither is available, `@vscode/test-electron` downloads one. A graphical desktop session is required; temporary test windows open and close automatically.
- The file watcher only watches `.vscode/notes.md` in the active folder; it does not poll.

### Automatic publishing

Pushing to `main` or manually running the **Publish Extension** workflow publishes via GitHub OIDC and Visual Studio Marketplace Trusted Publishing, with no PAT stored. The `Infinity-Phantom` publisher needs a Marketplace Trusted Publishing policy matching:

- Repository owner: `Infinity-Phantom`
- Repository: `VSCode-NotesBar`
- Workflow: `publish.yml`
- Environment: `production`

The workflow lives at `.github/workflows/publish.yml` and uses Node.js 22 with `@vscode/vsce` 4+ and `publish --oidc`.

NotesBar uses the current manifest format: `activationEvents` is omitted and VS Code generates `onView:notesbar.notes` automatically; the view type is `webview`. Manifest strings come from `package.nls.json` (English) and `package.nls.zh-cn.json` (Simplified Chinese). The extension-list icon is `media/icon.png`, while the Activity Bar, view, and command use the monochrome `media/notesbar.svg` (themed by VS Code). The `secondarySidebar` contribution point is documented in the [VS Code 1.106 release notes](https://code.visualstudio.com/updates/v1_106#_view-containers-in-secondary-side-bar).

### License

MIT

### Bug reports

Please report bugs through [GitHub Issues](https://github.com/Infinity-Phantom/VSCode-NotesBar/issues).

### Acknowledgements

This VS Code extension was created with the assistance of DeepSeek Harness.

---

## 简体中文

在 VS Code **右侧的 Secondary Side Bar** 中提供工作区笔记输入面板，内容自动保存到当前工作区的 `.vscode/notes.md`。

### 功能

- **右侧边栏面板**：使用 VS Code 1.106 起提供的 `contributes.viewsContainers.secondarySidebar` 贡献点，位置与 GitHub Copilot Chat 所在窗口内右侧栏一致。
- **自动保存**：停止输入约 500ms 后自动写入 `<工作区>/.vscode/notes.md`；失焦、隐藏面板、按 `Ctrl/Cmd+S` 或扩展停用时也会立即保存待写入内容。
- **跟随工作区**：打开哪个工作区，面板就显示该工作区的笔记；切换工作区后自动读取对应的文件。
- **未打开工作区时禁用**：没有工作区文件夹时输入框、文件夹选择和“打开文件”均不可用，也不会创建文件。
- **多根工作区**：有多个工作区文件夹时，面板顶部出现工作区下拉框，每个文件夹各自保存一份 `.vscode/notes.md`，并记住上次选择。
- **外部修改同步**：在编辑器或其他程序中修改笔记后，面板会同步更新；如果本地还有未保存的输入，会停止自动保存并显示冲突提示，由你选择“载入磁盘版本”或“保留我的内容”。
- **在编辑器中打开**：点击面板右上角的“打开文件”，即可在普通编辑器中查看/编辑同一份笔记。
- **英文与简体中文界面**：NotesBar 跟随 VS Code 的显示语言切换。中文区域使用简体中文，其余语言使用英文。

### 环境要求

- VS Code **1.106.0 或更高版本**（`secondarySidebar` 视图容器从该版本开始提供）。
- 工作区文件夹需要可写，用于创建 `.vscode` 目录和其中的笔记文件。
- 支持普通本地工作区和远程工作区；文件读写使用 `vscode.workspace.fs`。
- 从源码开发、打包需要 Node.js **22 或更高版本**（`@vscode/vsce` 4 的要求）。

### 安装

#### 使用 VSIX 安装包

仓库构建后会在根目录生成 `notesbar-0.2.0.vsix`，可以：

1. 在 VS Code 扩展视图中点击 `...` → **Install from VSIX...**，选择该文件；或
2. 运行：

   ```powershell
   code --install-extension .\notesbar-0.2.0.vsix
   ```

#### 从源码运行（开发模式）

```powershell
npm install
npm run build
```

然后在 VS Code 中打开本仓库，按 `F5` 启动扩展开发宿主窗口。

### 使用

1. 用 VS Code 打开一个文件夹或工作区。
2. 按 `Ctrl+Shift+P`（macOS 为 `Cmd+Shift+P`），运行 **NotesBar: 打开工作区笔记**。面板会在窗口右侧的 Secondary Side Bar 中打开并获得焦点。也可以从 VS Code 的视图入口打开。
3. 在文本框中输入内容，等待约 500ms，状态栏会显示“已自动保存”，内容写入工作区的 `.vscode/notes.md`。
4. 多根工作区时，用面板顶部的下拉框切换要同步的文件夹。

> 面板被关闭后，再次运行 **NotesBar: 打开工作区笔记** 即可恢复；对应工作区的笔记不会丢失。为不打扰已有布局，扩展不会在启动时强制展开或抢占右侧栏。如果右侧栏本身被隐藏，可运行 **View: Toggle Secondary Side Bar Visibility**（或“视图 → 外观 → 次要侧边栏”）先将其显示出来。

### 保存与冲突规则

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

### 项目结构

```text
src/
  extension.ts           扩展入口：注册 WebviewView Provider 与打开命令
  notesViewProvider.ts   工作区选择、读写、防抖保存、文件监听、冲突处理、宿主消息
  html.ts                Webview HTML 模板与内容安全策略
  protocol.ts            宿主与 Webview 的消息协议
  folders.ts             多根工作区选择逻辑
  i18n.ts                英文与简体中文文案
  webview/main.ts        面板前端交互
media/
  icon.svg / icon.png    便利贴与羽毛笔插件图标（SVG 源文件、128×128 PNG）
  notesbar.svg           侧边栏与命令使用的 24×24 单色图标
  main.css               面板的主题自适应样式
package.nls.json         英文清单文案
package.nls.zh-cn.json   简体中文清单文案
test/                    清单、协议、文件夹选择、国际化、Webview DOM 测试
test/integration/        真实 VS Code Extension Host 端到端测试
```

### 开发脚本

| 命令 | 作用 |
| --- | --- |
| `npm run typecheck` | TypeScript 严格类型检查 |
| `npm test` | 类型检查、构建并运行单元测试与 Webview DOM 测试 |
| `npm run test:integration` | 在真实 VS Code 的 Extension Host 中运行端到端测试 |
| `npm run test:all` | 依次运行上述全部测试 |
| `npm run build` | 用 esbuild 打包扩展到 `dist/`（开发模式，带 source map） |
| `npm run watch` | 监听源码并持续打包 |
| `npm run package` | 类型检查、生产构建并生成 `.vsix` 安装包 |

### 测试说明

- `npm test` 不需要打开编辑器窗口：使用 Node 测试与 JSDOM 验证清单贡献点及本地化、消息协议、多根工作区选择、输入防抖与保存请求、序号确认（防止旧响应覆盖新输入）、冲突按钮、未打开工作区时的禁用状态，以及英文/中文界面文案。
- `npm run test:integration` 会启动两次隔离的 VS Code Extension Development Host：
  - 多根工作区场景：自动保存、连续快速输入后立即保存、工作区文件夹切换与独立笔记、外部修改同步、冲突的两个解决方向、在编辑器中打开、退出时保存待写入内容；
  - 空窗口场景：确认未打开工作区时不可编辑，输入与文件动作都被忽略。
- 集成测试优先使用本机已安装的 VS Code，也可以通过环境变量 `NOTESBAR_VSCODE_EXE` 指定可执行文件；找不到时会由 `@vscode/test-electron` 下载。该测试需要图形桌面会话，运行时会临时打开并自动关闭测试窗口。
- 文件监听只监听当前文件夹的 `.vscode/notes.md`，不使用轮询。

### 自动发布

推送到 `main` 或手动运行 **Publish Extension** workflow 时，GitHub Actions 会通过 GitHub OIDC 与 Visual Studio Marketplace Trusted Publishing 发布扩展，不需要保存 PAT。发布者 `Infinity-Phantom` 的 Marketplace Trusted Publishing 策略需要与以下信息一致：

- Repository owner：`Infinity-Phantom`
- Repository：`VSCode-NotesBar`
- Workflow：`publish.yml`
- Environment：`production`

workflow 位于 `.github/workflows/publish.yml`，使用 Node.js 22 和 `@vscode/vsce` 4+ 的 `publish --oidc`。

扩展采用最新版清单写法：不显式声明 `activationEvents`，由视图贡献点自动生成 `onView:notesbar.notes` 激活事件；`views` 中的视图类型为 `webview`。清单文案来自 `package.nls.json`（英文）与 `package.nls.zh-cn.json`（简体中文）。扩展列表图标使用 `media/icon.png`，活动栏、视图和命令使用 `media/notesbar.svg` 单色图标（由 VS Code 按主题着色）。`secondarySidebar` 贡献点参考 [VS Code 1.106 发布说明](https://code.visualstudio.com/updates/v1_106#_view-containers-in-secondary-side-bar)。

### 许可

MIT

### Bug 反馈

请到 [GitHub Issues](https://github.com/Infinity-Phantom/VSCode-NotesBar/issues) 反馈 bug。

### 特别说明

本 VS Code 插件由 DeepSeek Harness 辅助生成。
