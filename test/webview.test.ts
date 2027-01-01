import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderWebviewHtml } from '../src/html';
import type { Locale } from '../src/i18n';
import type {
  HostMessage,
  StateMessage,
  StatusMessage,
  WebviewMessage,
} from '../src/protocol';

const webviewScript = readFileSync(new URL('../dist/webview.js', import.meta.url), 'utf8');
const ALPHA = 'file:///workspace/Alpha';
const BETA = 'file:///workspace/Beta';

interface UiHarness {
  dom: JSDOM;
  document: Document;
  posted: WebviewMessage[];
  textarea: HTMLTextAreaElement;
  heading: HTMLHeadingElement;
  openFileLabel: HTMLSpanElement;
  pathChip: HTMLSpanElement;
  workspaceSelect: HTMLSelectElement;
  workspaceName: HTMLSpanElement;
  openButton: HTMLButtonElement;
  retryButton: HTMLButtonElement;
  conflictBanner: HTMLDivElement;
  conflictMessage: HTMLParagraphElement;
  loadDiskButton: HTMLButtonElement;
  keepLocalButton: HTMLButtonElement;
  statusText: HTMLSpanElement;
  statusTime: HTMLSpanElement;
  statusDot: HTMLSpanElement;
  receive(message: HostMessage): void;
  type(text: string): void;
  click(id: string): void;
  close(): void;
}

function baseFolders() {
  return [{ uri: ALPHA, name: 'Alpha' }];
}

function baseState(overrides: Partial<StateMessage> = {}): StateMessage {
  return {
    type: 'state',
    locale: 'zh-cn',
    context: 1,
    folders: baseFolders(),
    selectedFolder: ALPHA,
    text: '',
    status: 'idle',
    canEdit: true,
    replaceText: true,
    ackSeq: 0,
    ...overrides,
  };
}

function statusMessage(overrides: Partial<StatusMessage>): StatusMessage {
  return {
    type: 'status',
    context: 1,
    status: 'saved',
    canEdit: true,
    ackSeq: 0,
    ...overrides,
  };
}

function createUi(locale: Locale = 'zh-cn'): UiHarness {
  const html = renderWebviewHtml({
    cspSource: 'vscode-webview://notesbar-test',
    nonce: 'test-nonce',
    scriptUri: 'vscode-webview://notesbar-test/dist/webview.js',
    styleUri: 'vscode-webview://notesbar-test/media/main.css',
    locale,
  });
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://notesbar.test/' });
  const posted: WebviewMessage[] = [];
  (
    dom.window as unknown as {
      acquireVsCodeApi: () => { postMessage: (message: unknown) => void };
    }
  ).acquireVsCodeApi = () => ({
    postMessage: (message: unknown) => {
      // Webview messages cross a structured-clone boundary into the extension host.
      // Normalize JSDOM's cross-realm objects so strict deep comparisons work.
      posted.push(JSON.parse(JSON.stringify(message)) as WebviewMessage);
    },
  });
  dom.window.eval(webviewScript);

  const document = dom.window.document;
  function element<T extends HTMLElement>(id: string): T {
    const found = document.getElementById(id);
    assert.ok(found, `missing #${id}`);
    return found as unknown as T;
  }

  const textarea = element<HTMLTextAreaElement>('note');
  const heading = element<HTMLHeadingElement>('heading');
  const openFileLabel = element<HTMLSpanElement>('open-file-label');
  const pathChip = element<HTMLSpanElement>('path-chip');
  const workspaceSelect = element<HTMLSelectElement>('workspace-select');
  const workspaceName = element<HTMLSpanElement>('workspace-name');
  const openButton = element<HTMLButtonElement>('open-file');
  const retryButton = element<HTMLButtonElement>('retry');
  const conflictBanner = element<HTMLDivElement>('conflict-banner');
  const conflictMessage = element<HTMLParagraphElement>('conflict-message');
  const loadDiskButton = element<HTMLButtonElement>('load-disk');
  const keepLocalButton = element<HTMLButtonElement>('keep-local');
  const statusText = element<HTMLSpanElement>('status-text');
  const statusTime = element<HTMLSpanElement>('status-time');
  const statusDot = element<HTMLSpanElement>('status-dot');

  return {
    dom,
    document,
    posted,
    textarea,
    heading,
    openFileLabel,
    pathChip,
    workspaceSelect,
    workspaceName,
    openButton,
    retryButton,
    conflictBanner,
    conflictMessage,
    loadDiskButton,
    keepLocalButton,
    statusText,
    statusTime,
    statusDot,
    receive(message: HostMessage): void {
      dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data: message }));
    },
    type(text: string): void {
      textarea.value = text;
      textarea.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    },
    click(id: string): void {
      element<HTMLButtonElement>(id).click();
    },
    close(): void {
      dom.window.close();
    },
  };
}

