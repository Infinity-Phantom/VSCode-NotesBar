import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { getMessages, htmlLanguageTag, resolveLocale } from '../../src/i18n';
import { NotesViewProvider } from '../../src/notesViewProvider';
import type {
  HostMessage,
  StateMessage,
  StatusMessage,
  WebviewMessage,
} from '../../src/protocol';
import { NOTE_DIRECTORY, NOTE_FILE_NAME } from '../../src/protocol';

const scenario = process.env.NOTESBAR_SCENARIO ?? 'workspace';
const projectRoot = process.env.NOTESBAR_PROJECT_ROOT ?? path.resolve(__dirname, '..');

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class MemoryMemento {
  private readonly values = new Map<string, unknown>();

  keys(): readonly string[] {
    return [...this.values.keys()];
  }

  get<T>(key: string): T | undefined;
  get<T>(key: string, defaultValue: T): T;
  get<T>(key: string, defaultValue?: T): T | undefined {
    if (this.values.has(key)) {
      return this.values.get(key) as T;
    }
    return defaultValue;
  }

  update(key: string, value: unknown): Thenable<void> {
    if (value === undefined) {
      this.values.delete(key);
    } else {
      this.values.set(key, value);
    }
    return Promise.resolve();
  }
}

/**
 * Drives NotesViewProvider with an in-memory WebviewView while using real VS Code
 * workspace and file system APIs. `current` mirrors what the real webview displays.
 */
class Harness {
  readonly messages: HostMessage[] = [];
  readonly memento = new MemoryMemento();
  readonly provider: NotesViewProvider;
  current?: StateMessage;
  html = '';
  private clientSeq = 0;
  private lastAckSeq = 0;

  private readonly receive = new vscode.EventEmitter<unknown>();
  private readonly visibility = new vscode.EventEmitter<void>();
  private readonly viewDisposed = new vscode.EventEmitter<void>();

  constructor() {
    const extensionContext = {
      extensionUri: vscode.Uri.file(projectRoot),
      workspaceState: this.memento,
    } as unknown as vscode.ExtensionContext;
    this.provider = new NotesViewProvider(extensionContext);

    const webview = {
      options: undefined,
      html: '',
      cspSource: 'vscode-webview://notesbar-test',
      asWebviewUri: (uri: vscode.Uri) => uri,
      onDidReceiveMessage: this.receive.event,
      postMessage: (message: HostMessage) => {
        this.messages.push(message);
        this.apply(message);
        return Promise.resolve(true);
      },
    };
    const view = {
      visible: true,
      webview,
      onDidChangeVisibility: this.visibility.event,
      onDidDispose: this.viewDisposed.event,
    };

    this.provider.resolveWebviewView(view as unknown as vscode.WebviewView);
    this.html = webview.html;
  }

  send(message: HarnessMessage): void {
    let outgoing = message as WebviewMessage;

    if (
      message.type === 'change' &&
      this.current &&
      message.context === this.current.context &&
      this.current.canEdit
    ) {
      // Mirrors the optimistic local update the webview performs on input.
      this.current = {
        ...this.current,
        text: message.text,
        status: 'dirty',
        detail: undefined,
      };
    }

    if (message.type === 'change') {
      outgoing = { ...message, seq: ++this.clientSeq } as WebviewMessage;
    } else if (message.type === 'resolveConflict') {
      outgoing = { ...message, seq: this.clientSeq } as WebviewMessage;
    }
    this.receive.fire(outgoing);
  }

