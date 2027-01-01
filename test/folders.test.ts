import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickPreferredFolder } from '../src/folders';

const folders = [
  { uri: 'file:///workspace/alpha', name: 'alpha' },
  { uri: 'file:///workspace/beta', name: 'beta' },
];

test('returns undefined when no workspace folder is open', () => {
  assert.equal(pickPreferredFolder([], undefined), undefined);
});

test('falls back to the first folder when nothing was stored', () => {
  assert.deepEqual(pickPreferredFolder(folders, undefined), folders[0]);
});

test('keeps the stored folder when it still belongs to the workspace', () => {
  assert.deepEqual(pickPreferredFolder(folders, folders[1]?.uri), folders[1]);
});

test('falls back to the first folder when the stored folder disappeared', () => {
  assert.deepEqual(pickPreferredFolder(folders, 'file:///workspace/removed'), folders[0]);
});