function lastPosted(ui: UiHarness): WebviewMessage {
  const message = ui.posted.at(-1);
  assert.ok(message, 'expected the webview to post a message');
  return message;
}

test('requests initial state on load and sends input with a sequence number', () => {
  const ui = createUi();
  try {
    assert.deepEqual(ui.posted, [{ type: 'ready' }]);

    ui.receive(baseState());
    assert.equal(ui.textarea.disabled, false);
    assert.equal(ui.workspaceName.textContent, 'Alpha');
    assert.equal(ui.openButton.disabled, false);
    assert.equal(ui.statusText.textContent, '开始输入后自动保存');
    assert.equal(ui.statusTime.textContent, '');

    ui.type('第一条笔记');
    assert.deepEqual(lastPosted(ui), {
      type: 'change',
      context: 1,
      text: '第一条笔记',
      seq: 1,
    });
    assert.equal(ui.statusText.textContent, '等待自动保存…');

    ui.receive(statusMessage({
      status: 'dirty',
      canEdit: true,
      ackSeq: 1,
    }));
    ui.receive(statusMessage({
      status: 'saved',
      canEdit: true,
      savedAt: Date.UTC(2027, 0, 1, 11, 30, 0),
      ackSeq: 1,
    }));

    assert.equal(ui.textarea.value, '第一条笔记');
    assert.equal(ui.textarea.disabled, false);
    assert.equal(ui.statusText.textContent, '已自动保存');
    assert.notEqual(ui.statusTime.textContent, '');
    assert.equal(ui.statusDot.className, 'status-dot status-saved');

    ui.type('第二条');
    assert.equal(lastPosted(ui).type, 'change');
    assert.equal((lastPosted(ui) as { seq: number }).seq, 2);
  } finally {
    ui.close();
  }
});

test('does not let a stale non-forced host state overwrite unacknowledged typing', () => {
  const ui = createUi();
  try {
    ui.receive(baseState());
    ui.type('本地新输入');
    assert.equal((lastPosted(ui) as { seq: number }).seq, 1);

    // Same context, no replaceText, and ackSeq still 0: the keystroke is in flight.
    ui.receive(baseState({
      text: '旧的主机版本',
      replaceText: false,
      status: 'dirty',
      ackSeq: 0,
    }));
    assert.equal(ui.textarea.value, '本地新输入');

    // A forced host replacement is authoritative and resets local sequencing.
    ui.receive(baseState({
      text: '外部权威内容',
      replaceText: true,
      status: 'saved',
      ackSeq: 0,
    }));
    assert.equal(ui.textarea.value, '外部权威内容');

    ui.type('下一段');
    assert.equal((lastPosted(ui) as { seq: number }).seq, 1);
  } finally {
    ui.close();
  }
});

test('conflict UI disables editing and sends the latest text with resolutions', () => {
  const ui = createUi();
  try {
    ui.receive(baseState({ text: '草稿' }));
    ui.type('我的本地版本');
    ui.receive(statusMessage({
      status: 'conflict',
      canEdit: false,
      detail: '磁盘上的笔记文件已在外部修改。请选择要保留的版本。',
      ackSeq: 1,
    }));

    assert.equal(ui.textarea.disabled, true);
    assert.equal(ui.conflictBanner.hidden, false);
    assert.equal(ui.conflictMessage.textContent, '磁盘上的笔记文件已在外部修改。请选择要保留的版本。');
    assert.equal(ui.retryButton.hidden, true);
    assert.equal(ui.statusText.textContent, '文件冲突待处理');

    ui.click('keep-local');
    assert.deepEqual(lastPosted(ui), {
      type: 'resolveConflict',
      context: 1,
      resolution: 'mine',
      text: '我的本地版本',
      seq: 1,
    });
    assert.equal(ui.keepLocalButton.disabled, true);
    assert.equal(ui.loadDiskButton.disabled, true);

    ui.receive(statusMessage({
      status: 'saved',
      canEdit: true,
      savedAt: Date.UTC(2027, 0, 1, 11, 31, 0),
      ackSeq: 1,
    }));
    assert.equal(ui.conflictBanner.hidden, true);
    assert.equal(ui.textarea.disabled, false);
    assert.equal(ui.keepLocalButton.disabled, false);
    assert.equal(ui.loadDiskButton.disabled, false);
  } finally {
    ui.close();
  }
});

