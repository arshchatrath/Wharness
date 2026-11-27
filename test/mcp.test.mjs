import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { connectorConfig, probeConnector, toolsForChat } from '../server/mcp.js';
import { createEchoServer } from './fixtures/mcp-echo.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const stdio = connectorConfig({
  name: 'Local echo', transport: 'stdio', command: process.execPath,
  args: [fileURLToPath(new URL('./fixtures/mcp-echo.mjs', import.meta.url))],
});

test('MCP discovers and calls stdio and authenticated Streamable HTTP tools', { timeout: 30_000 }, async t => {
  const sessions = new Map();
  const calls = [];
  const token = randomUUID();
  const tokenEnv = 'W_HARNESS_TEST_MCP_TOKEN';
  const previousToken = process.env[tokenEnv];
  process.env[tokenEnv] = token;
  let unavailable = false;
  const http = createServer(async (req, res) => {
    if (req.url !== '/mcp') return res.writeHead(404).end();
    if (req.headers.origin || req.headers.authorization !== `Bearer ${token}`) return res.writeHead(401).end();
    if (unavailable) return res.writeHead(503).end();
    if (req.method === 'GET') return res.writeHead(405).end();
    try {
      const sessionId = req.headers['mcp-session-id'];
      let transport = sessions.get(sessionId);
      if (!sessionId && req.method === 'POST') {
        transport = new StreamableHTTPServerTransport({
          enableJsonResponse: true,
          sessionIdGenerator: randomUUID,
          onsessioninitialized: id => { sessions.set(id, transport); },
          onsessionclosed: id => { sessions.delete(id); },
        });
        await createEchoServer(text => calls.push(text)).connect(transport);
      }
      if (!transport) return res.writeHead(404).end();
      await transport.handleRequest(req, res);
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  http.listen(0, '127.0.0.1');
  t.after(async () => {
    if (previousToken === undefined) delete process.env[tokenEnv];
    else process.env[tokenEnv] = previousToken;
    await Promise.allSettled([...sessions.values()].map(transport => transport.close()));
    http.closeAllConnections();
    await new Promise(resolve => http.close(resolve));
  });
  await once(http, 'listening');

  const url = `http://127.0.0.1:${http.address().port}/mcp`;
  const remote = connectorConfig({ name: 'HTTP echo', transport: 'http', url, tokenEnv });
  assert.deepEqual(await probeConnector(stdio, root), ['echo']);
  await assert.rejects(probeConnector({ ...remote, tokenEnv: '' }, root), /Check the endpoint and its authentication/);
  assert.deepEqual(await probeConnector(remote, root), ['echo']);
  assert.equal(sessions.size, 0, 'Tool discovery must release its HTTP session');
  assert.deepEqual(calls, []);

  const pending = new Map();
  const activity = [];
  const notices = [];
  const options = {
    skills: [], connectors: [stdio, remote], projectRoot: root, pending, signal: AbortSignal.timeout(20_000),
    onTool: event => activity.push(event), onNotice: notice => notices.push(notice), onConnector: () => {}, redact: value => value,
  };
  const tools = await toolsForChat(options);
  try {
    assert.equal(Object.keys(tools.definitions).length, 2);
    function execute(entry, text, approved) {
      const prefix = `mcp_${entry.id.replaceAll('-', '').slice(0, 16)}_`;
      const key = Object.keys(tools.definitions).find(name => name.startsWith(prefix));
      assert.ok(key, `Missing tool for ${entry.name}`);
      const operation = tools.definitions[key].execute({ text });
      assert.equal(activity.at(-1).status, 'awaiting approval');
      assert.equal(activity.at(-1).source, entry.name);
      pending.get(activity.at(-1).id)(approved);
      return operation;
    }
    assert.match((await execute(remote, 'denied', false)).error, /denied/);
    assert.deepEqual(calls, []);
    assert.deepEqual(await execute(stdio, 'local', true), { result: 'Echo: local' });
    assert.deepEqual(await execute(remote, 'remote', true), { result: 'Echo: remote' });
    assert.deepEqual(calls, ['remote']);
  } finally { await tools.close(); }
  assert.equal(sessions.size, 0, 'A completed reply must release its HTTP session');

  unavailable = true;
  const partial = await toolsForChat(options);
  try {
    assert.equal(Object.keys(partial.definitions).length, 1);
    assert.match(notices.at(-1), /HTTP echo is unavailable/);
  } finally { await partial.close(); }
});
