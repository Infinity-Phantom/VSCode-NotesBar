import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { renderWebviewHtml } from '../src/html';
import type { Locale } from '../src/i18n';
import type {
  HostMessage,
  NoteSettings,
  StateMessage,
  StatusMessage,
  WebviewMessage,
} from '../src/protocol';

const ORIGIN = 'https://notesbar.test';
const ALPHA = 'file:///workspace/Alpha';
const BETA = 'file:///workspace/Beta';
const webviewScript = readFileSync(new URL('../dist/webview.js', import.meta.url), 'utf8');
const webviewStyle = readFileSync(new URL('../media/main.css', import.meta.url), 'utf8');

function findBrowserExecutable(): string | undefined {
  const candidates = [
    process.env.NOTESBAR_BROWSER_EXE,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    path.join(process.env.LOCALAPPDATA ?? '', 'Google/Chrome/Application/chrome.exe'),
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
  ].filter((candidate): candidate is string => Boolean(candidate));

  return candidates.find((candidate) => existsSync(candidate));
}

const browserExecutable = findBrowserExecutable();
const browserTest = browserExecutable ? test : (test.skip as unknown as typeof test);
let browser: Browser | undefined;

before(async () => {
  if (!browserExecutable) {
    console.warn(
      'Skipping webview browser tests: no Chrome, Edge, or Chromium executable found. ' +
        'Set NOTESBAR_BROWSER_EXE to run them.',
    );
    return;
  }
  browser = await chromium.launch({ executablePath: browserExecutable, headless: true });
});

after(async () => {
  await browser?.close();
});

type ChangeMessage = Extract<WebviewMessage, { type: 'change' }>;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function settings(overrides: Partial<NoteSettings> = {}): NoteSettings {
  return { autosaveDelay: 500, bulletOnNewLine: true, ...overrides };
}

function baseState(overrides: Partial<StateMessage> = {}): StateMessage {
  return {
    type: 'state',
    locale: 'en',
    settings: settings(),
    context: 1,
    folders: [{ uri: ALPHA, name: 'Alpha' }],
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

class UiHarness {
  private constructor(
    readonly page: Page,
    private readonly context: BrowserContext,
    private readonly pageErrors: string[],
  ) {}

  static async open(locale: Locale = 'en'): Promise<UiHarness> {
    assert.ok(browser, 'Chrome, Edge, or Chromium is required to run webview tests');
    const context = await browser.newContext({ viewport: { width: 420, height: 760 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') {
        pageErrors.push(`console: ${message.text()}`);
      }
    });

    const html = renderWebviewHtml({
      cspSource: ORIGIN,
      nonce: 'test-nonce',
      scriptUri: `${ORIGIN}/dist/webview.js`,
      styleUri: `${ORIGIN}/media/main.css`,
      locale,
    });

    // Use a plain script string: tsx/esbuild's keepNames helper does not exist in the page.
    await page.addInitScript({
      content:
        'window.__posted = []; window.acquireVsCodeApi = function () { return { postMessage: function (message) { window.__posted.push(message); } }; };',
    });

    await page.route(`${ORIGIN}/**`, async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === '/dist/webview.js') {
        await route.fulfill({ contentType: 'text/javascript', body: webviewScript });
      } else if (pathname === '/media/main.css') {
        await route.fulfill({ contentType: 'text/css', body: webviewStyle });
      } else if (pathname === '/favicon.ico') {
        await route.fulfill({ status: 204 });
      } else {
        await route.fulfill({ contentType: 'text/html', body: html });
      }
    });

    await page.goto(`${ORIGIN}/index.html`);
    await page.waitForFunction(() => {
      const posted = (window as unknown as { __posted?: { type?: string }[] }).__posted;
      return Array.isArray(posted) && posted.some((message) => message.type === 'ready');
    });
    await page.waitForSelector('.ProseMirror');

    return new UiHarness(page, context, pageErrors);
  }

  async receive(message: HostMessage): Promise<void> {
    await this.page.evaluate((data) => {
      window.dispatchEvent(new MessageEvent('message', { data }));
    }, message);
  }

  async posted(): Promise<WebviewMessage[]> {
    return this.page.evaluate(
      () => (window as unknown as { __posted?: WebviewMessage[] }).__posted ?? [],
    );
  }

  async lastPosted(): Promise<WebviewMessage | undefined> {
    return (await this.posted()).at(-1);
  }

  async latestChange(): Promise<ChangeMessage | undefined> {
    const messages = await this.posted();
    return messages
      .filter((message): message is ChangeMessage => message.type === 'change')
      .at(-1);
  }

  async waitForChange(
    predicate: (message: ChangeMessage) => boolean,
    label: string,
    timeoutMs = 4000,
  ): Promise<ChangeMessage> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const latest = await this.latestChange();
      if (latest && predicate(latest)) {
        return latest;
      }
      await delay(25);
    }
    throw new Error(
      `Timed out waiting for ${label}. Latest change: ${JSON.stringify(await this.latestChange())}; ` +
        `status: ${await this.page.locator('#status-text').textContent()}`,
    );
  }

  async waitForText(text: string): Promise<void> {
    await this.page.waitForFunction(
      (expected) =>
        (document.querySelector('.ProseMirror')?.textContent ?? '').includes(expected),
      text,
      { timeout: 4000 },
    );
  }

  async isEditable(): Promise<boolean> {
    return (await this.page.locator('.ProseMirror').getAttribute('contenteditable')) === 'true';
  }

  async clickEditor(): Promise<void> {
    await this.page.locator('.ProseMirror').click();
    await this.page.waitForFunction(
      () => document.activeElement?.classList.contains('ProseMirror') === true,
    );
  }

  async assertNoPageErrors(): Promise<void> {
    assert.deepEqual(this.pageErrors, [], `Unexpected browser errors:\n${this.pageErrors.join('\n')}`);
  }

  async close(): Promise<void> {
    await this.context.close();
  }
}

