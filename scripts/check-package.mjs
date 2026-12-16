/** Checks the distribution files and import paths of the packed Grid package. */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const cache = path.join(root, 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const dir = mkdtempSync(path.join(cache, 'ui-consumer-'));
const npm = (cwd, ...args) => execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
  cwd, encoding: 'utf8', env: { ...process.env, npm_config_cache: path.join(cache, 'npm') },
});
try {
  const packed = JSON.parse(npm(root, 'pack', '--ignore-scripts', '--json', '--pack-destination', dir));
  const { name, filename } = Array.isArray(packed) ? packed[0] : packed['@fae-suite/grid'];
  const dependencies = { [name]: 'file:./' + filename };
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ private: true, type: 'module', dependencies }));
  npm(dir, 'install', '--ignore-scripts', '--no-audit', '--no-fund');
  const lock = JSON.parse(readFileSync(path.join(dir, 'package-lock.json'), 'utf8'));
  const frameworks = Object.keys(lock.packages).filter(key => /(?:^|\/)node_modules\/(?:react|react-dom|vue|@angular\/core)$/.test(key));
  assert.deepEqual(frameworks, []);
  const exportLibraries = Object.keys(lock.packages).filter(key => /(?:^|\/)node_modules\/(?:fflate|jspdf)$/.test(key));
  assert.deepEqual(exportLibraries, []);
  const entry = `import { createDataGridStore } from '@fae-suite/grid/data';
import { createDataGrid, createPropertyGrid, selectGridRow } from '@fae-suite/grid';
import { createComboBox, createTabSelector, createApplicationTabs, createTemporalPicker, openContextMenu } from '@fae-suite/ui';
import { createMenu } from '@fae-suite/core/menu';
if ([createDataGridStore, createDataGrid, createPropertyGrid, selectGridRow, createComboBox, createTabSelector, createApplicationTabs, createTemporalPicker, openContextMenu, createMenu].some(fn => typeof fn !== 'function')) throw Error('Missing export');`;
  writeFileSync(path.join(dir, 'consumer.mjs'), entry);
  writeFileSync(path.join(dir, 'consumer.ts'), entry);
  execFileSync(process.execPath, [
    path.join(root, 'node_modules/esbuild/bin/esbuild'), 'consumer.mjs',
    '--bundle', '--platform=browser', '--loader:.woff2=file', '--outdir=bundle',
  ], {
    cwd: dir, stdio: ['ignore', 'ignore', 'inherit'],
  });
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: {
    module: 'NodeNext', target: 'ES2020', types: [], strict: true, noEmit: true,
  }, files: ['consumer.ts'] }));
  execFileSync(process.execPath, ['consumer.mjs'], { cwd: dir, stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(root, 'node_modules/typescript/bin/tsc')], { cwd: dir, stdio: 'inherit' });
  assert.ok(existsSync(path.join(dir, 'node_modules/@fae-suite/ui/dist/dom/styles.css')));
  console.log('Packed data and DOM entry points resolve and bundle without frameworks or document export libraries.');
} finally {
  if (path.dirname(dir) !== cache) throw new Error('Unexpected fixture directory');
  rmSync(dir, { recursive: true, force: true });
}
