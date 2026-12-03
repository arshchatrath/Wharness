import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { gatedFetch, laneKey, limitKind } from '../server/gate.js';

async function limitedServer(t, script) {
  let active = 0;
  const seen = { max: 0, count: 0, ids: [] };
  const server = createServer(async (req, res) => {
    active++;
    seen.count++;
    seen.max = Math.max(seen.max, active);
    seen.ids.push(req.headers['x-api-request-id']);
    const [status, body, headers = {}] = script(seen.count, req.url);
    await new Promise(resolve => setTimeout(resolve, 40));
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    res.end(JSON.stringify(body));
    res.on('close', () => { active--; });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return { origin: `http://127.0.0.1:${server.address().port}`, seen };
}

test('classifies rate limits and exhausted quotas', () => {
  assert.equal(limitKind(429, '{"detail":{"error_code":"RATE_LIMITED","message":"Only one active request is allowed at a time"}}'), 'rate');
  assert.equal(limitKind(429, '{"error":"Daily quota exceeded"}'), 'quota');
  assert.equal(limitKind(402, ''), 'quota');
  assert.equal(limitKind(500, 'quota'), null);
});

test('one Gnani key carries one request at a time and tags each request', async t => {
  const { origin, seen } = await limitedServer(t, () => [200, { ok: true }]);
  const send = gatedFetch({ kind: 'gnani', key: laneKey('gnani', 'test-key-one') });
  // A queued request starts only after the previous response body has been read.
  await Promise.all([1, 2, 3].map(() => send(`${origin}/v1/chat/completions`, { method: 'POST', body: '{}' }).then(response => response.json())));
  assert.equal(seen.max, 1);
  assert.equal(new Set(seen.ids).size, 3);
  assert.ok(seen.ids.every(Boolean));
});

test('other providers are not queued', async t => {
  const { origin, seen } = await limitedServer(t, () => [200, { ok: true }]);
  const send = gatedFetch({ kind: 'openai', key: laneKey('openai', 'test-key-two') });
  await Promise.all([1, 2, 3].map(() => send(`${origin}/x`).then(response => response.json())));
  assert.ok(seen.max > 1);
  assert.equal(seen.ids[0], undefined);
});

test('retries a temporary 429 and records the retry', async t => {
  const { origin, seen } = await limitedServer(t, count => count === 1
    ? [429, { detail: { error_code: 'RATE_LIMITED', message: 'Only one active request' } }, { 'Retry-After': '0.05' }]
    : [200, { ok: true }]);
  const events = [];
  const send = gatedFetch({ kind: 'gnani', key: laneKey('gnani', 'test-key-three'), trace: event => events.push(event) });
  const response = await send(`${origin}/v1/chat/completions`, { method: 'POST', body: '{}' });
  assert.equal(response.status, 200);
  assert.equal(seen.count, 2);
  assert.deepEqual(events.map(event => event.type), ['request', 'response', 'retry', 'request', 'response']);
  assert.equal(events[1].limit, 'rate');
});

test('does not retry an exhausted quota', async t => {
  const { origin, seen } = await limitedServer(t, () => [429, { error: { message: 'Daily quota exhausted for this key' } }]);
  const send = gatedFetch({ kind: 'gnani', key: laneKey('gnani', 'test-key-four') });
  const response = await send(`${origin}/v1/chat/completions`, { method: 'POST', body: '{}' });
  assert.equal(response.status, 429);
  assert.match(await response.text(), /quota/);
  assert.equal(seen.count, 1);
});

test('foreground requests go before queued background work', async t => {
  const order = [];
  const { origin } = await limitedServer(t, (_count, url) => { order.push(url); return [200, {}]; });
  const key = laneKey('gnani', 'test-key-five');
  const foreground = gatedFetch({ kind: 'gnani', key });
  const background = gatedFetch({ kind: 'gnani', key, background: true });
  const first = foreground(`${origin}/first`);
  const later = background(`${origin}/title`);
  const next = foreground(`${origin}/second`);
  await Promise.all([first, later, next].map(promise => promise.then(response => response.text())));
  assert.deepEqual(order, ['/first', '/second', '/title']);
});