browserTest('renders saved Markdown and edits headings and list items directly', async () => {
  const ui = await UiHarness.open('en');
  try {
    await ui.receive(
      baseState({
        locale: 'en',
        text: '# Heading\n\n- **bold** item\n- second item',
        status: 'saved',
      }),
    );
    await ui.waitForText('Heading');

    assert.equal(await ui.page.locator('#heading').textContent(), 'Workspace Notes');
    assert.equal(await ui.page.locator('#open-file-label').textContent(), 'Open file');
    assert.equal(await ui.page.locator('.ProseMirror h1').textContent(), 'Heading');
    assert.equal(await ui.page.locator('.ProseMirror strong').textContent(), 'bold');
    assert.equal(await ui.page.locator('.ProseMirror li').count(), 2);
    assert.equal(await ui.page.locator('.ProseMirror').textContent().then((text) => text?.includes('**bold**')), false);
    assert.equal(await ui.page.locator('#status-text').textContent(), 'Synced with workspace');
    assert.equal(await ui.page.locator('#bullet-hint').isVisible(), true);
    assert.match((await ui.page.locator('#bullet-hint').textContent()) ?? '', /Enter adds a bullet/);
    assert.equal(await ui.page.locator('#note-placeholder').isVisible(), false);

    await ui.page.locator('.ProseMirror h1').click();
    await ui.page.keyboard.press('End');
    await ui.page.keyboard.type(' updated');
    const headingChange = await ui.waitForChange(
      (message) => message.text.startsWith('# Heading updated'),
      'direct heading edit',
    );
    assert.equal(
      headingChange.text,
      '# Heading updated\n\n- **bold** item\n- second item',
    );

    await ui.page.locator('.ProseMirror li').nth(1).click();
    await ui.page.keyboard.press('End');
    await ui.page.keyboard.type(' edited');
    const listChange = await ui.waitForChange(
      (message) => message.text.includes('- second item edited'),
      'direct list item edit',
    );
    assert.equal(listChange.text, '# Heading updated\n\n- **bold** item\n- second item edited');
    assert.equal(await ui.page.locator('#status-text').textContent(), 'Waiting to autosave…');
    await ui.assertNoPageErrors();
  } finally {
    await ui.close();
  }
});

