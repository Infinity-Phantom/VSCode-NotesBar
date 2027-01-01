import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

interface Manifest {
  main: string;
  icon: string;
  description: string;
  version: string;
  engines: { vscode: string };
  contributes: {
    viewsContainers: {
      secondarySidebar?: Array<{ id: string; title: string; icon: string }>;
      activitybar?: unknown;
    };
    views: Record<string, Array<{ type?: string; id: string; name: string; icon?: string }>>;
    commands?: Array<{ command: string; title: string; category?: string; icon?: string }>;
    configuration?: {
      properties: Record<
        string,
        {
          type?: string;
          default?: unknown;
          minimum?: number;
          maximum?: number;
          markdownDescription?: string;
        }
      >;
    };
  };
}

const root = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as Manifest;
const lockfile = JSON.parse(
  readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'),
) as { version: string; packages: Record<string, { version?: string }> };
const nlsEn = JSON.parse(
  readFileSync(new URL('../package.nls.json', import.meta.url), 'utf8'),
) as Record<string, string>;
const nlsZhCn = JSON.parse(
  readFileSync(new URL('../package.nls.zh-cn.json', import.meta.url), 'utf8'),
) as Record<string, string>;

function resolveNls(value: string | undefined, nls: Record<string, string>): string | undefined {
  if (!value?.startsWith('%') || !value.endsWith('%')) {
    return value;
  }
  return nls[value.slice(1, -1)];
}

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
  assert.equal(notes[0]?.name, '%view.name%');
  assert.equal(notes[0]?.icon, 'media/notesbar.svg');
  assert.ok(existsSync(new URL(`../${manifest.main}`, import.meta.url)), 'built extension entry must exist');
  assert.ok(existsSync(new URL('../dist/webview.js', import.meta.url)), 'built webview bundle must exist');
});

test('contributes a command that can reveal the view in the secondary sidebar', () => {
  const commands = manifest.contributes.commands ?? [];
  const open = commands.find((command) => command.command === 'notesbar.open');

  assert.ok(open, 'notesbar.open command should be contributed');
  assert.equal(open.category, 'NotesBar');
  assert.equal(open.title, '%command.open.title%');
  assert.equal(open.icon, 'media/notesbar.svg');
});

test('localizes manifest strings in English by default and Simplified Chinese for zh-cn', () => {
  assert.equal(manifest.description, '%description%');
  assert.ok(nlsEn.description);
  assert.ok(nlsZhCn.description);
  assert.notEqual(nlsEn.description, nlsZhCn.description);

  const notes = manifest.contributes.views.notesbar;
  const open = manifest.contributes.commands?.find((command) => command.command === 'notesbar.open');
  assert.ok(notes?.[0]);
  assert.ok(open);

  assert.equal(resolveNls(notes[0].name, nlsEn), 'Workspace Notes');
  assert.equal(resolveNls(notes[0].name, nlsZhCn), '工作区笔记');
  assert.equal(resolveNls(open.title, nlsEn), 'Open Workspace Notes');
  assert.equal(resolveNls(open.title, nlsZhCn), '打开工作区笔记');
  assert.deepEqual(
    Object.keys(nlsEn).sort(),
    Object.keys(nlsZhCn).sort(),
    'English and Chinese manifest string files must expose the same keys',
  );
});

test('keeps package.json and package-lock.json versions in sync', () => {
  assert.equal(lockfile.version, manifest.version);
  assert.equal(lockfile.packages['']?.version, manifest.version);
});

test('contributes autosave delay and bullet-on-new-line settings with localized descriptions', () => {
  const properties = manifest.contributes.configuration?.properties ?? {};
  const delay = properties['notesbar.autosaveDelay'];
  const bullet = properties['notesbar.bulletOnNewLine'];

  assert.ok(delay, 'notesbar.autosaveDelay must be contributed');
  assert.equal(delay.type, 'number');
  assert.equal(delay.default, 500);
  assert.equal(delay.minimum, 0);
  assert.equal(delay.maximum, 60000);
  assert.match(delay.markdownDescription ?? '', /^%config\.autosaveDelay\.markdownDescription%$/);
  assert.ok(resolveNls(delay.markdownDescription, nlsEn)?.includes('milliseconds'));
  assert.ok(resolveNls(delay.markdownDescription, nlsZhCn)?.includes('毫秒'));

  assert.ok(bullet, 'notesbar.bulletOnNewLine must be contributed');
  assert.equal(bullet.type, 'boolean');
  assert.equal(bullet.default, true);
  assert.match(
    bullet.markdownDescription ?? '',
    /^%config\.bulletOnNewLine\.markdownDescription%$/,
  );
  assert.ok(resolveNls(bullet.markdownDescription, nlsEn)?.includes('Backspace'));
  assert.ok(resolveNls(bullet.markdownDescription, nlsZhCn)?.includes('Backspace'));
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
