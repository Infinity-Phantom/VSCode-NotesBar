import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { pickPreferredFolder } from './folders';
import { renderWebviewHtml } from './html';
import {
  APP_NAME,
  formatMessage,
  getMessages,
  resolveLocale,
  type Locale,
  type Messages,
} from './i18n';
import {
  DEFAULT_AUTOSAVE_DELAY_MS,
  DEFAULT_NOTE_SETTINGS,
  FolderInfo,
  MAX_AUTOSAVE_DELAY_MS,
  MIN_AUTOSAVE_DELAY_MS,
  NOTE_DIRECTORY,
  NOTE_FILE_NAME,
  NOTE_RELATIVE_PATH,
  NoteSettings,
  NoteStatus,
  StateMessage,
  StatusMessage,
  VIEW_ID,
  isWebviewMessage,
} from './protocol';

const SELECTED_FOLDER_KEY = 'notesbar.selectedFolder';
const EXTERNAL_CHANGE_DEBOUNCE_MS = 180;

interface ReadResult {
  exists: boolean;
  text: string;
}

/**
 * Owns the note document for the active workspace folder.
 *
 * All target changes go through the serialized `operations` queue. Saves go through
 * `saveChain`, and every target change awaits that chain first, so a slow write can
 * never land in the wrong workspace. Typing only mutates the in-memory draft and
 * schedules a save, keeping input responsive.
 */
