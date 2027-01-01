export interface WebviewHtmlOptions {
  cspSource: string;
  nonce: string;
  scriptUri: string;
  styleUri: string;
}

export function renderWebviewHtml(options: WebviewHtmlOptions): string {
  const csp = [
    "default-src 'none'",
    `img-src ${options.cspSource} data:`,
    `style-src ${options.cspSource}`,
    `script-src 'nonce-${options.nonce}'`,
  ].join('; ');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <link rel="stylesheet" href="${options.styleUri}">
  <title>NotesBar</title>
</head>
<body>
  <div id="app">
    <header class="header">
      <div class="title-row">
        <div class="title-block">
          <span class="eyebrow">NotesBar</span>
          <h1>工作区笔记</h1>
        </div>
        <button id="open-file" class="ghost-button" type="button" title="在编辑器中打开笔记文件" disabled>
          <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M9 2h5v5M14 2 7.5 8.5M7 3H3.5A1.5 1.5 0 0 0 2 4.5v8A1.5 1.5 0 0 0 3.5 14h8a1.5 1.5 0 0 0 1.5-1.5V9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span>打开文件</span>
        </button>
      </div>
      <div class="context-row">
        <div class="workspace-control">
          <svg class="folder-icon" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M1.5 3.5A1.5 1.5 0 0 1 3 2h3l1.5 2H13a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 13 14H3a1.5 1.5 0 0 1-1.5-1.5v-9Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
          </svg>
          <span id="workspace-name" class="workspace-name muted">未打开工作区</span>
          <select id="workspace-select" class="workspace-select" aria-label="选择要同步的工作区文件夹" hidden></select>
        </div>
        <span class="path-chip" title="笔记自动保存位置">.vscode/notes.md</span>
      </div>
    </header>

    <div id="conflict-banner" class="conflict-banner" role="alert" hidden>
      <p id="conflict-message" class="conflict-message"></p>
      <div class="conflict-actions">
        <button id="load-disk" class="button secondary" type="button">载入磁盘版本</button>
        <button id="keep-local" class="button primary" type="button">保留我的内容</button>
      </div>
    </div>

    <main class="editor-wrap">
      <textarea id="note" class="note-input" aria-label="工作区笔记" spellcheck="true" disabled></textarea>
    </main>

    <footer class="footer">
      <div class="status" role="status" aria-live="polite">
        <span id="status-dot" class="status-dot status-loading" aria-hidden="true"></span>
        <span id="status-text" class="status-text">正在连接…</span>
        <span id="status-time" class="status-time"></span>
      </div>
      <button id="retry" class="link-button" type="button" hidden>重试</button>
    </footer>
  </div>
  <script nonce="${options.nonce}" src="${options.scriptUri}"></script>
</body>
</html>`;
}
