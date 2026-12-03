import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { classify, dominantScript, runEval } from '../server/evals.js';
import { createLibrary } from '../server/harness.js';
import { providerRegistry } from '../server/providers.js';

const replies = { 'Say water in Gurmukhi': 'ਪਾਣੀ', 'Say water wrongly': 'ਦੁੱਧ', 'Say nothing': '', 'Say water in Latin': 'paani' };

function mockModel() {
  return createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const prompt = JSON.parse(raw).messages.findLast(message => message.role === 'user').content;
    if (prompt === 'Fail') {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      return res.end('{"error":{"message":"fixture outage"}}');
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ id: 'eval', object: 'chat.completion', created: 1, model: 'fixture-model',
      choices: [{ index: 0, message: { role: 'assistant', content: replies[prompt] ?? '' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } }));
  });
}

const gurmukhi = { script: 'gurmukhi', maxWords: 2, anyOf: ['ਪਾਣੀ'] };
const suite = {
  name: 'Fixture suite', file: 'fixture.json', settings: { temperature: 0 },
  cases: [
    { id: 'correct', variant: 'Gurmukhi', prompt: 'Say water in Gurmukhi', expect: gurmukhi },
    { id: 'wrong', variant: 'Gurmukhi', prompt: 'Say water wrongly', expect: gurmukhi },
    { id: 'blank', variant: 'Gurmukhi', prompt: 'Say nothing', expect: gurmukhi },
    { id: 'format', variant: 'Romanized', prompt: 'Say water in Latin', expect: gurmukhi },
    { id: 'error', variant: 'Romanized', prompt: 'Fail', expect: gurmukhi },
  ],
};

test('detects the script of a reply', () => {
  assert.equal(dominantScript('ਸਤ ਸ੍ਰੀ ਅਕਾਲ').script, 'gurmukhi');
  assert.equal(dominantScript('नमस्ते दोस्त').script, 'devanagari');
  assert.equal(dominantScript('Sat Sri Akal').script, 'latin');
  assert.equal(classify('ਪਾਣੀ ਹੈ ਜੀ ਬਿਲਕੁਲ', gurmukhi).outcome, 'format');
});

test('runs a suite and the headless CLI against a local model', { timeout: 60_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'w-harness-eval-'));
  const previous = process.env.EVON_HARNESS_DIR;
  process.env.EVON_HARNESS_DIR = join(root, 'library');
  const model = mockModel();
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  t.after(async () => {
    model.close();
    model.closeAllConnections();
    if (previous === undefined) delete process.env.EVON_HARNESS_DIR;
    else process.env.EVON_HARNESS_DIR = previous;
    await rm(root, { recursive: true, force: true });
  });
  const providers = providerRegistry(createLibrary(root));
  const entry = providers.save({ kind: 'compatible', name: 'Fixture provider', endpoint: `http://127.0.0.1:${model.address().port}`, model: 'fixture-model' });

  const events = [];
  const report = await runEval({ suite, targets: [{ providerId: entry.id, model: 'fixture-model' }], providers, onEvent: event => events.push(event) });
  assert.deepEqual(report.results.map(result => [result.case, result.outcome]),
    [['correct', 'correct'], ['wrong', 'wrong'], ['blank', 'blank'], ['format', 'format'], ['error', 'error']]);
  assert.ok(report.results.every(result => result.requestIds.length === 1));
  assert.deepEqual(events.map(event => event.type), ['start', 'case', 'case', 'case', 'case', 'case', 'done']);
  assert.equal(events[0].requests, 5);
  const [row] = report.summary;
  assert.deepEqual([row.correct, row.wrong, row.blank, row.format, row.error], [1, 1, 1, 1, 1]);
  assert.deepEqual(row.variants, { Gurmukhi: { total: 3, correct: 1 }, Romanized: { total: 2, correct: 0 } });

  const twice = await runEval({ suite, caseIds: ['correct'], targets: [{ providerId: entry.id, model: 'fixture-model' }, { providerId: entry.id, model: 'fixture-model' }], providers });
  assert.deepEqual(twice.summary.map(item => [item.target, item.correct, item.total]), [['Fixture provider / fixture-model', 1, 1], ['Fixture provider / fixture-model (2)', 1, 1]]);

  const file = join(root, 'suite.json');
  await writeFile(file, JSON.stringify(suite));
  const cli = spawn(process.execPath, [fileURLToPath(new URL('../scripts/evon-eval.mjs', import.meta.url)), file, '--target', 'Fixture provider:fixture-model', '--cases', 'correct,format', '--json'],
    { env: { ...process.env, EVON_HARNESS_DIR: join(root, 'library') }, stdio: ['ignore', 'pipe', 'inherit'] });
  let output = '';
  cli.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
  const [code] = await once(cli, 'close');
  assert.equal(code, 0);
  const lines = output.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(lines.map(line => line.type), ['start', 'case', 'case', 'done']);
  assert.deepEqual(lines.filter(line => line.type === 'case').map(line => line.result.outcome), ['correct', 'format']);
});