export class NotesViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = VIEW_ID;

  private view?: vscode.WebviewView;
  private viewListeners: vscode.Disposable[] = [];

  private folders: vscode.WorkspaceFolder[] = [];
  private folder?: vscode.WorkspaceFolder;
  private target?: vscode.Uri;
  private contextId = 0;
  private lastSeq = 0;

  private draft = '';
  private savedText = '';
  private savedExists = false;
  private savedAt?: number;
  private status: NoteStatus = 'no-workspace';
  private detail?: string;
  private readOnlyError = false;
  private conflict = false;
  private settings: NoteSettings = { ...DEFAULT_NOTE_SETTINGS };

  private saveTimer?: ReturnType<typeof setTimeout>;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private saveChain: Promise<void> = Promise.resolve();
  private operations: Promise<void> = Promise.resolve();

  private watcher?: vscode.FileSystemWatcher;
  private watcherListeners: vscode.Disposable[] = [];

  private initialized = false;
  private disposed = false;
  private shuttingDown = false;
  private readonly locale: Locale;
  private readonly messages: Messages;
  private readonly workspaceFoldersListener: vscode.Disposable;
  private readonly configurationListener: vscode.Disposable;

  constructor(private readonly extensionContext: vscode.ExtensionContext) {
    this.locale = resolveLocale(vscode.env.language);
    this.messages = getMessages(this.locale);
    this.settings = this.readSettings();
    this.workspaceFoldersListener = vscode.workspace.onDidChangeWorkspaceFolders(() => {
      if (!this.initialized || this.disposed || this.shuttingDown) {
        return;
      }
      this.enqueue(() => this.syncWorkspaceFolders());
    });
    this.configurationListener = vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration('notesbar') || this.disposed) {
        return;
      }
      this.settings = this.readSettings();
      if (this.initialized) {
        if (this.saveTimer) {
          this.scheduleAutoSave();
        }
        this.sendState();
      }
    });
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    if (this.disposed || this.shuttingDown) {
      return;
    }

    this.detachView();
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionContext.extensionUri, 'dist'),
        vscode.Uri.joinPath(this.extensionContext.extensionUri, 'media'),
      ],
    };
    webviewView.webview.html = this.getHtml(webviewView.webview);

    this.viewListeners.push(
      webviewView.webview.onDidReceiveMessage((message: unknown) => this.onMessage(message)),
      webviewView.onDidChangeVisibility(() => {
        if (!webviewView.visible) {
          this.flushWhenHidden();
        }
      }),
      webviewView.onDidDispose(() => {
        if (this.view === webviewView) {
          this.detachView();
        }
      }),
    );

    this.ensureInitialized();
  }

  /** Flushes pending work when VS Code shuts the extension host down. */
  async shutdown(): Promise<void> {
    if (this.disposed) {
      return;
    }

    this.shuttingDown = true;
    this.clearSaveTimer();
    this.clearRefreshTimer();

    await this.operations.catch(() => undefined);

    if (this.target && !this.conflict) {
      try {
        await this.enqueueSave();
      } catch (error) {
        console.error('[NotesBar] Failed to save during shutdown', error);
      }
    }

    this.disposeResources();
  }

  // ---------------------------------------------------------------------------
  // View wiring
  // ---------------------------------------------------------------------------

  private detachView(): void {
    for (const listener of this.viewListeners) {
      listener.dispose();
    }
    this.viewListeners = [];
    this.view = undefined;
  }

  private ensureInitialized(): void {
    if (this.initialized) {
      return;
    }
    this.initialized = true;
    this.enqueue(() => this.syncWorkspaceFolders());
  }

  private onMessage(raw: unknown): void {
    if (this.disposed || this.shuttingDown || !isWebviewMessage(raw)) {
      return;
    }

    switch (raw.type) {
      case 'ready':
        this.enqueue(async () => {
          this.sendState(true);
        });
        break;
      case 'change':
        this.handleChange(raw.context, raw.text, raw.seq);
        break;
      case 'saveNow':
        if (raw.context === this.contextId) {
          this.saveNow();
        }
        break;
      case 'selectFolder':
        this.enqueue(() => this.selectFolder(raw.folderUri));
        break;
      case 'resolveConflict':
        if (raw.context === this.contextId) {
          this.enqueue(() => this.resolveConflict(raw.resolution, raw.text, raw.seq));
        }
        break;
      case 'retry':
        if (raw.context === this.contextId) {
          this.enqueue(() => this.retry());
        }
        break;
      case 'openFile':
        this.enqueue(() => this.openNoteFile());
        break;
    }
  }

  /**
   * Serializes workspace-level work. Errors are contained so later operations still run.
   */
  private enqueue(task: () => Promise<void>): void {
    if (this.disposed) {
      return;
    }

    this.operations = this.operations
      .then(async () => {
        if (this.disposed) {
          return;
        }
        await task();
      })
      .catch((error: unknown) => {
        if (this.disposed) {
          return;
        }
        console.error('[NotesBar] Operation failed', error);
        void vscode.window.showErrorMessage(`${APP_NAME}: ${toErrorMessage(error)}`);
        this.sendState();
      });
  }

  // ---------------------------------------------------------------------------
  // Workspace and folder lifecycle
  // ---------------------------------------------------------------------------

  private readSettings(): NoteSettings {
    const config = vscode.workspace.getConfiguration('notesbar');
    const rawDelay = config.get<unknown>('autosaveDelay', DEFAULT_AUTOSAVE_DELAY_MS);
    const rawBullet = config.get<unknown>('bulletOnNewLine', true);
    const autosaveDelay =
      typeof rawDelay === 'number' && Number.isFinite(rawDelay)
        ? Math.min(MAX_AUTOSAVE_DELAY_MS, Math.max(MIN_AUTOSAVE_DELAY_MS, Math.round(rawDelay)))
        : DEFAULT_AUTOSAVE_DELAY_MS;
    const bulletOnNewLine = typeof rawBullet === 'boolean' ? rawBullet : true;
    return { autosaveDelay, bulletOnNewLine };
  }

  private async syncWorkspaceFolders(): Promise<void> {
    const workspaceFolders = [...(vscode.workspace.workspaceFolders ?? [])];
    const selectedUri = this.folder?.uri.toString();
    const selected = selectedUri
      ? workspaceFolders.find((folder) => folder.uri.toString() === selectedUri)
      : undefined;

    // The selected folder survived a multi-root edit: keep the current document loaded.
    if (this.folder && selected && this.target) {
      this.folders = workspaceFolders;
      this.folder = selected;
      this.sendState();
      return;
    }

    await this.leaveCurrentFolder();
    this.folders = workspaceFolders;

    if (workspaceFolders.length === 0) {
      this.enterNoWorkspace();
      this.sendState(true);
      return;
    }

    const stored = this.extensionContext.workspaceState.get<string>(SELECTED_FOLDER_KEY);
    const chosenInfo = pickPreferredFolder(this.folderInfos(), stored);
    const chosen = chosenInfo
      ? workspaceFolders.find((folder) => folder.uri.toString() === chosenInfo.uri)
      : undefined;

    if (!chosen) {
      this.enterNoWorkspace();
      this.sendState(true);
      return;
    }

    await this.startFolder(chosen);
  }

  private async selectFolder(folderUri: string): Promise<void> {
    const next = this.folders.find((folder) => folder.uri.toString() === folderUri);
    if (!next || this.folder?.uri.toString() === folderUri) {
      this.sendState();
      return;
    }

    if (this.conflict) {
      // Switching would discard the user's unresolved draft.
      this.sendState();
      return;
    }

    try {
      await this.flushWrites();
    } catch (error) {
      this.failSave(error);
      // Restores the selector and disables state after an unsuccessful switch attempt.
      this.sendState();
      return;
    }

    if (this.disposed) {
      return;
    }

    await this.startFolder(next);
  }

  /**
   * Runs only when the current folder is being replaced (workspace edit or folder switch).
   * An unresolved conflict is resolved in favor of local text here so closing or switching
   * a folder never silently drops what the user typed.
   */
  private async leaveCurrentFolder(): Promise<void> {
    if (!this.target) {
      return;
    }

    if (this.conflict) {
      this.conflict = false;
      this.status = 'dirty';
    }

    try {
      await this.flushWrites();
    } catch (error) {
      void vscode.window.showErrorMessage(
        `${APP_NAME}: ${formatMessage(this.messages.host.saveBeforeSwitchFailed, {
          error: toErrorMessage(error),
        })}`,
      );
    }

    this.clearSaveTimer();
    this.clearRefreshTimer();
    this.disposeWatcher();
  }

  private async startFolder(folder: vscode.WorkspaceFolder): Promise<void> {
    this.clearSaveTimer();
    this.clearRefreshTimer();
    this.disposeWatcher();

    this.folder = folder;
    this.target = vscode.Uri.joinPath(folder.uri, NOTE_DIRECTORY, NOTE_FILE_NAME);
    this.contextId += 1;
    this.lastSeq = 0;

    const target = this.target;
    const contextId = this.contextId;

    this.draft = '';
    this.savedText = '';
    this.savedExists = false;
    this.savedAt = undefined;
    this.detail = undefined;
    this.readOnlyError = false;
    this.conflict = false;
    this.status = 'loading';

    this.installWatcher(folder);
    this.sendState(true);

    try {
      await this.extensionContext.workspaceState.update(
        SELECTED_FOLDER_KEY,
        folder.uri.toString(),
      );
    } catch (error) {
      console.warn('[NotesBar] Could not persist the selected workspace folder', error);
    }

    await this.loadTarget(target, contextId);
  }

  private enterNoWorkspace(): void {
    this.clearSaveTimer();
    this.clearRefreshTimer();
    this.disposeWatcher();

    this.folder = undefined;
    this.target = undefined;
    this.contextId += 1;
    this.lastSeq = 0;

    this.draft = '';
    this.savedText = '';
    this.savedExists = false;
    this.savedAt = undefined;
    this.detail = undefined;
    this.readOnlyError = false;
    this.conflict = false;
    this.status = 'no-workspace';
  }

  private async loadTarget(target: vscode.Uri, contextId: number): Promise<void> {
    try {
      const result = await this.readNote(target);
      if (!this.isCurrent(target, contextId)) {
        return;
      }

      this.draft = result.text;
      this.savedText = result.text;
      this.savedExists = result.exists;
      this.savedAt = undefined;
      this.detail = undefined;
      this.readOnlyError = false;
      this.conflict = false;
      this.status = result.exists ? 'saved' : 'idle';
      this.sendState(true);
    } catch (error) {
      if (!this.isCurrent(target, contextId)) {
        return;
      }

      // Without a reliable disk baseline, editing could overwrite unknown content.
      this.draft = '';
      this.savedText = '';
      this.savedExists = false;
      this.savedAt = undefined;
      this.readOnlyError = true;
      this.conflict = false;
      this.status = 'error';
      this.detail = formatMessage(this.messages.host.readFailed, {
        error: toErrorMessage(error),
      });
      this.sendState(true);
    }
  }

  // ---------------------------------------------------------------------------
  // Editing, autosave and conflicts
  // ---------------------------------------------------------------------------

  private canEdit(): boolean {
    return (
      Boolean(this.target) &&
      !this.readOnlyError &&
      !this.conflict &&
      this.status !== 'loading' &&
      this.status !== 'no-workspace'
    );
  }

  private handleChange(contextId: number, text: string, seq: number): void {
    if (contextId !== this.contextId || !this.canEdit()) {
      return;
    }

    if (seq <= this.lastSeq) {
      // A delayed message from an older webview instance or older keystroke.
      if (text === this.draft) {
        this.sendStatus();
      }
      return;
    }

    this.lastSeq = seq;
    if (text === this.draft) {
      this.sendStatus();
      return;
    }

    this.draft = text;
    this.detail = undefined;
    this.status = 'dirty';
    this.scheduleAutoSave();
    this.sendStatus();
  }

  private scheduleAutoSave(): void {
    this.clearSaveTimer();
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      this.triggerAutoSave();
    }, this.settings.autosaveDelay);
  }

  private triggerAutoSave(): void {
    if (!this.target || this.conflict || this.readOnlyError) {
      return;
    }

    const targetKey = this.target.toString();
    const contextId = this.contextId;

    void this.enqueueSave().catch((error: unknown) => {
      if (this.target?.toString() === targetKey && this.contextId === contextId) {
        this.failSave(error);
      }
    });
  }

  private saveNow(): void {
    if (
      !this.target ||
      this.conflict ||
      this.readOnlyError ||
      this.status === 'loading'
    ) {
      return;
    }

    const targetKey = this.target.toString();
    const contextId = this.contextId;

    void this.flushWrites().catch((error: unknown) => {
      if (this.target?.toString() === targetKey && this.contextId === contextId) {
        this.failSave(error);
      }
    });
  }

  private flushWhenHidden(): void {
    this.saveNow();
  }

  private enqueueSave(): Promise<void> {
    const next = this.saveChain.then(() => this.writeDirtyLoop());
    // Keep the chain usable after an error; callers receive the rejection from `next`.
    this.saveChain = next.catch(() => undefined);
    return next;
  }

  private async flushWrites(): Promise<void> {
    this.clearSaveTimer();
    await this.enqueueSave();
  }

  private async writeDirtyLoop(): Promise<void> {
    if (this.conflict || !this.target || this.readOnlyError) {
      return;
    }

    if (this.draft === this.savedText) {
      // The user may have reverted their edit after a failed save.
      if (this.status === 'dirty' || this.status === 'saving' || this.status === 'error') {
        this.detail = undefined;
        this.status = this.savedExists ? 'saved' : 'idle';
        this.sendStatus();
      }
      return;
    }

    while (this.target && !this.conflict && this.draft !== this.savedText) {
      const target = this.target;
      const contextId = this.contextId;
      const folder = this.folder;
      const text = this.draft;

      if (!folder) {
        throw new Error(this.messages.host.noWorkspaceFolder);
      }

      this.detail = undefined;
      this.status = 'saving';
      this.sendStatus();

      await vscode.workspace.fs.createDirectory(
        vscode.Uri.joinPath(folder.uri, NOTE_DIRECTORY),
      );
      await vscode.workspace.fs.writeFile(target, Buffer.from(text, 'utf8'));

      if (!this.isCurrent(target, contextId)) {
        return;
      }

      this.savedText = text;
      this.savedExists = true;
      this.savedAt = Date.now();
      this.detail = undefined;
      this.status = this.draft === text ? 'saved' : 'dirty';
      this.sendStatus();
    }
  }

  private failSave(error: unknown): void {
    this.status = 'error';
    this.readOnlyError = false;
    this.detail = formatMessage(this.messages.host.saveFailed, {
      error: toErrorMessage(error),
    });
    this.sendStatus();
  }

  private async refreshFromDisk(target: vscode.Uri, contextId: number): Promise<void> {
    if (!this.isCurrent(target, contextId) || this.readOnlyError || this.status === 'loading') {
      return;
    }

    // Let an in-flight write settle so our own write is not mistaken for an external edit.
    await this.saveChain;

    if (!this.isCurrent(target, contextId)) {
      return;
    }

    let result: ReadResult;
    try {
      result = await this.readNote(target);
    } catch (error) {
      if (!this.isCurrent(target, contextId) || this.conflict) {
        return;
      }
      if (this.draft === this.savedText) {
        this.readOnlyError = true;
        this.detail = formatMessage(this.messages.host.readDiskFailed, {
          error: toErrorMessage(error),
        });
        this.status = 'error';
        this.sendStatus();
      }
      return;
    }

    if (!this.isCurrent(target, contextId)) {
      return;
    }

    if (result.exists === this.savedExists && result.text === this.savedText) {
      return;
    }

    if (this.conflict) {
      // Remember the latest disk version while the user decides which side to keep.
      this.savedText = result.text;
      this.savedExists = result.exists;
      this.detail = result.exists
        ? this.messages.conflict.modified
        : this.messages.conflict.deleted;
      this.sendStatus();
      return;
    }

    const localIsClean = this.draft === this.savedText;
    if (localIsClean || result.text === this.draft) {
      this.clearSaveTimer();
      this.draft = result.text;
      this.savedText = result.text;
      this.savedExists = result.exists;
      this.savedAt = undefined;
      this.detail = undefined;
      this.conflict = false;
      this.status = result.exists ? 'saved' : 'idle';
      // replaceText=false: if a keystroke is still in flight, keep the textarea editable
      // and let the resulting local edit win instead of overwriting it mid-typing.
      this.sendState();
      return;
    }

    // Local edits and a different disk version exist at the same time. Stop autosaving.
    this.clearSaveTimer();
    this.savedText = result.text;
    this.savedExists = result.exists;
    this.conflict = true;
    this.detail = result.exists
      ? this.messages.conflict.modified
      : this.messages.conflict.deleted;
    this.status = 'conflict';
    this.sendStatus();
  }

  private async resolveConflict(
    resolution: 'disk' | 'mine',
    localText: string,
    seq: number,
  ): Promise<void> {
    if (!this.conflict) {
      this.sendState();
      return;
    }

    if (resolution === 'mine' && localText !== this.draft) {
      // Include the very latest keystrokes shown in the editor, even if a conflict
      // status was delivered before their change message was processed.
      this.draft = localText;
    }
    if (resolution === 'mine') {
      this.lastSeq = Math.max(this.lastSeq, seq);
    }

    this.conflict = false;
    this.detail = undefined;

    if (resolution === 'disk') {
      this.draft = this.savedText;
      this.savedAt = undefined;
      this.status = this.savedExists ? 'saved' : 'idle';
      this.sendState(true);
      return;
    }

    if (this.draft === this.savedText) {
      this.status = this.savedExists ? 'saved' : 'idle';
      this.sendStatus();
      return;
    }

    this.status = 'dirty';
    this.sendStatus();

    try {
      await this.flushWrites();
    } catch (error) {
      this.failSave(error);
    }
  }

  private async retry(): Promise<void> {
    if (!this.target || this.status === 'loading') {
      this.sendStatus();
      return;
    }

    if (this.readOnlyError) {
      this.readOnlyError = false;
      this.detail = undefined;
      this.status = 'loading';
      this.sendStatus();
      await this.loadTarget(this.target, this.contextId);
      return;
    }

    if (this.conflict) {
      this.sendStatus();
      return;
    }

    try {
      await this.flushWrites();
    } catch (error) {
      this.failSave(error);
    }
  }

  private async openNoteFile(): Promise<void> {
    if (!this.target || !this.folder || this.readOnlyError) {
      if (!this.folder) {
        void vscode.window.showInformationMessage(
          `${APP_NAME}: ${this.messages.host.openNeedsWorkspace}`,
        );
      } else if (this.readOnlyError) {
        void vscode.window.showErrorMessage(
          `${APP_NAME}: ${this.messages.host.openReadOnly}`,
        );
      }
      return;
    }

    if (this.conflict) {
      if (!this.savedExists) {
        void vscode.window.showInformationMessage(
          `${APP_NAME}: ${this.messages.host.openDeletedConflict}`,
        );
        return;
      }

      try {
        const document = await vscode.workspace.openTextDocument(this.target);
        await vscode.window.showTextDocument(document, { preview: false });
      } catch (error) {
        void vscode.window.showErrorMessage(
          `${APP_NAME}: ${formatMessage(this.messages.host.openFileFailed, {
            error: toErrorMessage(error),
          })}`,
        );
      }
      return;
    }

    try {
      await this.flushWrites();
    } catch (error) {
      this.failSave(error);
      return;
    }

    const target = this.target;
    if (!target) {
      return;
    }

    try {
      let exists = await this.fileExists(target);
      if (!exists) {
        // Opening a note that does not exist yet creates an empty file in .vscode.
        // If content is held locally (for example it was deleted outside VS Code),
        // rewrite that content so the editor and the panel agree.
        const content = this.draft;
        await vscode.workspace.fs.createDirectory(
          vscode.Uri.joinPath(this.folder.uri, NOTE_DIRECTORY),
        );
        await vscode.workspace.fs.writeFile(target, Buffer.from(content, 'utf8'));
        exists = true;

        this.savedText = content;
        this.savedExists = exists;
        this.savedAt = content === '' ? undefined : Date.now();
        this.detail = undefined;
        this.status =
          this.draft === content ? (content === '' ? 'idle' : 'saved') : 'dirty';
        this.sendStatus();
      }

      const document = await vscode.workspace.openTextDocument(target);
      await vscode.window.showTextDocument(document, { preview: false });
    } catch (error) {
      void vscode.window.showErrorMessage(
        `${APP_NAME}: ${formatMessage(this.messages.host.openFileFailed, {
          error: toErrorMessage(error),
        })}`,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // File system helpers and watcher
  // ---------------------------------------------------------------------------

  private async readNote(target: vscode.Uri): Promise<ReadResult> {
    try {
      const bytes = await vscode.workspace.fs.readFile(target);
      return { exists: true, text: Buffer.from(bytes).toString('utf8') };
    } catch (error) {
      if (isFileNotFound(error)) {
        return { exists: false, text: '' };
      }
      throw error;
    }
  }

  private async fileExists(target: vscode.Uri): Promise<boolean> {
    try {
      await vscode.workspace.fs.stat(target);
      return true;
    } catch (error) {
      if (isFileNotFound(error)) {
        return false;
      }
      throw error;
    }
  }

  private installWatcher(folder: vscode.WorkspaceFolder): void {
    this.disposeWatcher();

    try {
      const watcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(folder, NOTE_RELATIVE_PATH),
      );
      const schedule = () => this.scheduleExternalRefresh();
      this.watcherListeners.push(
        watcher.onDidChange(schedule),
        watcher.onDidCreate(schedule),
        watcher.onDidDelete(schedule),
      );
      this.watcher = watcher;
    } catch (error) {
      console.warn('[NotesBar] Could not watch the note file', error);
    }
  }

  private disposeWatcher(): void {
    for (const listener of this.watcherListeners) {
      listener.dispose();
    }
    this.watcherListeners = [];
    this.watcher?.dispose();
    this.watcher = undefined;
  }

  private scheduleExternalRefresh(): void {
    const target = this.target;
    const contextId = this.contextId;
    if (!target) {
      return;
    }

    this.clearRefreshTimer();
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined;
      if (!target || this.disposed) {
        return;
      }
      this.enqueue(() => this.refreshFromDisk(target, contextId));
    }, EXTERNAL_CHANGE_DEBOUNCE_MS);
  }

  private isCurrent(target: vscode.Uri, contextId: number): boolean {
    return this.target?.toString() === target.toString() && this.contextId === contextId;
  }

  private clearSaveTimer(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
    }
  }

  private clearRefreshTimer(): void {
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = undefined;
    }
  }

  private disposeResources(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearSaveTimer();
    this.clearRefreshTimer();
    this.disposeWatcher();
    this.detachView();
    this.workspaceFoldersListener.dispose();
    this.configurationListener.dispose();
  }

  // ---------------------------------------------------------------------------
  // Messages to the webview
  // ---------------------------------------------------------------------------

  private folderInfos(): FolderInfo[] {
    return this.folders.map((folder) => ({
      uri: folder.uri.toString(),
      name: folder.name,
    }));
  }

  private sendState(replaceText = false): void {
    const view = this.view;
    if (!view) {
      return;
    }

    const message: StateMessage = {
      type: 'state',
      locale: this.locale,
      settings: { ...this.settings },
      context: this.contextId,
      folders: this.folderInfos(),
      selectedFolder: this.folder?.uri.toString() ?? null,
      text: this.draft,
      status: this.status,
      detail: this.detail,
      savedAt: this.savedAt,
      canEdit: this.canEdit(),
      replaceText,
      ackSeq: this.lastSeq,
    };
    void Promise.resolve(view.webview.postMessage(message)).catch(() => undefined);
  }

  private sendStatus(): void {
    const view = this.view;
    if (!view) {
      return;
    }

    const message: StatusMessage = {
      type: 'status',
      context: this.contextId,
      status: this.status,
      detail: this.detail,
      savedAt: this.savedAt,
      canEdit: this.canEdit(),
      ackSeq: this.lastSeq,
    };
    void Promise.resolve(view.webview.postMessage(message)).catch(() => undefined);
  }

  // ---------------------------------------------------------------------------
  // Webview HTML
  // ---------------------------------------------------------------------------

  private getHtml(webview: vscode.Webview): string {
    const nonce = randomBytes(16).toString('base64url');
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionContext.extensionUri, 'dist', 'webview.js'),
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionContext.extensionUri, 'media', 'main.css'),
    );
    return renderWebviewHtml({
      cspSource: webview.cspSource,
      nonce,
      scriptUri: scriptUri.toString(),
      styleUri: styleUri.toString(),
      locale: this.locale,
    });
  }
}

function isFileNotFound(error: unknown): boolean {
  return error instanceof vscode.FileSystemError && error.code === 'FileNotFound';
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) {
      return message;
    }
  }
  return String(error);
}
