import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { diagnosticReport } from '../server/diagnostics.js';
import { openHistory } from '../server/history.js';
import { toolCatalog } from '../server/mcp.js';
import { createWorktree, projectInstructions, revertEdit, workspaceTools } from '../server/workspace.js';

// Folders are removed when the run ends, after each test has closed its database and worktree.
const cleanups = [];
function folder() {
  const path = realpathSync(mkdtempSync(join(tmpdir(), 'w-harness-ws-')));
  cleanups.push(path);
  return path;
}
process.on('exit', () => cleanups.forEach(path => rmSync(path, { recursive: true, force: true, maxRetries: 3 })));

async function applyEdit(root, input) {
  const tool = workspaceTools(root, 'coding', new AbortController().signal).workspace_edit;
  const prepared = tool.prepare(input);
  return tool.run(input, prepared);
}

test('an approved edit can be reverted, and revert refuses after a later change', async t => {
  const root = folder(t);
  writeFileSync(join(root, 'app.txt'), 'one\ntwo\n');
  const { undo } = await applyEdit(root, { path: 'app.txt', oldText: 'two', newText: 'TWO' });
  assert.equal(readFileSync(join(root, 'app.txt'), 'utf8'), 'one\nTWO\n');
  revertEdit(root, undo.path, undo.before, undo.after);
  assert.equal(readFileSync(join(root, 'app.txt'), 'utf8'), 'one\ntwo\n');

  const second = await applyEdit(root, { path: 'app.txt', oldText: 'one', newText: 'ONE' });
  writeFileSync(join(root, 'app.txt'), 'changed by hand\n');
  assert.throws(() => revertEdit(root, second.undo.path, second.undo.before, second.undo.after), /changed since this edit/);
  assert.equal(readFileSync(join(root, 'app.txt'), 'utf8'), 'changed by hand\n');
});

test('reverting a created file removes it', async t => {
  const root = folder(t);
  const { undo } = await applyEdit(root, { path: 'new.txt', oldText: '', newText: 'hello', create: true });
  assert.equal(undo.before, null);
  revertEdit(root, undo.path, undo.before, undo.after);
  assert.equal(existsSync(join(root, 'new.txt')), false);
});

test('creates an isolated Git worktree on a new branch', { skip: spawnSync('git', ['--version']).status !== 0 && 'Git is not installed' }, async t => {
  const repo = folder(t);
  const git = (...args) => spawnSync('git', ['-c', 'user.email=ci@example.com', '-c', 'user.name=CI', ...args], { cwd: repo, encoding: 'utf8' });
  git('init', '-q');
  writeFileSync(join(repo, 'README.md'), 'fixture\n');
  git('add', '.');
  git('commit', '-qm', 'fixture');
  const store = folder(t);
  const { workspace, branch } = await createWorktree(repo, join(store, 'worktrees'));
  t.after(() => git('worktree', 'remove', '--force', workspace));
  assert.match(branch, /^evon\/evon-/);
  assert.match(readFileSync(join(workspace, 'README.md'), 'utf8'), /^fixture\r?\n$/);
  assert.match(git('branch', '--list', branch).stdout, /evon/);
});

test('forks a chat through one reply with new message IDs', t => {
  const root = folder(t);
  const previous = process.env.EVON_DB_PATH;
  process.env.EVON_DB_PATH = join(root, 'fork.sqlite');
  const history = openHistory();
  t.after(() => {
    history.close();
    if (previous === undefined) delete process.env.EVON_DB_PATH;
    else process.env.EVON_DB_PATH = previous;
  });
  const first = history.startTurn({ prompt: 'first', model: 'm', session: { providerId: 'gnani' } });
  history.save(first.assistantId, { text: 'reply one', reasoning: '', status: 'complete', tools: [{ id: 'tool-1', name: 'Edit', status: 'completed' }] });
  const second = history.startTurn({ chatId: first.id, prompt: 'second', model: 'm' });
  history.save(second.assistantId, { text: 'reply two', reasoning: '', status: 'complete', tools: [] });

  const copy = history.fork(first.id, first.assistantId);
  assert.notEqual(copy.id, first.id);
  assert.match(copy.title, /^Fork of /);
  assert.deepEqual(copy.messages.map(message => message.text), ['first', 'reply one']);
  assert.ok(copy.messages.every(message => !history.chat(first.id).messages.some(original => original.id === message.id)));
  assert.equal(copy.messages[1].tools[0].id, 'tool-1');
  assert.equal(copy.session.providerId, 'gnani');
  assert.equal(history.fork(first.id, 'missing'), null);
  assert.equal(history.chat(first.id).messages.length, 4);
});