test('loading the disk version replaces the textarea with the forced host state', () => {
  const ui = createUi();
  try {
    ui.receive(baseState({ text: '磁盘版本' }));
    ui.type('本地修改');
    ui.receive(statusMessage({
      status: 'conflict',
      canEdit: false,
      detail: '冲突',
      ackSeq: 0,
    }));
    ui.click('load-disk');
    assert.deepEqual(lastPosted(ui), {
      type: 'resolveConflict',
      context: 1,
      resolution: 'disk',
      text: '本地修改',
      seq: 1,
    });

    ui.receive(baseState({
      text: '磁盘版本',
      status: 'saved',
      canEdit: true,
      replaceText: true,
      ackSeq: 0,
    }));
    assert.equal(ui.textarea.value, '磁盘版本');
    assert.equal(ui.textarea.disabled, false);
    assert.equal(ui.conflictBanner.hidden, true);
  } finally {
    ui.close();
  }
});

test('multi-root selector switches folders, locks input while pending, and applies new context', () => {
  const ui = createUi();
  try {
    const folders = [
      { uri: ALPHA, name: 'Alpha' },
      { uri: BETA, name: 'Beta' },
    ];
    ui.receive(baseState({ folders, selectedFolder: ALPHA }));
    assert.equal(ui.workspaceSelect.hidden, false);
    assert.equal(ui.workspaceName.hidden, true);
    assert.equal(ui.workspaceSelect.options.length, 2);
    assert.equal(ui.workspaceSelect.value, ALPHA);
    assert.equal(ui.workspaceSelect.disabled, false);

    ui.workspaceSelect.value = BETA;
    ui.workspaceSelect.dispatchEvent(new ui.dom.window.Event('change', { bubbles: true }));
    assert.deepEqual(lastPosted(ui), { type: 'selectFolder', folderUri: BETA });
    assert.equal(ui.textarea.disabled, true);
    assert.equal(ui.workspaceSelect.disabled, true);
    assert.equal(ui.statusText.textContent, '正在切换工作区…');

    // A status update for the old context must not unlock the controls.
    ui.receive(statusMessage({ status: 'saved', canEdit: true, ackSeq: 0 }));
    assert.equal(ui.textarea.disabled, true);
    assert.equal(ui.workspaceSelect.disabled, true);
    assert.equal(ui.statusText.textContent, '正在切换工作区…');

    ui.receive(baseState({
      context: 2,
      folders,
      selectedFolder: BETA,
      status: 'loading',
      text: '',
      canEdit: false,
      replaceText: true,
      ackSeq: 0,
    }));
    assert.equal(ui.workspaceSelect.value, BETA);
    assert.equal(ui.textarea.disabled, true);
    assert.equal(ui.statusText.textContent, '正在读取…');

    ui.receive(baseState({
      context: 2,
      folders,
      selectedFolder: BETA,
      status: 'saved',
      text: 'Beta 的内容',
      canEdit: true,
      replaceText: true,
      ackSeq: 0,
    }));
    assert.equal(ui.textarea.value, 'Beta 的内容');
    assert.equal(ui.textarea.disabled, false);
    assert.equal(ui.workspaceSelect.disabled, false);
    assert.equal(ui.workspaceName.hidden, true);
    assert.equal(ui.statusText.textContent, '已与工作区同步');
    assert.equal(ui.statusTime.textContent, '');
  } finally {
    ui.close();
  }
});

test('without a workspace the textarea and open action are disabled', () => {
  const ui = createUi();
  try {
    ui.receive(baseState({
      folders: [],
      selectedFolder: null,
      status: 'no-workspace',
      canEdit: false,
      replaceText: true,
    }));

    assert.equal(ui.textarea.disabled, true);
    assert.match(ui.textarea.placeholder, /请先打开一个工作区文件夹/);
    assert.equal(ui.openButton.disabled, true);
    assert.equal(ui.workspaceSelect.hidden, true);
    assert.equal(ui.workspaceName.hidden, false);
    assert.equal(ui.workspaceName.textContent, '未打开工作区');
    assert.equal(ui.statusText.textContent, '输入已禁用');
    assert.match(ui.statusDot.className, /status-no-workspace/);
  } finally {
    ui.close();
  }
});

