import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { createTwoFilesPatch } from 'diff';
import { privateName } from '../shared/harness-policy.js';
import { HarnessError, pathParts, realFolder } from './harness.js';

const maxFile = 256_000;
const hidden = name => privateName(name) || /^(?:\.npmrc|\.netrc|\.ssh|\.share|credentials(?:\..*)?|id_(?:rsa|ed25519)|.*\.(?:key|pem|p12|pfx|sqlite(?:[-.].*)?))$/i.test(name);
const text = { type: 'string' };
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const schema = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });

export function workspaceFor(value) {
  return value ? realFolder(value) : '';
}

function target(root, path, { allowMissing = false, directory = false } = {}) {
  const parts = pathParts(path);
  if (parts.some(hidden)) throw new HarnessError('Choose a path without private files or directories.');
  let current = realFolder(root);
  if (current !== root) throw new HarnessError('The workspace path has changed. Select it again.');
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    const last = index === parts.length - 1;
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (last && allowMissing && !stat) return { path: current, stat };
    if (!stat || stat.isSymbolicLink() || ((!last || directory) ? !stat.isDirectory() : !stat.isFile())) {
      throw new HarnessError('Choose an existing workspace path without symbolic links.');
    }
    if (last) return { path: current, stat };
  }
}

function read(root, path, allowMissing = false) {
  const entry = target(root, path, { allowMissing });
  if (!entry.stat) return { ...entry, content: null };
  if (entry.stat.size > maxFile) throw new HarnessError('Choose a text file under 256 KB.');
  try {
    const content = decoder.decode(readFileSync(entry.path));
    if (content.includes('\0')) throw new Error();
    return { ...entry, content };
  } catch { throw new HarnessError('This file could not be read as UTF-8 text.'); }
}

function walk(root, folder, deep) {
  if (realFolder(root) !== root) throw new HarnessError('The workspace path has changed. Select it again.');
  const start = folder ? target(root, folder, { directory: true }).path : root;
  const paths = [];
  const queue = [[start, folder?.replaceAll('\\', '/') || '']];
  for (let index = 0; index < queue.length && paths.length < 3500; index++) {
    const [directory, prefix] = queue[index];
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (paths.length >= 3500) break;
      if (hidden(entry.name) || entry.isSymbolicLink()) continue;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        paths.push(`${path}/`);
        if (deep && queue.length < 600) queue.push([join(directory, entry.name), path]);
      } else if (entry.isFile()) paths.push(path);
    }
  }
  return paths;
}