test('applies several edits to one file in a single approval', async t => {
  const root = folder(t);
  writeFileSync(join(root, 'list.txt'), 'alpha\nbeta\ngamma\n');
  const tool = workspaceTools(root, 'coding', new AbortController().signal).workspace_edit;
  const input = { path: 'list.txt', edits: [{ oldText: 'alpha', newText: 'ALPHA' }, { oldText: 'gamma', newText: 'GAMMA' }] };
  const prepared = tool.prepare(input);
  assert.match(prepared.preview, /\+ALPHA/);
  assert.match(prepared.preview, /\+GAMMA/);
  await tool.run(input, prepared);
  assert.equal(readFileSync(join(root, 'list.txt'), 'utf8'), 'ALPHA\nbeta\nGAMMA\n');
  assert.throws(() => tool.prepare({ path: 'list.txt', edits: [{ oldText: 'beta', newText: 'b' }, { oldText: 'missing', newText: 'x' }] }), /Edit 2 of 2/);
  assert.throws(() => tool.prepare({ path: 'list.txt', oldText: 'beta', newText: 'b', edits: [] }), /either edits/);
});

test('reads AGENTS.md from the workspace root', t => {
  const root = folder(t);
  assert.equal(projectInstructions(root), null);
  writeFileSync(join(root, 'AGENTS.md'), '# Rules\nRun npm test before reporting.\n');
  assert.deepEqual(projectInstructions(root), { content: '# Rules\nRun npm test before reporting.\n', chars: 39, trimmed: false });
});

test('find_tools switches on matching MCP tools within the provider limit', async () => {
  const fake = description => ({ description, execute: async () => ({}) });
  const definitions = { workspace_read: fake('Read a file') };
  for (let index = 0; index < 30; index++) definitions[`mcp_abc_${index}_tool${index}`] = fake(`Generic tool number ${index}`);
  definitions.mcp_abc_99_search_sites = fake('Awwwards / search_sites. Find award-winning websites');
  const switched = [];
  const catalog = toolCatalog(definitions, 20, names => switched.push(...names));
  assert.deepEqual(catalog.active(), ['workspace_read', 'find_tools']);
  assert.equal(catalog.info.offered, 32);
  const result = await catalog.definitions.find_tools.execute({ query: 'award winning websites' });
  assert.equal(result.switchedOn[0].tool, 'mcp_abc_99_search_sites');
  assert.ok(catalog.active().includes('mcp_abc_99_search_sites'));
  assert.ok(catalog.active().length <= 20);
  assert.deepEqual(switched, ['mcp_abc_99_search_sites']);
  assert.equal(toolCatalog({ a: fake('a') }, 20), null);
});

test('diagnostic exports replace the workspace and home folder paths', () => {
  const workspace = join(homedir(), 'projects', 'client-app');
  const chat = { id: 'chat', created: 1, updated: 1, title: 'Fixture', session: { workspace, preset: 'coding' }, messages: [{
    role: 'assistant', id: 'reply', created: 1, status: 'complete', model: 'fixture', text: '', reasoning: '', run: null,
    tools: [{ name: 'Run workspace command', status: 'completed', preview: `Working directory: ${workspace}`, output: join(homedir(), 'other.txt') }],
  }] };
  const report = JSON.parse(diagnosticReport({ chat, checkpoint: null, providers: [], connectors: [], redact: text => text, include: { tools: true } }));
  const [tool] = report.turns[0].tools;
  assert.equal(report.chat.session.workspace, 'client-app');
  assert.equal(tool.preview, 'Working directory: <workspace>');
  assert.equal(tool.output, join('~', 'other.txt'));
});
