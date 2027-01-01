import type { Locale } from './i18n';

export const VIEW_ID = 'notesbar.notes';
export const NOTE_DIRECTORY = '.vscode';
export const NOTE_FILE_NAME = 'notes.md';
export const NOTE_RELATIVE_PATH = `${NOTE_DIRECTORY}/${NOTE_FILE_NAME}`;
export const DEFAULT_AUTOSAVE_DELAY_MS = 500;
export const MIN_AUTOSAVE_DELAY_MS = 0;
export const MAX_AUTOSAVE_DELAY_MS = 60_000;

export type NoteStatus =
  | 'no-workspace'
  | 'loading'
  | 'idle'
  | 'saved'
  | 'dirty'
  | 'saving'
  | 'error'
  | 'conflict';

export interface FolderInfo {
  uri: string;
  name: string;
}

export interface NoteSettings {
  autosaveDelay: number;
  bulletOnNewLine: boolean;
}

export const DEFAULT_NOTE_SETTINGS: NoteSettings = {
  autosaveDelay: DEFAULT_AUTOSAVE_DELAY_MS,
  bulletOnNewLine: true,
};

/** A complete document state. The webview only replaces its content when it is safe to do so. */
export interface StateMessage {
  type: 'state';
  locale: Locale;
  settings: NoteSettings;
  context: number;
  folders: FolderInfo[];
  selectedFolder: string | null;
  text: string;
  status: NoteStatus;
  detail?: string;
  savedAt?: number;
  canEdit: boolean;
  replaceText: boolean;
  /** Latest client edit sequence processed by the host for this context. */
  ackSeq: number;
}

/** A lightweight update that never changes the markdown currently in the editor. */
export interface StatusMessage {
  type: 'status';
  context: number;
  status: NoteStatus;
  detail?: string;
  savedAt?: number;
  canEdit: boolean;
  /** Latest client edit sequence processed by the host for this context. */
  ackSeq: number;
}

export type HostMessage = StateMessage | StatusMessage;

export type WebviewMessage =
  | { type: 'ready' }
  | { type: 'change'; context: number; text: string; seq: number }
  | { type: 'saveNow'; context: number }
  | { type: 'selectFolder'; folderUri: string }
  | {
      type: 'resolveConflict';
      context: number;
      resolution: 'disk' | 'mine';
      text: string;
      seq: number;
    }
  | { type: 'retry'; context: number }
  | { type: 'openFile' };

export function isWebviewMessage(value: unknown): value is WebviewMessage {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const message = value as Record<string, unknown>;
  switch (message.type) {
    case 'ready':
    case 'openFile':
      return true;
    case 'change':
      return (
        typeof message.context === 'number' &&
        typeof message.text === 'string' &&
        typeof message.seq === 'number'
      );
    case 'saveNow':
    case 'retry':
      return typeof message.context === 'number';
    case 'selectFolder':
      return typeof message.folderUri === 'string';
    case 'resolveConflict':
      return (
        typeof message.context === 'number' &&
        typeof message.text === 'string' &&
        typeof message.seq === 'number' &&
        (message.resolution === 'disk' || message.resolution === 'mine')
      );
    default:
      return false;
  }
}