browserTest('Enter creates bullet lines by default and Backspace removes a bullet at line start', async () => {
  const ui = await UiHarness.open('en');
  try {
    await ui.receive(baseState({ locale: 'en', text: '', status: 'idle' }));
    assert.equal(await ui.page.locator('#note-placeholder').isVisible(), true);
    assert.match(
      (await ui.page.locator('#note-placeholder').textContent()) ?? '',
      /Write your workspace notes here/,
    );

    await ui.clickEditor();
    assert.equal(await ui.page.locator('#note-placeholder').isVisible(), false);
    await ui.page.keyboard.type('first line');
    await ui.waitForChange((message) => message.text === 'first line', 'typing the first line');

    await ui.page.keyboard.press('Enter');
    const firstBullet = await ui.waitForChange(
      (message) => message.text === 'first line\n\n- ',
      'Enter creating a new bullet line',
    );
    assert.match(firstBullet.text, /- $/);

    await ui.page.keyboard.type('item two');
    await ui.waitForChange(
      (message) => message.text === 'first line\n\n- item two',
      'typing the first bullet item',
    );
    await ui.page.keyboard.press('Enter');
    await ui.waitForChange(
      (message) => message.text === 'first line\n\n- item two\n- ',
      'second bullet item',
    );
    assert.equal(await ui.page.locator('.ProseMirror li').count(), 2);

    await ui.page.keyboard.press('Enter');
    await ui.waitForChange(
      (message) => message.text === 'first line\n\n- item two\n- \n- ',
      'Enter on an empty bullet item',
    );

    // The bullet is rendered as a list marker; Backspace at line start removes it again.
    await ui.page.keyboard.press('Backspace');
    await ui.waitForChange(
      (message) => message.text === 'first line\n\n- item two\n- \n\n',
      'Backspace removing the empty bullet',
    );
    await ui.page.keyboard.type('plain line');
    await ui.waitForChange(
      (message) => message.text === 'first line\n\n- item two\n- \n\nplain line',
      'typing a plain paragraph after removing the bullet',
    );
    assert.equal(await ui.page.locator('.ProseMirror li').count(), 2);
    await ui.assertNoPageErrors();
  } finally {
    await ui.close();
  }
});

browserTest('Backspace at the start of a non-empty bullet removes its bullet', async () => {
  const ui = await UiHarness.open('en');
  try {
    await ui.receive(baseState({ locale: 'en', text: '- one', status: 'saved' }));
    await ui.waitForText('one');
    await ui.page.locator('.ProseMirror li').click();
    for (let index = 0; index < 6; index += 1) {
      await ui.page.keyboard.press('ArrowLeft');
    }
    await ui.page.keyboard.press('Backspace');
    const change = await ui.waitForChange(
      (message) => message.text === 'one',
      'removing a non-empty bullet',
    );
    assert.equal(change.text, 'one');
    assert.equal(await ui.page.locator('.ProseMirror li').count(), 0);
    assert.equal(await ui.page.locator('.ProseMirror').textContent(), 'one');
    await ui.assertNoPageErrors();
  } finally {
    await ui.close();
  }
});

browserTest('bulletOnNewLine=false restores plain Markdown paragraphs on Enter', async () => {
  const ui = await UiHarness.open('en');
  try {
    await ui.receive(
      baseState({
        locale: 'en',
        text: '',
        settings: settings({ bulletOnNewLine: false }),
      }),
    );
    assert.equal(await ui.page.locator('#bullet-hint').isHidden(), true);

    await ui.clickEditor();
    await ui.page.keyboard.type('alpha');
    await ui.waitForChange((message) => message.text === 'alpha', 'typing alpha');
    await ui.page.keyboard.press('Enter');
    await ui.page.keyboard.type('beta');
    const change = await ui.waitForChange(
      (message) => message.text === 'alpha\n\nbeta',
      'Enter with automatic bullets disabled',
    );
    assert.equal(change.text, 'alpha\n\nbeta');
    assert.equal(change.text.includes('- '), false);
    assert.equal(await ui.page.locator('.ProseMirror li').count(), 0);
    await ui.assertNoPageErrors();
  } finally {
    await ui.close();
  }
});

browserTest('stale host state does not overwrite pending edits, while forced updates do', async () => {
  const ui = await UiHarness.open('en');
  try {
    await ui.receive(baseState({ locale: 'en', text: 'Original', status: 'saved' }));
    await ui.waitForText('Original');
    await ui.clickEditor();
    await ui.page.keyboard.press('End');
    await ui.page.keyboard.type(' add');
    await ui.waitForChange(
      (message) => message.text === 'Original add',
      'editing the note',
    );

    await ui.receive(
      baseState({
        locale: 'en',
        text: 'Stale host',
        status: 'dirty',
        replaceText: false,
        ackSeq: 0,
      }),
    );
    await delay(100);
    const localText = (await ui.page.locator('.ProseMirror').textContent()) ?? '';
    assert.match(localText, /Original add/);
    assert.equal(localText.includes('Stale host'), false);

    await ui.receive(
      baseState({
        locale: 'en',
        text: '# External',
        status: 'saved',
        replaceText: true,
        ackSeq: 0,
      }),
    );
    await ui.waitForText('External');
    assert.equal(await ui.page.locator('.ProseMirror h1').textContent(), 'External');
    assert.equal(await ui.page.locator('#note-placeholder').isVisible(), false);
    assert.equal(await ui.isEditable(), true);
    await ui.assertNoPageErrors();
  } finally {
    await ui.close();
  }
});

