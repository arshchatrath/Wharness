import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const files = ['server', 'shared', 'src', 'scripts', 'test'].flatMap(directory =>
  readdirSync(join(root, directory), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && /\.m?js$/.test(entry.name))
    .map(entry => join(entry.parentPath, entry.name)));

for (const path of [join(root, 'vite.config.js'), ...files.sort()]) {
  const check = spawnSync(process.execPath, ['--check', path], { stdio: 'inherit' });
  if (check.error) throw check.error;
  if (check.status !== 0) process.exit(check.status ?? 1);
}