  async waitFor(
    predicate: (state: StateMessage) => boolean,
    label: string,
    timeoutMs = 6000,
  ): Promise<StateMessage> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (this.current && predicate(this.current)) {
        return this.current;
      }
      await delay(25);
    }
    throw new Error(
      `Timed out waiting for ${label}. Current state: ${JSON.stringify(this.current)}. ` +
        `Recent messages: ${JSON.stringify(this.messages.slice(-6))}`,
    );
  }

  disposeEvents(): void {
    this.receive.dispose();
    this.visibility.dispose();
    this.viewDisposed.dispose();
  }

  private apply(message: HostMessage): void {
    if (message.type === 'state') {
      const sameContext = this.current?.context === message.context;
      if (!sameContext || message.replaceText) {
        this.clientSeq = message.ackSeq;
      }
      this.lastAckSeq = message.ackSeq;
      this.current = message;
      return;
    }

    const statusMessage = message as StatusMessage;
    if (this.current && statusMessage.context === this.current.context) {
      this.lastAckSeq = Math.max(this.lastAckSeq, statusMessage.ackSeq);
      this.current = {
        ...this.current,
        status: statusMessage.status,
        detail: statusMessage.detail,
        savedAt: statusMessage.savedAt,
        canEdit: statusMessage.canEdit,
      };
    }
  }
}

type HarnessMessage = {
  [K in WebviewMessage['type']]: Omit<Extract<WebviewMessage, { type: K }>, 'seq'>;
}[WebviewMessage['type']];

function pass(label: string): void {
  console.log(`PASS  ${label}`);
}

function requireWorkspaceFolder(name: string): vscode.WorkspaceFolder {
  const folder = (vscode.workspace.workspaceFolders ?? []).find((item) => item.name === name);
  assert.ok(folder, `Expected workspace folder "${name}" to be open`);
  return folder;
}

function noteUri(folder: vscode.WorkspaceFolder): vscode.Uri {
  return vscode.Uri.joinPath(folder.uri, NOTE_DIRECTORY, NOTE_FILE_NAME);
}

function notePath(folder: vscode.WorkspaceFolder): string {
  return path.join(folder.uri.fsPath, NOTE_DIRECTORY, NOTE_FILE_NAME);
}

async function readNote(folder: vscode.WorkspaceFolder): Promise<string> {
  return fs.readFile(notePath(folder), 'utf8');
}

async function removeNote(folder: vscode.WorkspaceFolder): Promise<void> {
  await fs.rm(notePath(folder), { force: true });
}

async function checkExtensionContribution(): Promise<void> {
  const extension = vscode.extensions.all.find(
    (candidate) =>
      candidate.packageJSON.name === 'notesbar' &&
      candidate.packageJSON.publisher === 'Infinity-Phantom',
  );
  assert.ok(extension, 'NotesBar should be loaded as Infinity-Phantom.notesbar');
  assert.equal(
    extension.packageJSON.contributes.viewsContainers.secondarySidebar[0].id,
    'notesbar',
  );
  await extension.activate();
  assert.equal(extension.isActive, true);
  const commands = await vscode.commands.getCommands(true);
  assert.ok(
    commands.includes('workbench.view.extension.notesbar'),
    'The secondary sidebar container command should be registered',
  );
  assert.ok(
    commands.includes('notesbar.notes.focus'),
    'The generated focus command for the contributed view should be registered',
  );
  assert.ok(commands.includes('notesbar.open'), 'The NotesBar open command should be registered');
  pass('extension activates and contributes its secondary sidebar container');
}

