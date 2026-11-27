import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { fileImportLimit } from '../shared/document-formats.js';
import { HarnessError, maxAttachmentCharacters } from './harness.js';

const run = promisify(execFile);
const windows = process.platform === 'win32';
const root = fileURLToPath(new URL('../', import.meta.url));
const pythonScript = join(root, 'scripts', 'read-document.py');
const legacyScript = join(root, 'scripts', 'read-legacy-document.mjs');
const localPython = join(root, '.venv', windows ? 'Scripts/python.exe' : 'bin/python');
const childEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(?:path|pathext|systemroot|windir|temp|tmp|tmpdir|home|userprofile|appdata|localappdata|lang|lc_.+|ld_library_path)$/i.test(key)));
const setupHint = 'Run npm run documents:setup to enable .pdf and .docx attachments.';

export async function readDocument(path, name, signal) {
  const stat = await lstat(path).catch(() => null);
  if (!stat?.isFile() || stat.size > fileImportLimit(name)) {
    throw new HarnessError(`${name} could not be opened as a local document under 12 MB.`);
  }
  const legacy = extname(path).toLowerCase() === '.doc';
  const python = process.env.EVON_PYTHON?.trim() || (existsSync(localPython) ? localPython : windows ? 'python' : 'python3');
  const options = { signal, timeout: 30_000, maxBuffer: 512 * 1024, encoding: 'utf8', env: childEnv, windowsHide: true };
  const parameters = [path, String(maxAttachmentCharacters)];
  try {
    const { stdout } = legacy
      ? await run(process.execPath, [legacyScript, ...parameters], options)
      : await run(python, ['-I', '-X', 'utf8', pythonScript, ...parameters], options);
    const text = stdout.trim();
    if (!text) throw new HarnessError(`${name} contains no extractable text. For a scanned PDF, run OCR before attaching it.`);
    return text;
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof HarnessError) throw error;
    if (!legacy && (error.code === 'ENOENT' || error.code === 20)) throw new HarnessError(setupHint);
    if (error.code === 22) throw new HarnessError(`${name} exceeds 80,000 characters after conversion. Attach a shorter copy or selected pages.`);
    if (error.killed) throw new HarnessError(`${name} took too long to convert.`);
    throw new HarnessError(`${name} could not be read. Check that it opens and is unlocked, then import it again.`);
  }
}