test('retry becomes available after an error and requests a reload', () => {
  const ui = createUi();
  try {
    ui.receive(baseState());
    ui.receive(statusMessage({
      status: 'error',
      canEdit: false,
      detail: '无法读取笔记文件：拒绝访问',
      ackSeq: 0,
    }));
    assert.equal(ui.textarea.disabled, true);
    assert.equal(ui.retryButton.hidden, false);
    assert.equal(ui.statusText.textContent, '无法读取笔记文件：拒绝访问');
    assert.equal(ui.statusText.title, '无法读取笔记文件：拒绝访问');

    ui.click('retry');
    assert.deepEqual(lastPosted(ui), { type: 'retry', context: 1 });
    assert.equal(ui.retryButton.disabled, true);

    ui.receive(statusMessage({
      status: 'loading',
      canEdit: false,
      ackSeq: 0,
    }));
    assert.equal(ui.retryButton.hidden, true);

    ui.receive(baseState({
      text: '恢复后的内容',
      status: 'saved',
      canEdit: true,
      replaceText: true,
      ackSeq: 0,
    }));
    assert.equal(ui.retryButton.disabled, false);
    assert.equal(ui.retryButton.hidden, true);
    assert.equal(ui.textarea.value, '恢复后的内容');
    assert.equal(ui.textarea.disabled, false);
  } finally {
    ui.close();
  }
});

test('Ctrl+S, blur, visibility change, and the open button use the expected messages', () => {
  const ui = createUi();
  try {
    ui.receive(baseState());

    const keyEvent = new ui.dom.window.KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    ui.textarea.dispatchEvent(keyEvent);
    assert.equal(keyEvent.defaultPrevented, true);
    assert.deepEqual(lastPosted(ui), { type: 'saveNow', context: 1 });

    ui.textarea.dispatchEvent(new ui.dom.window.Event('blur'));
    assert.deepEqual(lastPosted(ui), { type: 'saveNow', context: 1 });

    Object.defineProperty(ui.document, 'hidden', {
      configurable: true,
      value: true,
    });
    ui.document.dispatchEvent(new ui.dom.window.Event('visibilitychange'));
    assert.deepEqual(lastPosted(ui), { type: 'saveNow', context: 1 });

    ui.click('open-file');
    assert.deepEqual(lastPosted(ui), { type: 'openFile' });
  } finally {
    ui.close();
  }
});

test('switches the whole panel to English when the host selects the English locale', () => {
  const ui = createUi('en');
  try {
    ui.receive(baseState({ locale: 'en' }));
    assert.equal(ui.document.documentElement.lang, 'en');
    assert.equal(ui.heading.textContent, 'Workspace Notes');
    assert.equal(ui.openFileLabel.textContent, 'Open file');
    assert.equal(ui.openButton.title, 'Open the note file in the editor');
    assert.equal(ui.pathChip.title, 'Where the note is saved automatically');
    assert.equal(ui.statusText.textContent, 'Start typing to autosave');
    assert.match(ui.textarea.placeholder, /Write your workspace notes here/);

    ui.type('English note');
    assert.equal(ui.statusText.textContent, 'Waiting to autosave…');
    ui.receive(statusMessage({
      status: 'saved',
      canEdit: true,
      savedAt: Date.UTC(2027, 0, 1, 12, 0, 0),
      ackSeq: 1,
    }));
    assert.equal(ui.statusText.textContent, 'Autosaved');

    ui.receive(statusMessage({
      status: 'conflict',
      canEdit: false,
      ackSeq: 1,
    }));
    assert.equal(ui.statusText.textContent, 'File conflict needs attention');
    assert.equal(
      ui.conflictMessage.textContent,
      'The note file was changed outside NotesBar. Choose which version to keep.',
    );
    assert.equal(ui.loadDiskButton.textContent, 'Load disk version');
    assert.equal(ui.keepLocalButton.textContent, 'Keep my text');

    ui.receive(baseState({
      locale: 'en',
      folders: [],
      selectedFolder: null,
      status: 'no-workspace',
      canEdit: false,
      replaceText: true,
    }));
    assert.equal(ui.workspaceName.textContent, 'No workspace open');
    assert.equal(ui.statusText.textContent, 'Editing disabled');
    assert.match(ui.textarea.placeholder, /Open a workspace folder to start taking notes/);
    assert.equal(ui.retryButton.textContent, 'Retry');
  } finally {
    ui.close();
  }
});

test('applies the locale sent by the host even when the initial HTML used another locale', () => {
  const ui = createUi('en');
  try {
    ui.receive(baseState({ locale: 'zh-cn' }));
    assert.equal(ui.document.documentElement.lang, 'zh-CN');
    assert.equal(ui.heading.textContent, '工作区笔记');
    assert.equal(ui.openFileLabel.textContent, '打开文件');
    assert.equal(ui.statusText.textContent, '开始输入后自动保存');
  } finally {
    ui.close();
  }
});