async function runWorkspaceScenario(): Promise<void> {
  const alpha = requireWorkspaceFolder('Alpha');
  const beta = requireWorkspaceFolder('Beta');
  await removeNote(alpha);
  await removeNote(beta);

  const harness = new Harness();
  let shutDown = false;

  try {
    harness.send({ type: 'ready' });
    const initial = await harness.waitFor(
      (state) =>
        state.folders.length === 2 &&
        state.selectedFolder === alpha.uri.toString() &&
        state.status === 'idle' &&
        state.canEdit &&
        state.text === '',
      'initial workspace load',
    );
    assert.match(harness.html, /Content-Security-Policy/);
    const locale = resolveLocale(vscode.env.language);
    const messages = getMessages(locale);
    assert.ok(harness.html.includes(`lang="${htmlLanguageTag(locale)}"`));
    assert.ok(harness.html.includes(`<h1 id="heading">${messages.heading}</h1>`));
    assert.match(harness.html, /webview\.js/);
    assert.match(harness.html, /main\.css/);
    assert.equal(harness.messages.some((message) => message.type === 'state'), true);
    pass('multi-root workspace loads the first folder and empty draft');

    const firstText = 'Hello，工作区！\n第二行 ✓';
    harness.send({ type: 'change', context: initial.context, text: firstText });
    const saved = await harness.waitFor(
      (state) =>
        state.status === 'saved' && state.text === firstText && typeof state.savedAt === 'number',
      'debounced autosave',
    );
    assert.equal(await readNote(alpha), firstText);
    assert.equal(saved.selectedFolder, alpha.uri.toString());
    pass('debounced autosave writes UTF-8 text into Alpha/.vscode/notes.md');

    harness.send({ type: 'change', context: saved.context, text: '快速输入 A' });
    harness.send({ type: 'change', context: saved.context, text: '快速输入 AB' });
    harness.send({ type: 'saveNow', context: saved.context });
    const explicit = await harness.waitFor(
      (state) => state.status === 'saved' && state.text === '快速输入 AB',
      'explicit save',
    );
    assert.equal(await readNote(alpha), '快速输入 AB');
    pass('explicit save flushes the latest of several rapid edits');

    harness.send({ type: 'selectFolder', folderUri: beta.uri.toString() });
    const betaState = await harness.waitFor(
      (state) =>
        state.selectedFolder === beta.uri.toString() &&
        state.folders.length === 2 &&
        state.status === 'idle' &&
        state.canEdit &&
        state.text === '',
      'switch to Beta',
    );
    assert.ok(betaState.context > explicit.context, 'switching folders creates a new context');
    assert.equal(await readNote(alpha), '快速输入 AB', 'Alpha content is kept after switching');
    assert.equal(
      harness.memento.get<string>('notesbar.selectedFolder'),
      beta.uri.toString(),
      'selected folder should be persisted in workspace state',
    );
    await assert.rejects(fs.access(notePath(beta)), 'empty beta should not create a note file');
    pass('switching folder flushes the old note and loads the empty Beta note');

    harness.send({ type: 'change', context: betaState.context, text: 'Beta 专属笔记' });
    await harness.waitFor(
      (state) =>
        state.selectedFolder === beta.uri.toString() &&
        state.status === 'saved' &&
        state.text === 'Beta 专属笔记',
      'save Beta note',
    );
    assert.equal(await readNote(beta), 'Beta 专属笔记');
    assert.equal(await readNote(alpha), '快速输入 AB', 'Beta edits must not touch Alpha');
    pass('each workspace folder keeps its own independent note file');

    harness.send({ type: 'selectFolder', folderUri: alpha.uri.toString() });
    const alphaAgain = await harness.waitFor(
      (state) =>
        state.selectedFolder === alpha.uri.toString() &&
        state.status === 'saved' &&
        state.text === '快速输入 AB' &&
        state.canEdit,
      'switch back to Alpha',
    );
    pass('switching back reloads the saved Alpha note');

    await fs.writeFile(notePath(alpha), '外部修改 1', 'utf8');
    const external = await harness.waitFor(
      (state) => state.text === '外部修改 1' && state.status === 'saved' && state.canEdit,
      'external modification sync',
    );
    assert.equal(external.savedAt, undefined, 'a reloaded file has no autosave timestamp');
    pass('a clean draft adopts external file changes');

    harness.send({ type: 'change', context: external.context, text: '本地草稿' });
    await fs.writeFile(notePath(alpha), '外部修改 2', 'utf8');
    const conflict = await harness.waitFor(
      (state) =>
        state.status === 'conflict' &&
        state.text === '本地草稿' &&
        !state.canEdit &&
        state.detail !== undefined,
      'conflict detection',
    );
    await delay(700);
    assert.equal(await readNote(alpha), '外部修改 2', 'conflict must stop autosave');
    assert.equal(harness.current?.status, 'conflict');
    harness.send({
      type: 'resolveConflict',
      context: conflict.context,
      resolution: 'disk',
      text: '本地草稿',
    });
    await harness.waitFor(
      (state) =>
        state.text === '外部修改 2' &&
        state.status === 'saved' &&
        state.canEdit &&
        state.detail === undefined,
      'load disk version',
    );
    assert.equal(await readNote(alpha), '外部修改 2');
    pass('external edits during a dirty draft create a conflict; disk version can be loaded');

    const afterDisk = harness.current as StateMessage;
    harness.send({ type: 'change', context: afterDisk.context, text: '本地最终版' });
    await fs.writeFile(notePath(alpha), '外部修改 3', 'utf8');
    const conflict2 = await harness.waitFor(
      (state) =>
        state.status === 'conflict' &&
        state.text === '本地最终版' &&
        !state.canEdit,
      'second conflict detection',
    );
    harness.send({
      type: 'resolveConflict',
      context: conflict2.context,
      resolution: 'mine',
      text: '本地最终版',
    });
    const mineResolved = await harness.waitFor(
      (state) =>
        state.text === '本地最终版' &&
        state.status === 'saved' &&
        state.canEdit &&
        typeof state.savedAt === 'number',
      'keep local version',
    );
    assert.equal(await readNote(alpha), '本地最终版');
    pass('choosing "keep mine" overwrites the external version only after confirmation');

    harness.send({ type: 'openFile' });
    const targetUri = noteUri(alpha).toString();
    const started = Date.now();
    while (Date.now() - started < 6000) {
      if (vscode.window.activeTextEditor?.document.uri.toString() === targetUri) {
        break;
      }
      await delay(25);
    }
    assert.equal(
      vscode.window.activeTextEditor?.document.uri.toString(),
      targetUri,
      'the note file should open in an editor',
    );
    assert.equal(vscode.window.activeTextEditor?.document.getText(), '本地最终版');
    pass('the open-file action opens the workspace note in a text editor');

    harness.send({ type: 'change', context: mineResolved.context, text: '关闭前立即保存' });
    await harness.provider.shutdown();
    shutDown = true;
    assert.equal(await readNote(alpha), '关闭前立即保存');
    pass('shutdown flushes a pending draft before the debounce timer fires');
  } finally {
    if (!shutDown) {
      await harness.provider.shutdown().catch(() => undefined);
    }
    harness.disposeEvents();
    await removeNote(alpha);
    await removeNote(beta);
  }
}

