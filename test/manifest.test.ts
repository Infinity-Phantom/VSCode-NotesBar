import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

interface Manifest {
  main: string;
  icon: string;
  engines: { vscode: string };
  contributes: {
    viewsContainers: {
      secondarySidebar?: Array<{ id: string; title: string; icon: string }>;
      activitybar?: unknown;
    };
    views: Record<string, Array<{ type?: string; id: string; name: string; icon?: string }>>;
    commands?: Array<{ command: string; title: string; category?: string; icon?: string }>;
  };
}

const root = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as Manifest;

test('requires a VS Code version that supports the secondary sidebar contribution point', () => {
  const minimum = manifest.engines.vscode.replace(/^\^/, '');
  assert.ok(Number(minimum.split('.')[1]) >= 106, 'engines.vscode must be at least 1.106');
});

test('contributes the NotesBar view container to the right-hand secondary sidebar only', () => {
  const containers = manifest.contributes.viewsContainers;
  const secondary = containers.secondarySidebar;

  assert.ok(Array.isArray(secondary) && secondary.length === 1);
  assert.equal(secondary[0]?.id, 'notesbar');
  assert.equal(secondary[0]?.title, 'NotesBar');
  assert.equal(secondary[0]?.icon, 'media/notesbar.svg');
  assert.equal(containers.activitybar, undefined);
});

test('contributes a single webview view registered by the extension entry point', () => {
  const views = manifest.contributes.views;
  const notes = views.notesbar;

  assert.ok(Array.isArray(notes) && notes.length === 1);
  assert.equal(notes[0]?.id, 'notesbar.notes');
  assert.equal(notes[0]?.type, 'webview');
  assert.equal(notes[0]?.name, '工作区笔记');
  assert.equal(notes[0]?.icon, 'media/notesbar.svg');
  assert.ok(existsSync(new URL(`../${manifest.main}`, import.meta.url)), 'built extension entry must exist');
  assert.ok(existsSync(new URL('../dist/webview.js', import.meta.url)), 'built webview bundle must exist');
});

test('contributes a command that can reveal the view in the secondary sidebar', () => {
  const commands = manifest.contributes.commands ?? [];
  const open = commands.find((command) => command.command === 'notesbar.open');

  assert.ok(open, 'notesbar.open command should be contributed');
  assert.equal(open.category, 'NotesBar');
  assert.equal(open.title, '打开工作区笔记');
  assert.equal(open.icon, 'media/notesbar.svg');
});

test('ships a 128px PNG extension icon and the monochrome sidebar icon', () => {
  assert.equal(manifest.icon, 'media/icon.png');

  const png = readFileSync(new URL(`../${manifest.icon}`, import.meta.url));
  assert.deepEqual([...png.subarray(1, 4)], [0x50, 0x4e, 0x47], 'extension icon must be a PNG');
  assert.equal(png.readUInt32BE(16), 128, 'extension icon width must be 128px');
  assert.equal(png.readUInt32BE(20), 128, 'extension icon height must be 128px');
  assert.ok(png.length < 1024 * 1024, 'extension icon must stay under the 1 MB limit');

  const sidebar = readFileSync(new URL('../media/notesbar.svg', import.meta.url), 'utf8');
  assert.match(sidebar, /<svg[^>]*width="24"[^>]*height="24"/);
  assert.match(sidebar, /viewBox="0 0 24 24"/);
  const artwork = readFileSync(new URL('../media/icon.svg', import.meta.url), 'utf8');
  assert.match(artwork, /viewBox="0 0 128 128"/);
});
