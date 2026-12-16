/** Builds the React grid adapter and its declarations for publication. */

import { build } from 'esbuild';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { posix } from 'node:path';

await build({
  entryPoints: {
    index: 'src/react/index.ts',
    'data-grid': 'src/react/data-grid/index.ts',
    'property-grid': 'src/react/property-grid/index.ts',
  },
  outdir: 'dist/react',
  splitting: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2020',
  jsx: 'automatic',
  bundle: true,
  packages: 'external',
});

await build({
  entryPoints: ['src/dom/styles.css', 'src/dom/data-grid.css', 'src/dom/property-grid.css'],
  bundle: true, packages: 'external', outdir: 'dist/dom',
});
await copyFile('src/dom/grid/styles/tableHeader.css', 'dist/dom/table-header.css');

const angular = await readFile('dist/angular/index.js', 'utf8');
const [imports, ...grids] = angular.split(/(?=^export class )/m);
const declarations = [];
for (const body of grids) {
  const name = body.match(/^export class (\w+)/)[1];
  await writeFile('dist/angular/' + name + '.js', imports + body);
  declarations.push('export { ' + name + ' } from "./' + name + '.js";');
}
if (grids.length) await writeFile('dist/angular/index.js', declarations.join('\n'));
const vue = 'dist/vue/index.js';
await writeFile(vue, (await readFile(vue, 'utf8')).replaceAll(' = component(', ' = /* @__PURE__ */ component('));

const manifest = JSON.parse(await readFile('package.json', 'utf8'));
await mkdir('dist/browser', { recursive: true });
await mkdir('dist/entries', { recursive: true });
for (const [key, target] of Object.entries(manifest.exports)) {
  if (!target.browser) continue;
  if (target.import.startsWith('./dist/entries/')) {
    const [, slug, adapter] = key.split('/');
    const component = slug.replace(/(^|-)([a-z])/g, (_, dash, c) => c.toUpperCase());
    const name = adapter === 'element' ? 'define' + component : adapter ? component : 'create' + component;
    const source = manifest.exports[adapter ? './' + adapter : '.'];
    for (const field of ['types', 'import']) {
      const from = adapter === 'angular' && field === 'import' ? 'angular/' + name + '.js' : source[field].slice(7).replace(/\.d\.ts$/, '.js');
      await writeFile(target[field], 'export { ' + name + ' } from "../' + from + '";\n');
    }
  }
  const name = posix.relative(posix.dirname(target.browser), target.import);
  const css = manifest.exports[key.split('/').slice(0, 2).join('/') + '.css'] ?? manifest.exports['./styles.css'];
  const stylesheet = posix.relative(posix.dirname(target.browser), css);
  await writeFile(target.browser, `import "${stylesheet}";\nexport * from "${name}";\n`);
}
