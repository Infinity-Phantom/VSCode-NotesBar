import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_AUTOSAVE_DELAY_MS,
  DEFAULT_NOTE_SETTINGS,
  MAX_AUTOSAVE_DELAY_MS,
  MIN_AUTOSAVE_DELAY_MS,
  NOTE_RELATIVE_PATH,
  isWebviewMessage,
} from '../src/protocol';

test('notes are stored in the workspace .vscode directory', () => {
  assert.equal(NOTE_RELATIVE_PATH, '.vscode/notes.md');
  assert.equal(DEFAULT_AUTOSAVE_DELAY_MS, 500);
  assert.deepEqual(DEFAULT_NOTE_SETTINGS, { autosaveDelay: 500, bulletOnNewLine: true });
  assert.ok(MIN_AUTOSAVE_DELAY_MS <= DEFAULT_AUTOSAVE_DELAY_MS);
  assert.ok(DEFAULT_AUTOSAVE_DELAY_MS <= MAX_AUTOSAVE_DELAY_MS);
});

test('accepts valid webview messages', () => {
  assert.equal(isWebviewMessage({ type: 'ready' }), true);
  assert.equal(isWebviewMessage({ type: 'change', context: 3, text: '你好', seq: 1 }), true);
  assert.equal(isWebviewMessage({ type: 'saveNow', context: 1 }), true);
  assert.equal(isWebviewMessage({ type: 'selectFolder', folderUri: 'file:///work' }), true);
  assert.equal(
    isWebviewMessage({
      type: 'resolveConflict',
      context: 2,
      resolution: 'disk',
      text: 'x',
      seq: 4,
    }),
    true,
  );
  assert.equal(isWebviewMessage({ type: 'retry', context: 2 }), true);
  assert.equal(isWebviewMessage({ type: 'openFile' }), true);
});

test('rejects malformed webview messages', () => {
  assert.equal(isWebviewMessage(undefined), false);
  assert.equal(isWebviewMessage({ type: 'change', context: 2 }), false);
  assert.equal(isWebviewMessage({ type: 'change', text: 'x' }), false);
  assert.equal(isWebviewMessage({ type: 'change', context: 2, text: 'x' }), false);
  assert.equal(isWebviewMessage({ type: 'selectFolder' }), false);
  assert.equal(
    isWebviewMessage({
      type: 'resolveConflict',
      context: 2,
      resolution: 'other',
      text: 'x',
      seq: 4,
    }),
    false,
  );
  assert.equal(
    isWebviewMessage({ type: 'resolveConflict', context: 2, resolution: 'mine', seq: 4 }),
    false,
  );
  assert.equal(
    isWebviewMessage({ type: 'resolveConflict', context: 2, resolution: 'mine', text: 'x' }),
    false,
  );
  assert.equal(isWebviewMessage({ type: 'unknown' }), false);
});
