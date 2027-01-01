/** Resolves suite versions for release testing and packaging before npm ci. */

import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const scope = '@fae-suite/core'.split('/')[0] + '/';
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const lockFile = 'package-lock.json';
const originalLock = readFileSync(lockFile, 'utf8');
const locked = JSON.parse(originalLock).packages;

async function latestVersion(name) {
  const response = await fetch('https://registry.npmjs.org/' + name.replace('/', '%2F'), {
    headers: { Accept: 'application/vnd.npm.install-v1+json', 'Cache-Control': 'no-cache' },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Error('Cannot check ' + name + ': registry returned ' + response.status);
  const { versions } = await response.json();
  const stable = Object.keys(versions).filter(version => /^\d+\.\d+\.\d+$/.test(version));
  if (!stable.length) throw Error('No stable release for ' + name);
  return stable.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
}

const manifest = read('package.json');
const names = Object.keys(manifest.dependencies)
  .filter(name => name.startsWith(scope));
const versions = Object.fromEntries(await Promise.all(names.map(async name => [name, await latestVersion(name)])));
const entries = Object.entries(versions);

function upToDate(packages) {
  if (entries.some(([name, version]) => packages['node_modules/' + name]?.version !== version)) return false;
  return Object.entries(packages).every(([path, pkg]) => {
    const name = path.split('node_modules/').at(-1);
    return !Object.hasOwn(versions, name) || pkg.version === versions[name];
  });
}

function checkLock(packages) {
  if (!upToDate(packages)) throw Error('Could not resolve a single current version of each suite package.');
  for (const path of new Set([...Object.keys(locked), ...Object.keys(packages)])) {
    if (!path.includes('node_modules/') || path.split('node_modules/').at(-1).startsWith(scope)) continue;
    if (packages[path]?.version !== locked[path]?.version) {
      throw Error('Update would change locked dependency ' + path);
    }
  }
}

function refresh() {
  const source = readFileSync('package.json', 'utf8');
  try {
    const deps = manifest.dependencies;
    for (const [name, version] of entries) {
      deps[name] = (deps[name].startsWith('^') ? '^' : '') + version;
    }
    writeFileSync('package.json', JSON.stringify(manifest, null, 2) + '\n');
    execSync('npm install --package-lock-only --ignore-scripts --no-audit --no-fund --prefer-online', { stdio: 'inherit' });
    checkLock(read(lockFile).packages);
  } catch (error) {
    writeFileSync('package.json', source);
    writeFileSync(lockFile, originalLock);
    throw error;
  }
}

if (!upToDate(locked)) refresh();
console.log(entries.map(([name, version]) => name + '@' + version).join(', '));