browserTest('conflict UI disables editing, sends both resolutions, and supports save/retry/open actions', async () => {
  const ui = await UiHarness.open('en');
  try {
    await ui.receive(baseState({ locale: 'en', text: '- item', status: 'saved' }));
    await ui.waitForText('item');
    await ui.page.locator('.ProseMirror li').click();
    await ui.page.keyboard.press('End');
    await ui.page.keyboard.type(' local');
    await ui.waitForChange((message) => message.text === '- item local', 'editing before conflict');

    await ui.receive(
      statusMessage({
        status: 'conflict',
        canEdit: false,
        detail: 'The note file changed elsewhere.',
        ackSeq: 1,
      }),
    );
    assert.equal(await ui.isEditable(), false);
    assert.equal(await ui.page.locator('#editor-wrap').getAttribute('class').then((value) => value?.includes('is-disabled')), true);
    assert.equal(await ui.page.locator('#conflict-banner').isVisible(), true);
    assert.equal(
      await ui.page.locator('#conflict-message').textContent(),
      'The note file changed elsewhere.',
    );
    assert.equal(await ui.page.locator('#status-text').textContent(), 'File conflict needs attention');
    assert.equal(await ui.page.locator('#load-disk').textContent(), 'Load disk version');
    assert.equal(await ui.page.locator('#keep-local').textContent(), 'Keep my text');

    await ui.page.locator('#keep-local').click();
    const resolution = await ui.lastPosted();
    assert.ok(resolution && resolution.type === 'resolveConflict');
    assert.equal(resolution.resolution, 'mine');
    assert.equal(resolution.text, '- item local');
    assert.ok(resolution.seq > 0);
    assert.equal(await ui.page.locator('#keep-local').isDisabled(), true);

    await ui.receive(
      statusMessage({
        status: 'saved',
        canEdit: true,
        savedAt: Date.UTC(2027, 0, 1, 12, 0, 0),
        ackSeq: resolution.seq,
      }),
    );
    assert.equal(await ui.isEditable(), true);
    assert.equal(await ui.page.locator('#conflict-banner').isVisible(), false);
    assert.equal(await ui.page.locator('#status-text').textContent(), 'Autosaved');

    await ui.receive(
      statusMessage({
        status: 'conflict',
        canEdit: false,
        detail: 'The note file changed elsewhere again.',
        ackSeq: resolution.seq,
      }),
    );
    await ui.page.locator('#load-disk').click();
    const diskResolution = await ui.lastPosted();
    assert.ok(diskResolution && diskResolution.type === 'resolveConflict');
    assert.equal(diskResolution.resolution, 'disk');
    assert.equal(diskResolution.text, '- item local');
    assert.equal(diskResolution.seq, resolution.seq);
    await ui.receive(
      statusMessage({
        status: 'saved',
        canEdit: true,
        savedAt: Date.UTC(2027, 0, 1, 12, 1, 0),
        ackSeq: diskResolution.seq,
      }),
    );
    assert.equal(await ui.isEditable(), true);

    await ui.clickEditor();
    await ui.page.keyboard.press('Control+s');
    assert.deepEqual(await ui.lastPosted(), { type: 'saveNow', context: 1 });

    await ui.page.locator('#open-file').click();
    assert.deepEqual(await ui.lastPosted(), { type: 'openFile' });

    await ui.receive(
      statusMessage({
        status: 'error',
        canEdit: false,
        detail: 'Could not read the note file: denied',
        ackSeq: resolution.seq,
      }),
    );
    assert.equal(await ui.page.locator('#retry').isVisible(), true);
    await ui.page.locator('#retry').click();
    assert.deepEqual(await ui.lastPosted(), { type: 'retry', context: 1 });
    await ui.assertNoPageErrors();
  } finally {
    await ui.close();
  }
});

