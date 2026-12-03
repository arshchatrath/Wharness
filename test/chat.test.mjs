import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createChatRoutes } from '../server/chat.js';
import { createLibrary } from '../server/harness.js';
import { openHistory } from '../server/history.js';
import { connectorConfig } from '../server/mcp.js';
import { providerRegistry } from '../server/providers.js';

async function listen(server, t) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

function mockModel(requests) {
  let busy = 0;
  return createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    requests.push(body);
    const prompt = body.messages.findLast(message => message.role === 'user').content;
    if (prompt === 'Mock busy once' && busy++ === 0) {
      res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '0.01' });
      return res.end(JSON.stringify({ detail: { error_code: 'RATE_LIMITED', message: 'Only one active request is allowed at a time' } }));
    }
    if (prompt === 'Mock rate limit') {
      res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '0.01' });
      return res.end(JSON.stringify({ error: { message: 'Mock rate limit', type: 'rate_limited' } }));
    }
    if (prompt === 'Mock length') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ id: 'fixture-length', model: body.model, created: 1, choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: 'length' }] })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    const echo = body.tools?.find(tool => tool.function.name.endsWith('_echo'));
    const result = body.messages.findLast(message => message.role === 'tool');
    const callEcho = echo && body.tool_choice !== 'none' && (!result || prompt === 'Mock loop');
    const edit = prompt === 'Mock edit' && !result && body.tools?.some(tool => tool.function.name === 'workspace_edit');
    const call = edit ? { name: 'workspace_edit', arguments: JSON.stringify({ path: 'note.txt', oldText: '', newText: 'hello', create: true }) }
      : callEcho ? { name: echo.function.name, arguments: '{"text":"from chat"}' } : null;
    const delta = call
      ? { role: 'assistant', tool_calls: [{ index: 0, id: 'call-test', type: 'function', function: call }] }
      : { role: 'assistant', content: 'Fixture reply complete.' };
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    function send(delta, finish_reason) {
      res.write(`data: ${JSON.stringify({ id: 'fixture-turn', model: body.model, created: 1, choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    }
    send(delta, null);
    send({}, call ? 'tool_calls' : 'stop');
    res.end('data: [DONE]\n\n');
  });
}

async function chatTurn(origin, body, approve, remember = false) {
  const options = data => ({
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data), signal: AbortSignal.timeout(15_000),
  });
  const response = await fetch(`${origin}/api/chat`, options(body));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /ndjson/);
  const events = [];
  let remaining = '';
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (remaining + chunk).split('\n');
    remaining = lines.pop();
    for (const line of lines) {
      const event = JSON.parse(line);
      events.push(event);
      if (!approve || event.type !== 'tool' || event.tool.status !== 'awaiting approval') continue;
      approve(event.tool);
      const chatId = events[0].chat.id;
      const decision = await fetch(`${origin}/api/chats/${chatId}/tools/${event.tool.id}/decision`, options({ approved: true, remember }));
      assert.equal(decision.status, 204);
    }
  }
  assert.equal(remaining, '');
  assert.equal(events[0]?.type, 'start');
  assert.equal(events.at(-1)?.type, 'finish');
  return events;
}

test('chat API with local provider and MCP fixtures', { timeout: 40_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'w-harness-ci-'));
  const env = { EVON_DB_PATH: join(root, 'chat.sqlite'), EVON_HARNESS_DIR: join(root, 'library'), EVON_USER_SKILLS_DIR: join(root, 'skills') };
  const previousEnv = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]));
  Object.assign(process.env, env);
  let history = openHistory();
  t.after(async () => {
    history.close();
    for (const [name, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(root, { recursive: true, force: true });
  });
  const requests = [];
  const endpoint = await listen(mockModel(requests), t);
  const library = createLibrary(root);
  const providers = providerRegistry(library);
  const model = providers.save({ kind: 'compatible', name: 'Fixture provider', endpoint, model: 'fixture-model' });
  const app = express();
  app.use('/api', express.json(), createChatRoutes({ root, history, library, providers }).router);
  const origin = await listen(createServer(app), t);
  const session = { providerId: model.id, model: model.model };
  let savedChatId;
  let connectorId;

  await t.test('streams the tool approval and returns attachment context and tool results to the model', async () => {
    const connector = connectorConfig({
      name: 'CI echo', transport: 'stdio', command: process.execPath,
      args: [fileURLToPath(new URL('./fixtures/mcp-echo.mjs', import.meta.url))],
    });
    library.change(config => config.connectors.push(connector));
    connectorId = connector.id;
    const { attachmentIds } = library.upload([{ path: 'sample.txt', data: Buffer.from('CI attachment marker').toString('base64') }]);
    const before = requests.length;
    const events = await chatTurn(origin, { prompt: 'Use the selected tool', session, harness: { connectors: [connector.id], files: attachmentIds } }, tool => {
      assert.equal(tool.source, 'CI echo');
      assert.equal(tool.name, 'echo');
      assert.deepEqual(JSON.parse(tool.arguments), { text: 'from chat' });
    });
    const chat = events.at(-1).chat;
    savedChatId = chat.id;
    assert.ok(events.some(event => event.type === 'text' && event.delta.includes('Fixture reply')));
    assert.match(requests[before].messages.findLast(message => message.role === 'user').content, /CI attachment marker/);
    assert.match(requests.at(-1).messages.findLast(message => message.role === 'tool').content, /Echo: from chat/);
    assert.equal(chat.messages.at(-1).status, 'complete');
    assert.equal(chat.messages.at(-1).tools[0].status, 'completed');
    const { run } = chat.messages.at(-1);
    assert.equal(run.end, 'complete');
    assert.ok(events.some(event => event.type === 'run'), 'run updates stream live');
    assert.deepEqual(run.context.files, [{ name: 'sample.txt', chars: 'CI attachment marker'.length }]);
    assert.equal(run.context.history.sent, 1);
    assert.deepEqual(run.events.filter(event => event.type === 'step').map(event => event.finishReason), ['tool-calls', 'stop']);
    assert.deepEqual(run.events.filter(event => event.type === 'tool').map(event => event.status), ['awaiting approval', 'running', 'completed']);
    assert.equal(run.events.filter(event => event.type === 'request').length, 2);
    assert.ok(run.events.some(event => event.type === 'attempt' && event.model === 'fixture-model'));
  });

  await t.test('retries a busy provider and records the retry in the run', async () => {
    const events = await chatTurn(origin, { prompt: 'Mock busy once', session });
    const reply = events.at(-1).chat.messages.at(-1);
    assert.equal(reply.status, 'complete');
    assert.deepEqual(reply.run.events.filter(event => ['request', 'response', 'retry'].includes(event.type)).map(event => event.type),
      ['request', 'response', 'retry', 'request', 'response']);
    assert.match(reply.metrics.notices.join(' '), /rate limit. Retrying/);
  });

  await t.test('streams an actionable error on a provider rate limit', async () => {
    const events = await chatTurn(origin, { prompt: 'Mock rate limit', session });
    const chat = events.at(-1).chat;
    assert.equal(chat.emptyReply, true);
    assert.equal(chat.messages.at(-1).status, 'error');
    assert.match(chat.messages.at(-1).error, /rate limit/i);
    assert.equal(chat.messages.at(-1).run.end, 'error');
  });

  await t.test('turns tools off at the step limit and records it', async () => {
    const events = await chatTurn(origin, { prompt: 'Mock loop', session, settings: { maxSteps: 3 }, harness: { connectors: [connectorId] } }, () => {});
    const reply = events.at(-1).chat.messages.at(-1);
    assert.equal(reply.status, 'complete');
    assert.equal(reply.run.end, 'step-limit');
    assert.equal(reply.run.settings.maxSteps, 3);
    assert.equal(reply.tools.length, 2);
  });

  await t.test('records an output-limit reply and honors a raised limit on retry', async () => {
    const first = await chatTurn(origin, { prompt: 'Mock length', session });
    const chat = first.at(-1).chat;
    assert.equal(chat.messages.at(-1).run.end, 'output-limit');
    assert.match(chat.messages.at(-1).error, /output limit/);
    const before = requests.length;
    const retried = await chatTurn(origin, { chatId: chat.id, regenerate: true, session, settings: { maxOutputTokens: 8192 } });
    assert.equal(requests[before].max_tokens, 8192);
    assert.equal(retried.at(-1).chat.messages.filter(message => message.role === 'assistant').length, 1);
  });

  await t.test('remembers an always-allow rule for an MCP tool in the chat', async () => {
    const harness = { connectors: [connectorId] };
    const first = await chatTurn(origin, { prompt: 'Use the selected tool', session, harness }, () => {}, true);
    const chat = first.at(-1).chat;
    assert.deepEqual(chat.allow, ['external:CI echo/echo']);
    const second = await chatTurn(origin, { chatId: chat.id, prompt: 'Use the selected tool', session, harness });
    assert.ok(!second.some(event => event.type === 'tool' && event.tool.status === 'awaiting approval'));
    const tool = second.at(-1).chat.messages.at(-1).tools[0];
    assert.equal(tool.status, 'completed');
    assert.equal(tool.autoApproved, true);
    const cleared = await (await fetch(`${origin}/api/chats/${chat.id}/allow`, { method: 'DELETE' })).json();
    assert.deepEqual(cleared.allow, []);
  });

  await t.test('reverts an approved workspace edit through the API, once', async () => {
    const workspace = realpathSync(await mkdtemp(join(root, 'workspace-')));
    writeFileSync(join(workspace, 'AGENTS.md'), 'Fixture agent rules.');
    const events = await chatTurn(origin, { prompt: 'Mock edit', session: { ...session, workspace, preset: 'coding' } }, () => {});
    assert.equal(events.at(-1).chat.messages.at(-1).run.context.agents.chars, 'Fixture agent rules.'.length);
    assert.match(requests.at(-1).messages.find(message => message.role === 'system').content, /Fixture agent rules\./);
    const chat = events.at(-1).chat;
    const tool = chat.messages.at(-1).tools.find(item => item.name === 'Edit workspace file');
    assert.equal(tool.status, 'completed');
    assert.equal(tool.revertible, true);
    assert.equal(readFileSync(join(workspace, 'note.txt'), 'utf8'), 'hello');
    const revert = () => fetch(`${origin}/api/chats/${chat.id}/tools/${tool.id}/revert`, { method: 'POST' });
    assert.equal((await fetch(`${origin}/api/chats/not-this-chat/tools/${tool.id}/revert`, { method: 'POST' })).status, 404);
    assert.equal(readFileSync(join(workspace, 'note.txt'), 'utf8'), 'hello');
    const reverted = await revert();
    assert.equal(reverted.status, 200);
    assert.equal(existsSync(join(workspace, 'note.txt')), false);
    assert.equal((await reverted.json()).messages.at(-1).tools.find(item => item.id === tool.id).reverted, true);
    assert.equal((await revert()).status, 409);
  });

  await t.test('exports diagnostics without credentials or tool contents by default', async () => {
    process.env.FIXTURE_SECRET = 'fixture-secret-value-42';
    t.after(() => { delete process.env.FIXTURE_SECRET; });
    providers.save({ kind: 'compatible', name: 'Secret holder', endpoint, model: 'fixture-model', credentialEnv: 'FIXTURE_SECRET' });
    await fetch(`${origin}/api/chats/${savedChatId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Title with fixture-secret-value-42' }) });
    const plain = await (await fetch(`${origin}/api/chats/${savedChatId}/diagnostics?messages=1`)).text();
    assert.doesNotMatch(plain, /fixture-secret-value-42/);
    assert.match(plain, /\[credential removed\]/);
    assert.doesNotMatch(plain, /Echo: from chat/);
    assert.doesNotMatch(plain, /CI attachment marker/);
    const report = JSON.parse(plain);
    assert.equal(report.turns[1].run.end, 'complete');
    assert.equal(report.turns[0].text, 'Use the selected tool');
    const withTools = await (await fetch(`${origin}/api/chats/${savedChatId}/diagnostics?tools=1`)).json();
    assert.equal(withTools.turns[1].tools[0].output, 'Echo: from chat');
    assert.equal(withTools.turns[0].text, undefined);
  });

  await t.test('reopens the saved chat and approved tool log', () => {
    history.close();
    history = openHistory();
    assert.ok(savedChatId, 'The completed chat must have a saved ID');
    const reopened = history.chat(savedChatId);
    assert.equal(reopened.session.providerId, model.id);
    assert.equal(reopened.messages.at(-1).text, 'Fixture reply complete.');
    assert.equal(reopened.messages.at(-1).tools[0].output, 'Echo: from chat');
  });
});
