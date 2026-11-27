import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const windows = process.platform === 'win32';
const localPython = join(root, '.venv', windows ? 'Scripts/python.exe' : 'bin/python');
const customPython = process.env.EVON_PYTHON?.trim();
const options = { cwd: root, stdio: 'inherit', windowsHide: true };

try {
  if (!customPython && !existsSync(localPython)) {
    execFileSync(windows ? 'python' : 'python3', ['-m', 'venv', '.venv'], options);
  }
  execFileSync(customPython || localPython, ['-m', 'pip', 'install', '--disable-pip-version-check', '-r', 'requirements-documents.txt'], options);
} catch {
  console.error('Document setup failed. Install Python 3.10–3.14 with pip, then retry npm run documents:setup.');
  process.exitCode = 1;
}