async function runEmptyScenario(): Promise<void> {
  assert.equal(
    (vscode.workspace.workspaceFolders ?? []).length,
    0,
    'the empty scenario must run in a window without workspace folders',
  );

  const harness = new Harness();
  try {
    harness.send({ type: 'ready' });
    const initial = await harness.waitFor(
      (state) =>
        state.status === 'no-workspace' &&
        state.folders.length === 0 &&
        state.selectedFolder === null,
      'no-workspace state',
    );
    assert.equal(initial.canEdit, false);
    assert.equal(initial.text, '');
    assert.match(harness.html, /id="note-editor"/);
    assert.match(harness.html, /id="note-placeholder"/);
    assert.doesNotMatch(harness.html, /<textarea/);
    pass('without a workspace the view reports no-workspace and disables editing');

    harness.send({ type: 'change', context: initial.context, text: '这段文字不应保存' });
    harness.send({ type: 'saveNow', context: initial.context });
    harness.send({ type: 'retry', context: initial.context });
    harness.send({ type: 'selectFolder', folderUri: 'file:///not-a-workspace' });
    await delay(650);
    assert.equal(harness.current?.text, '');
    assert.equal(harness.current?.status, 'no-workspace');
    assert.equal(harness.current?.canEdit, false);
    assert.equal(harness.current?.folders.length, 0);
    pass('input and file actions are ignored when no workspace is open');
  } finally {
    await harness.provider.shutdown().catch(() => undefined);
    harness.disposeEvents();
  }
}

