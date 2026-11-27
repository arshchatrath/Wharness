import assert from 'node:assert/strict';
import { once } from 'node:events';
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
  return createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    requests.push(body);
    const prompt = body.messages.findLast(message => message.role === 'user').content;
    if (prompt === 'Mock rate limit') {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { message: 'Mock rate limit', type: 'rate_limited' } }));
    }
    const echo = body.tools?.find(tool => tool.function.name.endsWith('_echo'));
    const result = body.messages.findLast(message => message.role === 'tool');
    const callEcho = echo && !result;
    const delta = callEcho
      ? { role: 'assistant', tool_calls: [{ index: 0, id: 'echo-test', type: 'function', function: { name: echo.function.name, arguments: '{"text":"from chat"}' } }] }
      : { role: 'assistant', content: 'Fixture reply complete.' };
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    function send(delta, finish_reason) {
      res.write(`data: ${JSON.stringify({ id: 'fixture-turn', model: body.model, created: 1, choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    }
    send(delta, null);
    send({}, callEcho ? 'tool_calls' : 'stop');
    res.end('data: [DONE]\n\n');
  });
}

async function chatTurn(origin, body, approve) {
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
      const decision = await fetch(`${origin}/api/chats/${chatId}/tools/${event.tool.id}/decision`, options({ approved: true }));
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

  await t.test('streams the tool approval and returns attachment context and tool results to the model', async () => {
    const connector = connectorConfig({
      name: 'CI echo', transport: 'stdio', command: process.execPath,
      args: [fileURLToPath(new URL('./fixtures/mcp-echo.mjs', import.meta.url))],
    });
    library.change(config => config.connectors.push(connector));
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
  });

  await t.test('streams an actionable error on a provider rate limit', async () => {
    const events = await chatTurn(origin, { prompt: 'Mock rate limit', session });
    const chat = events.at(-1).chat;
    assert.equal(chat.emptyReply, true);
    assert.equal(chat.messages.at(-1).status, 'error');
    assert.match(chat.messages.at(-1).error, /rate limit/i);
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