function command(root, executable, args, signal) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(?:path|pathext|systemroot|windir|comspec|temp|tmp|tmpdir|home|userprofile|appdata|localappdata|lang)$/i.test(key)));
  Object.assign(env, { GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_NO_REPLACE_OBJECTS: '1', FORCE_COLOR: '0' });
  const npm = /^(npm|npx)(?:\.cmd)?$/i.exec(basename(executable));
  if (process.platform === 'win32' && npm) {
    const directory = dirname(executable) === '.' ? dirname(process.execPath) : dirname(executable);
    const shim = join(directory, 'node_modules', 'npm', 'bin', `${npm[1].toLowerCase()}-cli.js`);
    if (!existsSync(shim)) throw new HarnessError('Use node with the full path of the npm CLI on this installation.');
    executable = process.execPath;
    args = [shim, ...args];
  }
  signal.throwIfAborted();
  if (realFolder(root) !== root) throw new HarnessError('The workspace path has changed. Select it again.');
  return new Promise(resolve => {
    const child = spawn(executable, args, { cwd: root, env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let stopReason = '';
    const append = data => {
      if (output.length >= 32_000) return;
      output += data;
      if (output.length >= 32_000) output = output.slice(0, 32_000) + '\n[Output shortened]';
    };
    child.stdout.setEncoding('utf8').on('data', append);
    child.stderr.setEncoding('utf8').on('data', append);
    function stop(reason) {
      stopReason ||= reason;
      if (!child.pid) return;
      try {
        if (process.platform === 'win32') {
          const killer = spawn(join(process.env.SystemRoot || 'C:/Windows', 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
          killer.on('error', () => child.kill());
        } else process.kill(-child.pid, 'SIGKILL');
      } catch { child.kill(); }
    }
    const abort = () => stop('Command stopped.');
    const timer = setTimeout(() => stop('Command timed out after 60 seconds.'), 60_000);
    signal.addEventListener('abort', abort, { once: true });
    function finish(result) {
      signal.removeEventListener('abort', abort);
      clearTimeout(timer);
      resolve(result);
    }
    child.on('error', () => finish({ error: true, text: `Could not start ${basename(executable)}. Check that it is installed.` }));
    child.on('close', (code, processSignal) => finish({
      error: Boolean(stopReason) || code !== 0, text: `${stopReason || `Exit ${code ?? processSignal}`}\n${output}`,
    }));
  });
}

/** The workspace's AGENTS.md, the shared convention for agent instructions, capped at 24,000 characters. */
export function projectInstructions(root) {
  if (!root) return null;
  try {
    const { content } = read(root, 'AGENTS.md', true);
    if (!content?.trim()) return null;
    return { content: content.slice(0, 24_000), chars: content.length, trimmed: content.length > 24_000 };
  } catch { return null; }
}

/** Restore a file to its content before an approved edit, only if nothing has changed it since. */
export function revertEdit(root, path, before, after) {
  const current = read(root, path, true);
  if (current.content !== after) throw new HarnessError('The file has changed since this edit, so it was not reverted. Undo it by hand or ask for a fix.', 409);
  if (before === null) {
    rmSync(current.path);
    return;
  }
  const draft = join(dirname(current.path), `.evon-${randomUUID()}.tmp`);
  try {
    writeFileSync(draft, before, { flag: 'wx', mode: current.stat.mode & 0o777 });
    renameSync(draft, current.path);
  } finally { rmSync(draft, { force: true }); }
}

/** Create a Git worktree on a new branch from HEAD, so a coding chat's edits stay off the original checkout. */
export async function createWorktree(root, folder) {
  const signal = AbortSignal.timeout(30_000);
  const top = await command(root, 'git', ['rev-parse', '--show-toplevel'], signal);
  if (top.error) throw new HarnessError('This workspace is not inside a Git repository with a commit.');
  const name = `evon-${new Date().toISOString().slice(0, 10)}-${randomUUID().slice(0, 6)}`;
  mkdirSync(folder, { recursive: true });
  const path = join(folder, name);
  const branch = `evon/${name}`;
  const result = await command(root, 'git', ['worktree', 'add', '-b', branch, path, 'HEAD'], signal);
  if (result.error) throw new HarnessError(`Git could not create the worktree. ${result.text.split(/\r?\n/).slice(1).join(' ').trim().slice(0, 300)}`, 502);
  return { workspace: realFolder(path), branch };
}

export function workspaceTools(root, preset, signal) {
  if (!root) return {};
  const readTools = {
    workspace_list: {
      name: 'List workspace files', description: 'List files and directories. With recursive true, list project paths. Pass folder to inspect a relative subdirectory.',
      inputSchema: schema({ folder: text, recursive: { type: 'boolean' } }, []),
      run: ({ folder, recursive }) => ({ text: walk(root, folder, recursive).join('\n') || '(empty directory)' }),
    },
    workspace_read: {
      name: 'Read workspace file', description: 'Read a UTF-8 project file by relative path. Supply startLine to page through longer files.',
      inputSchema: schema({ path: text, startLine: { type: 'integer', minimum: 1 } }, ['path']),
      run({ path, startLine = 1 }) {
        if (!Number.isInteger(startLine) || startLine < 1) throw new HarnessError('Start line must be a positive integer.');
        const lines = read(root, path).content.split(/\r?\n/);
        const excerpt = lines.slice(startLine - 1, startLine + 199).map((line, index) => `${startLine + index}: ${line}`).join('\n');
        return { text: `${path} (${lines.length} lines)\n${excerpt}` };
      },
    },
    workspace_search: {
      name: 'Search workspace', description: 'Find literal text in workspace files. Optionally supply a relative folder.',
      inputSchema: schema({ query: text, folder: text }, ['query']),
      run({ query, folder }) {
        if (typeof query !== 'string' || !query.trim() || query.length > 300) throw new HarnessError('Use a literal search of up to 300 characters.');
        const matches = [];
        for (const path of walk(root, folder, true).filter(item => !item.endsWith('/')).slice(0, 750)) {
          let content;
          try { content = read(root, path).content; } catch { continue; }
          content.split(/\r?\n/).some((line, index) => {
            if (line.includes(query)) matches.push(`${path}:${index + 1}: ${line.slice(0, 250)}`);
            return matches.length >= 80;
          });
          if (matches.length >= 80) break;
        }
        return { text: matches.join('\n') || 'No matches in the files searched.' };
      },
    },
    workspace_diff: {
      name: 'Inspect Git changes', description: 'Show tracked changes against HEAD and untracked paths for the workspace. Optional relative file path.',
      inputSchema: schema({ path: text }, []),
      async run({ path }) {
        if (path) target(root, path, { allowMissing: true });
        const exclude = ['.env*', '.npmrc', '.netrc', '*.pem', '*.key', '*.p12', '*.pfx', '*.sqlite*', 'credentials*', 'id_rsa*', 'id_ed25519*', '.evon-harness/**', 'node_modules/**', '.ssh/**', '.share/**']
          .map(pattern => `:(exclude,icase,glob)**/${pattern}`);
        const paths = ['--', ...(path ? [`:(literal)${path.replaceAll('\\', '/')}`] : ['.', ...exclude])];
        const git = args => command(root, 'git', ['-c', 'core.fsmonitor=false', ...args, ...paths], signal);
        const status = await git(['status', '--short', '--untracked-files=normal']);
        if (status.error) return status;
        const args = ['diff', '--no-ext-diff', '--no-textconv'];
        const diff = await git([...args, 'HEAD']);
        const changes = diff.error ? [await git([...args, '--cached']), await git(args)] : [diff];
        return { error: changes.some(result => result.error), text: [status, ...changes].map(result => result.text).join('\n') };
      },
    },
  };
  for (const descriptor of Object.values(readTools)) Object.assign(descriptor, { source: 'Workspace', kind: 'read' });
  if (preset !== 'coding') return readTools;
  return {
    ...readTools,
    workspace_edit: {
      name: 'Edit workspace file', source: 'Workspace', kind: 'write',
      description: 'Replace exact text in a file, or create a file in an existing directory with create=true and oldText="". For several changes to one file, pass edits: [{oldText, newText}, …] in one call instead of oldText and newText; they apply in order and each oldText must match exactly once. Read the file first and preserve existing formatting.',
      inputSchema: schema({
        path: text, oldText: text, newText: text, create: { type: 'boolean' },
        edits: { type: 'array', minItems: 1, maxItems: 30, items: schema({ oldText: text, newText: text }) },
      }, ['path']),
      prepare({ path, oldText, newText, create = false, edits }) {
        if (edits != null && (oldText != null || newText != null || create)) throw new HarnessError('Use either edits, or oldText and newText.');
        const changes = edits ?? [{ oldText, newText }];
        if (!Array.isArray(changes) || !changes.length || changes.length > 30 ||
            changes.some(change => typeof change?.oldText !== 'string' || typeof change?.newText !== 'string' || change.newText.includes('\0'))) {
          throw new HarnessError('Provide valid replacement text.');
        }
        const previous = read(root, path, create);
        const before = previous.content;
        const original = before ?? '';
        const crlf = original.includes('\r\n');
        let next = original;
        for (const [position, change] of changes.entries()) {
          const old = crlf ? change.oldText.replace(/\r?\n/g, '\r\n') : change.oldText;
          const replacement = crlf ? change.newText.replace(/\r?\n/g, '\r\n') : change.newText;
          const index = next.indexOf(old);
          if (create ? before !== null || old : !old || index < 0 || next.indexOf(old, index + 1) >= 0) {
            throw new HarnessError(`${changes.length > 1 ? `Edit ${position + 1} of ${changes.length}: ` : ''}For edits, oldText must match exactly once. For new files, use create=true with empty oldText.`);
          }
          next = next.slice(0, index) + replacement + next.slice(index + old.length);
        }
        if (before === next || Buffer.byteLength(next) > maxFile) throw new HarnessError('Make a change that keeps the file under 256 KB.');
        return { before, next, preview: createTwoFilesPatch(create ? '/dev/null' : path, path, original, next) };
      },
      run({ path, create = false }, { before, next }) {
        const current = read(root, path, create);
        if (current.content !== before) throw new HarnessError('The file changed after the preview. Review a fresh diff.');
        const draft = join(dirname(current.path), `.evon-${randomUUID()}.tmp`);
        try {
          writeFileSync(draft, next, { flag: 'wx', mode: current.stat ? current.stat.mode & 0o777 : 0o644 });
          const checked = read(root, path, create);
          if (checked.content !== before) throw new HarnessError('The file changed after the preview. Review a fresh diff.');
          if (create) {
            try { linkSync(draft, current.path); }
            catch (error) {
              if (error.code === 'EEXIST') throw new HarnessError('The file was created after the preview. Review a fresh diff.');
              throw error;
            }
          } else renameSync(draft, current.path);
        } finally { rmSync(draft, { force: true }); }
        return { text: `Saved ${path}.`, undo: { path, before, after: next } };
      },
    },
    workspace_command: {
      name: 'Run workspace command', source: 'Workspace', kind: 'shell',
      description: 'Run an executable with separate arguments from the workspace root, for example node with ["--test"]. Use direct execution. User approval is required.',
      inputSchema: schema({ executable: text, args: { type: 'array', items: text } }),
      prepare({ executable, args }) {
        if (typeof executable !== 'string' || !executable.trim() || executable.length > 500 || /[\u0000-\u001f]/.test(executable) ||
            !Array.isArray(args) || args.length > 60 || args.some(arg => typeof arg !== 'string' || arg.includes('\0') || arg.length > 2000)) {
          throw new HarnessError('Enter an executable and an array of arguments.');
        }
        return { preview: `Working directory: ${root}\nExecutable: ${executable}\nArguments: ${JSON.stringify(args)}` };
      },
      run: ({ executable, args }) => command(root, executable, args, signal),
    },
  };
}
