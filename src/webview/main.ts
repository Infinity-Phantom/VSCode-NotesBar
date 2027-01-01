import type {
  FolderInfo,
  HostMessage,
  NoteStatus,
  StateMessage,
  StatusMessage,
  WebviewMessage,
} from '../protocol';
import {
  getMessages,
  htmlLanguageTag,
  type Locale,
  type Messages,
} from '../i18n';
import { createNotesEditor, type NotesEditorHandle } from './editor';

interface VsCodeApi {
  postMessage(message: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();

function getElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing element #${id}`);
  }
  return element as T;
}

const heading = getElement<HTMLHeadingElement>('heading');
const openFileLabel = getElement<HTMLSpanElement>('open-file-label');
const pathChip = getElement<HTMLSpanElement>('path-chip');
const workspaceSelect = getElement<HTMLSelectElement>('workspace-select');
const workspaceName = getElement<HTMLSpanElement>('workspace-name');
const openButton = getElement<HTMLButtonElement>('open-file');
const retryButton = getElement<HTMLButtonElement>('retry');
const conflictBanner = getElement<HTMLDivElement>('conflict-banner');
const conflictMessage = getElement<HTMLParagraphElement>('conflict-message');
const loadDiskButton = getElement<HTMLButtonElement>('load-disk');
const keepLocalButton = getElement<HTMLButtonElement>('keep-local');
const statusDot = getElement<HTMLSpanElement>('status-dot');
const statusText = getElement<HTMLSpanElement>('status-text');
const statusTime = getElement<HTMLSpanElement>('status-time');
const editorWrap = getElement<HTMLElement>('editor-wrap');
const editorMount = getElement<HTMLDivElement>('note-editor');
const placeholder = getElement<HTMLDivElement>('note-placeholder');
const bulletHint = getElement<HTMLDivElement>('bullet-hint');

let locale: Locale = 'en';
let messages: Messages = getMessages(locale);
let state: StateMessage | undefined;
let folderSignature = '';
let pendingFolderSelection: string | undefined;
let clientSeq = 0;
let lastAckSeq = 0;
let bulletOnNewLine = true;

function post(message: WebviewMessage): void {
  vscode.postMessage(message);
}

function formatClock(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

function renderStatusVisual(
  status: NoteStatus,
  detail: string | undefined,
  savedAt: number | undefined,
): void {
  const labels: Record<NoteStatus, string> = {
    'no-workspace': messages.status.disabled,
    loading: messages.status.loading,
    idle: messages.status.idle,
    saved: savedAt ? messages.status.saved : messages.status.synced,
    dirty: messages.status.dirty,
    saving: messages.status.saving,
    error: detail ?? messages.status.retryFallback,
    conflict: messages.status.conflict,
  };
  const label = labels[status];

  const tooltip = detail ?? label;
  statusText.textContent = label;
  statusText.title = tooltip;
  statusDot.className = `status-dot status-${status}`;
  statusDot.title = tooltip;

  if (status === 'saved' && savedAt) {
    statusTime.textContent = formatClock(savedAt);
    statusTime.title = new Date(savedAt).toLocaleString();
  } else {
    statusTime.textContent = '';
    statusTime.title = '';
  }
}

function applyLocalization(): void {
  document.documentElement.lang = htmlLanguageTag(locale);
  heading.textContent = messages.heading;
  openFileLabel.textContent = messages.openFileLabel;
  openButton.title = messages.openFileTitle;
  workspaceSelect.setAttribute('aria-label', messages.workspaceSelectAriaLabel);
  pathChip.title = messages.pathTitle;
  loadDiskButton.textContent = messages.loadDiskLabel;
  keepLocalButton.textContent = messages.keepMineLabel;
  retryButton.textContent = messages.status.retry;
  bulletHint.textContent = messages.bulletHint;
  notesEditor.setAriaLabel(messages.editorAriaLabel);
}

function renderWorkspaceSelector(folders: FolderInfo[], selectedFolder: string | null): void {
  const nextSignature = folders.map((folder) => `${folder.uri}\u0000${folder.name}`).join('\u0001');
  if (nextSignature !== folderSignature) {
    folderSignature = nextSignature;
    workspaceSelect.replaceChildren(
      ...folders.map((folder) => new Option(folder.name, folder.uri)),
    );
  }

  if (folders.length > 1) {
    workspaceSelect.hidden = false;
    workspaceName.hidden = true;
    workspaceSelect.value = selectedFolder ?? folders[0]?.uri ?? '';
    if (workspaceSelect.selectedIndex < 0) {
      workspaceSelect.selectedIndex = 0;
    }
    return;
  }

  workspaceSelect.hidden = true;
  workspaceName.hidden = false;

  const onlyFolder = folders[0];
  const name = onlyFolder ? onlyFolder.name : messages.workspacePlaceholder;
  workspaceName.textContent = name;
  workspaceName.title = name;
  workspaceName.classList.toggle('muted', folders.length === 0);
}

function updatePlaceholder(): void {
  const current = state;
  let text = '';
  if (current) {
    if (current.folders.length === 0) {
      text = messages.placeholders.noWorkspace;
    } else if (notesEditor.isEmpty() && !notesEditor.isFocused()) {
      text = messages.placeholders.default;
    }
  }
  placeholder.textContent = text;
  placeholder.classList.toggle('visible', text.length > 0);
}

function applyControls(): void {
  const current = state;
  if (!current) {
    return;
  }

  notesEditor.setEditable(current.canEdit);
  editorWrap.classList.toggle('is-disabled', !current.canEdit);
  workspaceSelect.disabled = !current.canEdit;
  openButton.disabled = current.folders.length === 0;
  retryButton.disabled = false;
  retryButton.hidden = current.status !== 'error';
  bulletHint.hidden = !current.settings.bulletOnNewLine || current.folders.length === 0;

  const showConflict = current.status === 'conflict';
  conflictBanner.hidden = !showConflict;
  loadDiskButton.disabled = false;
  keepLocalButton.disabled = false;
  if (showConflict) {
    conflictMessage.textContent = current.detail ?? messages.conflict.modified;
  }

  renderStatusVisual(current.status, current.detail, current.savedAt);
  updatePlaceholder();
}

function renderState(next: StateMessage): void {
  pendingFolderSelection = undefined;
  locale = next.locale;
  messages = getMessages(locale);
  bulletOnNewLine = next.settings.bulletOnNewLine;

  const previous = state;
  const sameContext = previous?.context === next.context;
  const hasUnacknowledgedEdits = sameContext && clientSeq > next.ackSeq;
  const shouldReplaceContent = !sameContext || next.replaceText || !hasUnacknowledgedEdits;

  if (shouldReplaceContent) {
    notesEditor.setMarkdown(next.text, !sameContext || next.replaceText);
    clientSeq = next.ackSeq;
    lastAckSeq = next.ackSeq;
    state = next;
  } else {
    // A host-driven refresh raced with local typing. Keep the newer editor content;
    // the in-flight change message will make the host catch up.
    lastAckSeq = Math.max(lastAckSeq, next.ackSeq);
    state = { ...next, text: notesEditor.getMarkdown() };
  }

  applyLocalization();
  renderWorkspaceSelector(next.folders, next.selectedFolder);
  applyControls();
}

function renderStatus(next: StatusMessage): void {
  if (!state || next.context !== state.context || pendingFolderSelection !== undefined) {
    return;
  }

  lastAckSeq = Math.max(lastAckSeq, next.ackSeq);
  state = {
    ...state,
    status: next.status,
    detail: next.detail,
    savedAt: next.savedAt,
    canEdit: next.canEdit,
  };
  applyControls();
}

function handleEditorUpdate(markdown: string): void {
  if (!state || !state.canEdit) {
    return;
  }

  const seq = ++clientSeq;
  state = { ...state, text: markdown, status: 'dirty', detail: undefined };
  retryButton.hidden = true;
  conflictBanner.hidden = true;
  renderStatusVisual('dirty', undefined, state.savedAt);
  updatePlaceholder();
  post({ type: 'change', context: state.context, text: markdown, seq });
}

function requestSave(): void {
  if (!state || !state.canEdit) {
    return;
  }
  post({ type: 'saveNow', context: state.context });
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    requestSave();
  }
});

