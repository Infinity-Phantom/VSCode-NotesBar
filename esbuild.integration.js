const esbuild = require('esbuild');

esbuild
  .build({
    entryPoints: ['test/integration/suite.ts'],
    outfile: 'dist-test/integration.js',
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node20',
    external: ['vscode'],
    sourcemap: 'inline',
    logLevel: 'info',
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
