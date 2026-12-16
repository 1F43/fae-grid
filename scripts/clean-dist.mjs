/** Removes prior build output so stale files cannot enter the next package. */

import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = path.resolve(root, 'dist');
if (path.relative(root, output) !== 'dist') throw new Error('Unexpected grid build directory');
rmSync(output, { recursive: true, force: true });