async function runSettingsScenario(): Promise<void> {
  const alpha = requireWorkspaceFolder('Alpha');
  await removeNote(alpha);
  await vscode.workspace
    .getConfiguration('notesbar')
    .update('autosaveDelay', 1500, vscode.ConfigurationTarget.Workspace);
  await vscode.workspace
    .getConfiguration('notesbar')
    .update('bulletOnNewLine', false, vscode.ConfigurationTarget.Workspace);

  const harness = new Harness();
  let shutDown = false;
  try {
    harness.send({ type: 'ready' });
    const initial = await harness.waitFor(
      (state) =>
        state.folders.length === 2 &&
        state.status === 'idle' &&
        state.settings.autosaveDelay === 1500 &&
        state.settings.bulletOnNewLine === false,
      'settings loaded from workspace JSON config',
    );

    harness.send({ type: 'change', context: initial.context, text: 'Configured delay' });
    await delay(700);
    await assert.rejects(
      fs.access(notePath(alpha)),
      'autosave should wait for the configured delay',
    );
    await harness.waitFor(
      (state) =>
        state.status === 'saved' &&
        state.text === 'Configured delay' &&
        typeof state.savedAt === 'number',
      'autosave with configured delay',
      5000,
    );
    assert.equal(await readNote(alpha), 'Configured delay');
    pass('workspace settings.json values change the autosave delay');

    await vscode.workspace
      .getConfiguration('notesbar')
      .update('autosaveDelay', 100, vscode.ConfigurationTarget.Workspace);
    await vscode.workspace
      .getConfiguration('notesbar')
      .update('bulletOnNewLine', true, vscode.ConfigurationTarget.Workspace);
    const updated = await harness.waitFor(
      (state) => state.settings.autosaveDelay === 100 && state.settings.bulletOnNewLine === true,
      'live configuration update',
    );
    assert.equal(updated.settings.bulletOnNewLine, true);

    harness.send({ type: 'change', context: updated.context, text: 'Fast save' });
    const started = Date.now();
    await harness.waitFor(
      (state) => state.status === 'saved' && state.text === 'Fast save',
      'autosave after live delay update',
      2000,
    );
    assert.ok(Date.now() - started < 1000, 'the updated 100 ms delay should save quickly');
    assert.equal(await readNote(alpha), 'Fast save');
    pass('configuration updates apply live without reloading the window');

    await harness.provider.shutdown();
    shutDown = true;
  } finally {
    await vscode.workspace
      .getConfiguration('notesbar')
      .update('autosaveDelay', undefined, vscode.ConfigurationTarget.Workspace);
    await vscode.workspace
      .getConfiguration('notesbar')
      .update('bulletOnNewLine', undefined, vscode.ConfigurationTarget.Workspace);
    if (!shutDown) {
      await harness.provider.shutdown().catch(() => undefined);
    }
    harness.disposeEvents();
    await removeNote(alpha);
  }
}

export async function run(): Promise<void> {
  console.log(`NotesBar extension-host tests (scenario: ${scenario})`);
  await checkExtensionContribution();

  if (scenario === 'empty') {
    await runEmptyScenario();
  } else {
    await runWorkspaceScenario();
    await runSettingsScenario();
  }

  // Exercise the user-facing entry point with the real view provider and real webview.
  // This only opens the view; the scenario above already closed its fake provider.
  await vscode.commands.executeCommand('notesbar.open');
  await delay(250);
  pass('the "NotesBar: Open Workspace Notes" command reveals the view without errors');

  console.log(`NotesBar extension-host tests passed (scenario: ${scenario})`);
}
