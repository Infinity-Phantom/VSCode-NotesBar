# NotesBar

[English](#english) | [简体中文](#简体中文)

---

## English

Workspace notes in VS Code's **right-hand Secondary Side Bar**, written in a Typora-style Markdown editor and autosaved to `.vscode/notes.md`.

### Features

- **Right-hand sidebar panel**: Uses the `contributes.viewsContainers.secondarySidebar` contribution point available since VS Code 1.106, placing NotesBar in the same in-window Secondary Side Bar as GitHub Copilot Chat.
- **Typora-style Markdown editor**: Headings, bullet and ordered lists, task lists, tables, blockquotes, code blocks, links, and emphasis are rendered directly in the panel, and you edit the rendered content in place. The note is still stored as plain Markdown in `.vscode/notes.md`.
- **Bulleted lines on Enter**: Pressing `Enter` starts a new `- ` bullet line by default, including on an empty bullet line. Code blocks, ordered lists, and task lists keep their native Enter behavior. Press `Backspace` at the start of a bullet line to remove its bullet and turn it back into a normal paragraph.
- **Configurable autosave**: Saves after a delay (default 500 ms) that can be changed in VS Code settings. Pending text is also flushed on blur, when the panel is hidden, with `Ctrl/Cmd+S`, and when the extension shuts down.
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

Building the repository creates `notesbar-0.3.0.vsix` in the project root. You can:

1. In the Extensions view, select `...` → **Install from VSIX...**, then choose the file; or
2. Run:

   ```powershell
   code --install-extension .\notesbar-0.3.0.vsix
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
3. Click into the editor and start typing. Markdown is rendered as you edit; Markdown input shortcuts such as `# ` for a heading, `**bold**`, or `- ` still work.
4. Press `Enter` to start a new `- ` bullet line. To remove a bullet, place the caret at the start of that line and press `Backspace`; the line becomes a normal paragraph. Shift+Enter inserts a line break within the current block.
5. In a multi-root workspace, use the selector at the top of the panel to choose the folder to sync.

> If you close the panel, run **NotesBar: Open Workspace Notes** again to bring it back; the note for that workspace is preserved. NotesBar does not force the Secondary Side Bar open at startup. If the sidebar is hidden, run **View: Toggle Secondary Side Bar Visibility** first.

### Settings

NotesBar contributes two settings. They are stored as JSON in VS Code's user or workspace `settings.json` (JSONC is supported), take effect immediately without reloading the window, and are also available in the Settings UI by searching for **NotesBar**.

```json
{
  "notesbar.autosaveDelay": 800,
  "notesbar.bulletOnNewLine": true
}
```

| Setting | Default | Description |
| --- | --- | --- |
| `notesbar.autosaveDelay` | `500` | Delay in milliseconds after typing before the note is saved automatically. `0` saves immediately. Valid range: `0` to `60000`. |
| `notesbar.bulletOnNewLine` | `true` | When enabled, pressing `Enter` starts a new `- ` bullet line by default (except inside code blocks, ordered lists, and task lists). Press `Backspace` at the start of a bullet line to remove its bullet. |

If a workspace JSON file contains an invalid value for one of these settings, NotesBar safely falls back to the default (`500` and `true`).

### Saving and conflict rules

| Situation | Behavior |
| --- | --- |
| Normal typing | Saves after the configured `notesbar.autosaveDelay` debounce (default 500 ms); each save writes the complete UTF-8 Markdown |
| Blur, panel hidden, or window closed shortly after typing | Pending text is saved immediately |
| No workspace selected | Editor is disabled; no file is read or written |
| Switching workspace folders | Saves the current draft first, then loads `.vscode/notes.md` in the target folder |
| File changed externally, no local changes | Loads the new content from disk automatically |
| File changed externally with unsaved local edits | Stops autosave, shows a conflict, and asks which version to keep |
| File deleted externally, no local changes | Clears the panel; the next edit recreates the file |
| Save failure | Keeps the text, shows an error, and offers Retry |

Notes are UTF-8 Markdown saved with a `.md` extension. The rich editor reads and writes that same file. Supported Markdown includes paragraphs, headings, bold/italic/strikethrough, links, bullet and ordered lists, task lists, blockquotes, inline code and fenced code blocks, horizontal rules, and tables. Markdown serialization can normalize spacing and table column widths when saving.

This repository's `.gitignore` ignores `.vscode/notes.md` so test notes are not committed while developing NotesBar. Adjust that rule in your own project if you want to share workspace notes with your team.

### Project structure

```text
src/
  extension.ts           Extension entry: WebviewView provider and open command
  notesViewProvider.ts   Workspace selection, file I/O, debounced saves, settings, watcher, conflicts, host messages
  html.ts                Webview HTML template and content security policy
  protocol.ts            Host/webview message protocol and setting defaults
  folders.ts             Multi-root workspace folder selection
  i18n.ts                English and Simplified Chinese messages
  webview/editor.ts      Tiptap Markdown editor and Enter/Backspace behavior
  webview/main.ts        Panel state, messages, toolbar actions, and editor synchronization
media/
  icon.svg / icon.png    Sticky-note and quill icon (SVG source, 128×128 PNG)
  notesbar.svg           24×24 monochrome icon for the sidebar and commands
  main.css               Theme-aware panel and Markdown editor styles
package.nls.json         English manifest strings
package.nls.zh-cn.json   Simplified Chinese manifest strings
test/                    Manifest, protocol, settings, i18n, workflow, and browser UI tests
test/integration/        Real VS Code Extension Host end-to-end tests
```

### Development scripts

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Strict TypeScript type checking |
| `npm test` | Type checks, builds, and runs Node tests plus browser-based webview tests |
| `npm run test:integration` | Runs end-to-end tests in a real VS Code Extension Host |
| `npm run test:all` | Runs all of the tests above |
| `npm run build` | Bundles the extension into `dist/` with esbuild (development mode, with source maps) |
| `npm run watch` | Watches sources and rebuilds continuously |
| `npm run package` | Type checks, runs a production build, and creates a `.vsix` package |

### Testing

- `npm test` needs no VS Code window: Node tests cover manifest contribution points and localization, settings, the message protocol, multi-root folder selection, sequence acknowledgements that keep stale responses from overwriting new input, and dictionary completeness.
- The webview UI tests run the real bundled panel in headless Chrome, Edge, or Chromium through `playwright-core`. They cover Markdown rendering and in-place editing, Enter creating `- ` lines, Backspace removing bullets, the `bulletOnNewLine` setting, stale host updates, conflict controls, folder switching, no-workspace disabling, and English/Chinese UI. The tests auto-detect a local browser; set `NOTESBAR_BROWSER_EXE` to its executable path if detection fails. If no browser is installed, only these browser tests are skipped.
- `npm run test:integration` launches two isolated VS Code Extension Development Hosts:
  - Multi-root scenario: autosave, rapid edits followed by an immediate save, switching folders with independent notes, external change sync, both conflict resolution paths, opening the note in an editor, flushing pending text on shutdown, and a settings scenario that writes `notesbar.autosaveDelay` and `notesbar.bulletOnNewLine` to the workspace JSON config and verifies the delay and live reload behavior;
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

在 VS Code **右侧的 Secondary Side Bar** 中提供工作区笔记面板，使用类似 Typora 的 Markdown 编辑器，内容自动保存到当前工作区的 `.vscode/notes.md`。

### 功能

- **右侧边栏面板**：使用 VS Code 1.106 起提供的 `contributes.viewsContainers.secondarySidebar` 贡献点，位置与 GitHub Copilot Chat 所在窗口内右侧栏一致。
- **类似 Typora 的 Markdown 编辑器**：标题、无序/有序列表、任务列表、表格、引用、代码块、链接和强调样式会直接渲染在面板中，你可以在渲染后的内容上直接编辑。笔记仍以纯 Markdown 保存到 `.vscode/notes.md`。
- **回车默认项目符号**：按 `Enter` 换行时默认新建以 `- ` 开头的新行，在空的项目符号行上换行也一样。代码块、有序列表和任务列表保留各自的回车行为。在项目符号行首按 `Backspace` 可以删除项目符号，使其恢复为普通段落。
- **可配置的自动保存**：自动保存延迟可在 VS Code 设置中修改，默认 500ms。失焦、隐藏面板、按 `Ctrl/Cmd+S` 或扩展停用时也会立即保存待写入内容。
- **跟随工作区**：打开哪个工作区，面板就显示该工作区的笔记；切换工作区后自动读取对应的文件。
- **未打开工作区时禁用**：没有工作区文件夹时编辑器、文件夹选择和“打开文件”均不可用，也不会创建文件。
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

仓库构建后会在根目录生成 `notesbar-0.3.0.vsix`，可以：

1. 在 VS Code 扩展视图中点击 `...` → **Install from VSIX...**，选择该文件；或
2. 运行：

   ```powershell
   code --install-extension .\notesbar-0.3.0.vsix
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
3. 点击编辑器开始输入。Markdown 会随着编辑实时渲染；`# ` 创建标题、`**粗体**`、`- ` 等 Markdown 输入快捷方式依然可用。
4. 按 `Enter` 默认新建一个 `- ` 项目符号行。想删掉项目符号时，把光标移到该行行首并按 `Backspace`，该行会变成普通段落。`Shift+Enter` 在当前块内插入换行。
5. 多根工作区时，用面板顶部的下拉框切换要同步的文件夹。

> 面板被关闭后，再次运行 **NotesBar: 打开工作区笔记** 即可恢复；对应工作区的笔记不会丢失。为不打扰已有布局，扩展不会在启动时强制展开或抢占右侧栏。如果右侧栏本身被隐藏，可运行 **View: Toggle Secondary Side Bar Visibility**（或“视图 → 外观 → 次要侧边栏”）先将其显示出来。

### 设置

NotesBar 提供两个设置，均以 JSON 形式保存在 VS Code 的用户或工作区 `settings.json` 中（支持 JSONC），修改后立即生效，无需重载窗口；也可以在设置界面搜索 **NotesBar** 修改。

```json
{
  "notesbar.autosaveDelay": 800,
  "notesbar.bulletOnNewLine": true
}
```

| 设置 | 默认值 | 说明 |
| --- | --- | --- |
| `notesbar.autosaveDelay` | `500` | 停止输入后自动保存笔记的延迟时间（毫秒）。设为 `0` 可立即保存。有效范围：`0` 到 `60000`。 |
| `notesbar.bulletOnNewLine` | `true` | 启用后，按 `Enter` 换行时默认新建 `- ` 项目符号行（代码块、有序列表和任务列表内除外）。在项目符号行首按 `Backspace` 可删除该符号。 |

如果工作区 JSON 中这些设置的值无效，NotesBar 会安全地回退到默认值（`500` 和 `true`）。

### 保存与冲突规则

| 场景 | 行为 |
| --- | --- |
| 正常输入 | 按 `notesbar.autosaveDelay` 设定的防抖时间自动保存（默认 500ms）；每次保存都是完整 UTF-8 Markdown |
| 输入后很快失焦 / 隐藏面板 / 关闭窗口 | 立即执行待保存内容 |
| 未选择工作区 | 编辑器禁用，不读取也不写入文件 |
| 切换工作区文件夹 | 先保存当前草稿，再读取目标文件夹的 `.vscode/notes.md` |
| 文件被外部修改且本地无改动 | 自动载入磁盘上的新内容 |
| 文件被外部修改且本地有未保存改动 | 停止自动保存，提示冲突，由用户选择保留哪一版 |
| 文件被外部删除且本地无改动 | 面板清空，等待下次输入重新创建文件 |
| 保存失败 | 保留输入内容，状态栏显示错误并可点击“重试” |

笔记是 UTF-8 Markdown 文件，使用 `.md` 扩展名；富文本编辑器和该文件读写的是同一份数据。支持的 Markdown 包括段落、标题、粗体/斜体/删除线、链接、无序与有序列表、任务列表、引用、行内代码与围栏代码块、分隔线和表格。保存时 Markdown 序列化可能会规范化空格和表格列宽。

本仓库的 `.gitignore` 忽略了 `.vscode/notes.md`，避免在开发本扩展时把测试笔记提交进仓库。如果你希望团队共享某个工作区的笔记，可以在目标项目中自行调整忽略规则。

### 项目结构

```text
src/
  extension.ts           扩展入口：注册 WebviewView Provider 与打开命令
  notesViewProvider.ts   工作区选择、读写、防抖保存、设置读取、文件监听、冲突处理、宿主消息
  html.ts                Webview HTML 模板与内容安全策略
  protocol.ts            宿主与 Webview 的消息协议与设置默认值
  folders.ts             多根工作区选择逻辑
  i18n.ts                英文与简体中文文案
  webview/editor.ts      Tiptap Markdown 编辑器与回车/退格行为
  webview/main.ts        面板状态、消息、操作按钮与编辑器同步
media/
  icon.svg / icon.png    便利贴与羽毛笔插件图标（SVG 源文件、128×128 PNG）
  notesbar.svg           侧边栏与命令使用的 24×24 单色图标
  main.css               面板与 Markdown 编辑器的主题自适应样式
package.nls.json         英文清单文案
package.nls.zh-cn.json   简体中文清单文案
test/                    清单、协议、设置、国际化、workflow 与浏览器 UI 测试
test/integration/        真实 VS Code Extension Host 端到端测试
```

### 开发脚本

| 命令 | 作用 |
| --- | --- |
| `npm run typecheck` | TypeScript 严格类型检查 |
| `npm test` | 类型检查、构建并运行 Node 测试与浏览器 UI 测试 |
| `npm run test:integration` | 在真实 VS Code 的 Extension Host 中运行端到端测试 |
| `npm run test:all` | 依次运行上述全部测试 |
| `npm run build` | 用 esbuild 打包扩展到 `dist/`（开发模式，带 source map） |
| `npm run watch` | 监听源码并持续打包 |
| `npm run package` | 类型检查、生产构建并生成 `.vsix` 安装包 |

### 测试说明

- `npm test` 不需要打开 VS Code 窗口：Node 测试覆盖清单贡献点与本地化、设置、消息协议、多根工作区选择、防止旧响应覆盖新输入的序号确认，以及字典完整性。
- Webview UI 测试通过 `playwright-core` 在无头 Chrome、Edge 或 Chromium 中运行真实打包后的面板，覆盖 Markdown 渲染与直接编辑、`Enter` 新建 `- ` 行、`Backspace` 删除项目符号、`bulletOnNewLine` 设置、旧宿主更新、冲突按钮、文件夹切换、无工作区禁用，以及英文/中文界面。测试会自动查找本机浏览器；如果找不到，可通过环境变量 `NOTESBAR_BROWSER_EXE` 指定可执行文件。没有安装浏览器时只跳过这些浏览器测试。
- `npm run test:integration` 会启动两次隔离的 VS Code Extension Development Host：
  - 多根工作区场景：自动保存、连续快速输入后立即保存、工作区文件夹切换与独立笔记、外部修改同步、冲突的两个解决方向、在编辑器中打开、退出时保存待写入内容，以及向工作区 JSON 配置写入 `notesbar.autosaveDelay` 与 `notesbar.bulletOnNewLine` 后验证延迟生效与热更新的设置场景；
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
