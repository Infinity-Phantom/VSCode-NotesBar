import { runTests } from '@vscode/test-electron';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const testRoot = path.join(root, 'test-workspaces');
const alpha = path.join(testRoot, 'Alpha');
const beta = path.join(testRoot, 'Beta');
const workspaceFile = path.join(testRoot, 'notesbar.code-workspace');
const testsEntry = path.join(root, 'dist-test', 'integration.js');

// The harness shell may run Electron-based tools in Node mode. VS Code must start
// as a normal desktop application for the extension host tests.
delete process.env.ELECTRON_RUN_AS_NODE;

function findVsCodeExecutable() {
  const candidates = [
    process.env.NOTESBAR_VSCODE_EXE,
    'D:\\Program Files\\Microsoft VS Code\\Code.exe',
    path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
    '/Applications/Visual Studio Code.app/Contents/MacOS/Electron',
    '/usr/share/code/code',
    '/usr/bin/code',
  ].filter((candidate) => typeof candidate === 'string' && candidate.length > 0);
  return candidates.find((candidate) => existsSync(candidate));
}

async function main() {
  await rm(testRoot, { recursive: true, force: true });
  await mkdir(alpha, { recursive: true });
  await mkdir(beta, { recursive: true });
  await writeFile(path.join(alpha, 'README.md'), '# Alpha workspace\n', 'utf8');
  await writeFile(path.join(beta, 'README.md'), '# Beta workspace\n', 'utf8');
  await writeFile(
    workspaceFile,
    JSON.stringify(
      {
        folders: [
          { path: 'Alpha', name: 'Alpha' },
          { path: 'Beta', name: 'Beta' },
        ],
        settings: {
          'workbench.startupEditor': 'none',
          'security.workspace.trust.enabled': false,
        },
      },
      null,
      2,
    ),
    'utf8',
  );

  const vscodeExecutablePath = findVsCodeExecutable();
  if (!vscodeExecutablePath) {
    console.log('No local VS Code executable found; @vscode/test-electron will download one.');
  } else {
    console.log(`Using VS Code at ${vscodeExecutablePath}`);
  }

  const baseOptions = {
    extensionDevelopmentPath: root,
    extensionTestsPath: testsEntry,
    ...(vscodeExecutablePath ? { vscodeExecutablePath } : {}),
  };
  const commonFlags = [
    '--disable-workspace-trust',
    '--skip-welcome',
    '--skip-release-notes',
  ];

  try {
    await runTests({
      ...baseOptions,
      launchArgs: [workspaceFile, ...commonFlags],
      extensionTestsEnv: {
        NOTESBAR_SCENARIO: 'workspace',
        NOTESBAR_PROJECT_ROOT: root,
      },
    });

    await runTests({
      ...baseOptions,
      launchArgs: commonFlags,
      extensionTestsEnv: {
        NOTESBAR_SCENARIO: 'empty',
        NOTESBAR_PROJECT_ROOT: root,
      },
    });
  } finally {
    await rm(testRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
