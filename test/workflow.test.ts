import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const workflowUrl = new URL('../.github/workflows/publish.yml', import.meta.url);
const packageUrl = new URL('../package.json', import.meta.url);

test('publish workflow lives in the directory GitHub Actions scans', () => {
  assert.ok(existsSync(workflowUrl), '.github/workflows/publish.yml must exist');
  assert.equal(
    existsSync(new URL('../.github/workflow/publish.yml', import.meta.url)),
    false,
    'the legacy .github/workflow directory must not be used',
  );
});

test('publish workflow uses Node 22 and trusted publishing through OIDC', () => {
  const workflow = readFileSync(workflowUrl, 'utf8');
  assert.match(workflow, /branches:\s*\[main\]/);
  assert.match(workflow, /environment:\s*production/);
  assert.match(workflow, /id-token:\s*write/);
  assert.match(workflow, /node-version:\s*22/);
  assert.match(workflow, /npx @vscode\/vsce publish --oidc/);
  assert.doesNotMatch(workflow, /secrets\.|VSCE_PAT|--pat\b/i);
});

test('the locked vsce release supports trusted publishing', () => {
  const manifest = JSON.parse(readFileSync(packageUrl, 'utf8')) as {
    devDependencies: Record<string, string>;
  };
  const vsceVersion = manifest.devDependencies['@vscode/vsce'];

  assert.ok(vsceVersion, '@vscode/vsce must be declared in devDependencies');
  assert.match(
    vsceVersion,
    /^\^?4\./,
    '@vscode/vsce 4.0.0 or newer is required for --oidc',
  );
});
