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

const textarea = getElement<HTMLTextAreaElement>('note');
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

let locale: Locale = 'en';
let messages: Messages = getMessages(locale);
let state: StateMessage | undefined;
let folderSignature = '';
let pendingFolderSelection: string | undefined;
let clientSeq = 0;
let lastAckSeq = 0;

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
  textarea.setAttribute('aria-label', messages.editorAriaLabel);
  retryButton.textContent = messages.status.retry;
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

function applyControls(): void {
  const current = state;
  if (!current) {
    return;
  }

  textarea.disabled = !current.canEdit;
  workspaceSelect.disabled = !current.canEdit;
  openButton.disabled = current.folders.length === 0;
  retryButton.disabled = false;
  retryButton.hidden = current.status !== 'error';
  textarea.placeholder =
    current.folders.length === 0 ? messages.placeholders.noWorkspace : messages.placeholders.default;
  textarea.classList.toggle('is-disabled', !current.canEdit);

  const showConflict = current.status === 'conflict';
  conflictBanner.hidden = !showConflict;
  loadDiskButton.disabled = false;
  keepLocalButton.disabled = false;
  if (showConflict) {
    conflictMessage.textContent = current.detail ?? messages.conflict.modified;
  }

  renderStatusVisual(current.status, current.detail, current.savedAt);
}

function renderState(next: StateMessage): void {
  pendingFolderSelection = undefined;
  locale = next.locale;
  messages = getMessages(locale);

  const previous = state;
  const sameContext = previous?.context === next.context;
  const hasUnacknowledgedEdits = sameContext && clientSeq > next.ackSeq;
  const shouldReplaceText = !sameContext || next.replaceText || !hasUnacknowledgedEdits;

  if (shouldReplaceText) {
    if (textarea.value !== next.text) {
      textarea.value = next.text;
      if (!sameContext) {
        textarea.scrollTop = 0;
      }
    }
    clientSeq = next.ackSeq;
    lastAckSeq = next.ackSeq;
    state = next;
  } else {
    // A host-driven refresh raced with local typing. Keep the newer textarea value;
    // the in-flight change message will make the host catch up.
    lastAckSeq = Math.max(lastAckSeq, next.ackSeq);
    state = { ...next, text: textarea.value };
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

textarea.addEventListener('input', () => {
  if (!state || !state.canEdit) {
    return;
  }

  const text = textarea.value;
  const seq = ++clientSeq;
  state = { ...state, text, status: 'dirty', detail: undefined };
  retryButton.hidden = true;
  conflictBanner.hidden = true;
  renderStatusVisual('dirty', undefined, state.savedAt);
  post({ type: 'change', context: state.context, text, seq });
});

function requestSave(): void {
  if (!state || !state.canEdit) {
    return;
  }
  post({ type: 'saveNow', context: state.context });
}

textarea.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    requestSave();
  }
});

textarea.addEventListener('blur', () => requestSave());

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
  textarea.disabled = true;
  workspaceSelect.disabled = true;
  retryButton.hidden = true;
  statusText.textContent = messages.status.switching;
  statusText.title = statusText.textContent;
  statusTime.textContent = '';
  statusDot.className = 'status-dot status-loading';
  statusDot.title = statusText.textContent;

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
    text: textarea.value,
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
    text: textarea.value,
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

post({ type: 'ready' });