browserTest('without a workspace the editor is disabled, and switching folders locks and reloads it', async () => {
  const ui = await UiHarness.open('zh-cn');
  try {
    const folders = [
      { uri: ALPHA, name: 'Alpha' },
      { uri: BETA, name: 'Beta' },
    ];
    await ui.receive(
      baseState({
        locale: 'zh-cn',
        folders,
        selectedFolder: ALPHA,
        text: '# Alpha 工作区\n\n- **笔记**',
        status: 'saved',
      }),
    );
    await ui.waitForText('Alpha 工作区');
    assert.equal(await ui.page.locator('#heading').textContent(), '工作区笔记');
    assert.equal(await ui.page.locator('#open-file-label').textContent(), '打开文件');
    assert.equal(await ui.page.locator('.ProseMirror h1').textContent(), 'Alpha 工作区');
    assert.equal(await ui.page.locator('.ProseMirror strong').textContent(), '笔记');
    assert.equal(await ui.page.locator('#workspace-select').isVisible(), true);
    assert.equal(await ui.page.locator('#workspace-select').inputValue(), ALPHA);
    assert.equal(await ui.page.locator('#status-text').textContent(), '已与工作区同步');
    assert.match((await ui.page.locator('#bullet-hint').textContent()) ?? '', /Enter 新建项目符号/);

    await ui.page.locator('#workspace-select').selectOption(BETA);
    assert.deepEqual(await ui.lastPosted(), { type: 'selectFolder', folderUri: BETA });
    assert.equal(await ui.isEditable(), false);
    assert.equal(await ui.page.locator('#workspace-select').isDisabled(), true);
    assert.equal(await ui.page.locator('#status-text').textContent(), '正在切换工作区…');

    // A status update for the old context must not unlock the controls.
    await ui.receive(statusMessage({ status: 'saved', canEdit: true, ackSeq: 99 }));
    assert.equal(await ui.isEditable(), false);
    assert.equal(await ui.page.locator('#workspace-select').isDisabled(), true);
    assert.equal(await ui.page.locator('#status-text').textContent(), '正在切换工作区…');

    await ui.receive(
      baseState({
        locale: 'zh-cn',
        context: 2,
        folders,
        selectedFolder: BETA,
        status: 'loading',
        text: '',
        canEdit: false,
        replaceText: true,
        ackSeq: 0,
      }),
    );
    assert.equal(await ui.page.locator('#workspace-select').inputValue(), BETA);
    assert.equal(await ui.isEditable(), false);
    assert.equal(await ui.page.locator('#status-text').textContent(), '正在读取…');

    await ui.receive(
      baseState({
        locale: 'zh-cn',
        context: 2,
        folders,
        selectedFolder: BETA,
        status: 'saved',
        text: '# Beta 工作区\n\n- **内容**',
        canEdit: true,
        replaceText: true,
        ackSeq: 0,
      }),
    );
    await ui.waitForText('Beta 工作区');
    assert.equal(await ui.page.locator('.ProseMirror h1').textContent(), 'Beta 工作区');
    assert.equal(await ui.isEditable(), true);
    assert.equal(await ui.page.locator('#workspace-select').isDisabled(), false);
    assert.equal(await ui.page.locator('#status-text').textContent(), '已与工作区同步');

    await ui.receive(
      baseState({
        locale: 'zh-cn',
        context: 3,
        folders: [],
        selectedFolder: null,
        status: 'no-workspace',
        text: '',
        canEdit: false,
        replaceText: true,
        ackSeq: 0,
      }),
    );
    assert.equal(await ui.isEditable(), false);
    assert.equal(await ui.page.locator('#workspace-name').textContent(), '未打开工作区');
    assert.equal(await ui.page.locator('#open-file').isDisabled(), true);
    assert.equal(await ui.page.locator('#bullet-hint').isHidden(), true);
    assert.equal(await ui.page.locator('#status-text').textContent(), '输入已禁用');
    assert.equal(await ui.page.locator('#note-placeholder').isVisible(), true);
    assert.match(
      (await ui.page.locator('#note-placeholder').textContent()) ?? '',
      /请先打开一个工作区文件夹/,
    );
    await ui.assertNoPageErrors();
  } finally {
    await ui.close();
  }
});