workspaceSelect.addEventListener('change', () => {
  if (!state) {
    return;
  }

  const folderUri = workspaceSelect.value;
  pendingFolderSelection = folderUri;
  notesEditor.setEditable(false);
  editorWrap.classList.add('is-disabled');
  workspaceSelect.disabled = true;
  retryButton.hidden = true;
  statusText.textContent = messages.status.switching;
  statusText.title = statusText.textContent;
  statusTime.textContent = '';
  statusDot.className = 'status-dot status-loading';
  statusDot.title = statusText.textContent;
  updatePlaceholder();

  post({ type: 'selectFolder', folderUri });
});

retryButton.addEventListener('click', () => {
  if (!state) {
    return;
  }
  retryButton.disabled = true;
  post({ type: 'retry', context: state.context });
});

loadDiskButton.addEventListener('click', () => {
  if (!state) {
    return;
  }
  loadDiskButton.disabled = true;
  keepLocalButton.disabled = true;
  post({
    type: 'resolveConflict',
    context: state.context,
    resolution: 'disk',
    text: notesEditor.getMarkdown(),
    seq: clientSeq,
  });
});

keepLocalButton.addEventListener('click', () => {
  if (!state) {
    return;
  }
  loadDiskButton.disabled = true;
  keepLocalButton.disabled = true;
  post({
    type: 'resolveConflict',
    context: state.context,
    resolution: 'mine',
    text: notesEditor.getMarkdown(),
    seq: clientSeq,
  });
});

openButton.addEventListener('click', () => {
  if (openButton.disabled) {
    return;
  }
  post({ type: 'openFile' });
});

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  const message = event.data;
  if (typeof message !== 'object' || message === null) {
    return;
  }

  const hostMessage = message as Partial<HostMessage>;
  if (hostMessage.type === 'state') {
    renderState(hostMessage as StateMessage);
  } else if (hostMessage.type === 'status') {
    renderStatus(hostMessage as StatusMessage);
  }
});

const notesEditor: NotesEditorHandle = createNotesEditor({
  element: editorMount,
  initialMarkdown: '',
  isBulletOnNewLineEnabled: () => bulletOnNewLine,
  onUpdate: handleEditorUpdate,
  onFocusChange: () => updatePlaceholder(),
  onBlur: () => {
    updatePlaceholder();
    requestSave();
  },
});

editorWrap.addEventListener(
  'keydown',
  (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      event.stopPropagation();
      requestSave();
    }
  },
  true,
);

notesEditor.setEditable(false);
post({ type: 'ready' });
