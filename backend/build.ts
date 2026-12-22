// Bundle src/main.ts into build/Code.js for Apps Script.
// esbuild wraps everything in an IIFE exposed as `App`; Apps Script can only see
// top-level function declarations, so thin wrappers are appended at the end.
import { build } from 'esbuild';
import { appendFileSync, copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('build', { recursive: true });
await build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  format: 'iife',
  globalName: 'App',
  target: 'es2019',
  outfile: 'build/Code.js',
  logLevel: 'info',
});
appendFileSync(
  'build/Code.js',
  `
function doPost(e) { return App.doPost(e); }
function doGet(e) { return App.doGet(e); }
function setup() { return App.setup(); }
`,
);
copyFileSync('appsscript.json', 'build/appsscript.json');
console.log('Built build/Code.js');
