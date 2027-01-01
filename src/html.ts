import { getMessages, htmlLanguageTag, type Locale } from './i18n';

export interface WebviewHtmlOptions {
  cspSource: string;
  nonce: string;
  scriptUri: string;
  styleUri: string;
  locale: Locale;
}

export function renderWebviewHtml(options: WebviewHtmlOptions): string {
  const t = getMessages(options.locale);
  const csp = [
    "default-src 'none'",
    `img-src ${options.cspSource} data:`,
    `style-src ${options.cspSource} 'unsafe-inline'`,
    `script-src 'nonce-${options.nonce}'`,
  ].join('; ');

  return `<!DOCTYPE html>
<html lang="${htmlLanguageTag(options.locale)}">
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
          <h1 id="heading">${escapeHtml(t.heading)}</h1>
        </div>
        <button id="open-file" class="ghost-button" type="button" title="${escapeHtml(t.openFileTitle)}" disabled>
          <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M9 2h5v5M14 2 7.5 8.5M7 3H3.5A1.5 1.5 0 0 0 2 4.5v8A1.5 1.5 0 0 0 3.5 14h8a1.5 1.5 0 0 0 1.5-1.5V9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span id="open-file-label">${escapeHtml(t.openFileLabel)}</span>
        </button>
      </div>
      <div class="context-row">
        <div class="workspace-control">
          <svg class="folder-icon" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M1.5 3.5A1.5 1.5 0 0 1 3 2h3l1.5 2H13a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 13 14H3a1.5 1.5 0 0 1-1.5-1.5v-9Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
          </svg>
          <span id="workspace-name" class="workspace-name muted">${escapeHtml(t.workspacePlaceholder)}</span>
          <select id="workspace-select" class="workspace-select" aria-label="${escapeHtml(t.workspaceSelectAriaLabel)}" hidden></select>
        </div>
        <span id="path-chip" class="path-chip" title="${escapeHtml(t.pathTitle)}">.vscode/notes.md</span>
      </div>
    </header>

    <div id="conflict-banner" class="conflict-banner" role="alert" hidden>
      <p id="conflict-message" class="conflict-message"></p>
      <div class="conflict-actions">
        <button id="load-disk" class="button secondary" type="button">${escapeHtml(t.loadDiskLabel)}</button>
        <button id="keep-local" class="button primary" type="button">${escapeHtml(t.keepMineLabel)}</button>
      </div>
    </div>

    <main id="editor-wrap" class="editor-wrap">
      <div id="note-editor" class="note-editor"></div>
      <div id="note-placeholder" class="note-placeholder" aria-hidden="true"></div>
    </main>
    <div id="bullet-hint" class="bullet-hint" hidden></div>

    <footer class="footer">
      <div class="status" role="status" aria-live="polite">
        <span id="status-dot" class="status-dot status-loading" aria-hidden="true"></span>
        <span id="status-text" class="status-text">${escapeHtml(t.status.connecting)}</span>
        <span id="status-time" class="status-time"></span>
      </div>
      <button id="retry" class="link-button" type="button" hidden>${escapeHtml(t.status.retry)}</button>
    </footer>
  </div>
  <script nonce="${options.nonce}" src="${options.scriptUri}"></script>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
