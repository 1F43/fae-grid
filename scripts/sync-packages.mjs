/** Refreshes published suite packages before a build without upgrading third-party dependencies. */

import { execSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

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
// Keep tests and packing on the same versions resolved at the start of a release.
const lockOnly = process.argv.includes('--lock-only');
const versions = !lockOnly && process.env.SUITE_BUILD_LOCKED === 'true'
  ? Object.fromEntries(names.map(name => [name, locked['node_modules/' + name].version]))
  : Object.fromEntries(await Promise.all(names.map(async name => [name, await latestVersion(name)])));
const entries = Object.entries(versions);
const install = 'npm install --ignore-scripts --no-audit --no-fund --prefer-online';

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

function installed() {
  return entries.every(([name, version]) => {
    const file = 'node_modules/' + name + '/package.json';
    return existsSync(file) && read(file).version === version;
  });
}

function installPackages() {
  // A lock-only install can update npm's hidden cache before it replaces the actual files.
  rmSync('node_modules/.package-lock.json', { force: true });
  execSync(install + ' --no-save', { stdio: 'inherit' });
  if (!installed()) throw Error('The installed suite packages do not match the latest releases.');
}

function refresh() {
  const source = readFileSync('package.json', 'utf8');
  try {
    const deps = manifest.dependencies;
    for (const [name, version] of entries) {
      deps[name] = (deps[name].startsWith('^') ? '^' : '') + version;
    }
    writeFileSync('package.json', JSON.stringify(manifest, null, 2) + '\n');
    execSync(install + ' --package-lock-only', { stdio: 'inherit' });
    checkLock(read(lockFile).packages);
    if (!lockOnly) installPackages();
  } catch (error) {
    writeFileSync('package.json', source);
    writeFileSync(lockFile, originalLock);
    throw error;
  }
}

if (!upToDate(locked)) refresh();
else if (!lockOnly && !installed()) installPackages();
console.log(entries.map(([name, version]) => name + '@' + version).join(', '));
