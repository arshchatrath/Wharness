import { createHash, randomUUID } from 'node:crypto';

// Every provider and voice request goes through here. Gnani allows one active request per key
// (429 RATE_LIMITED, "only one active request"), so requests on one key wait their turn.
const lanes = new Map();
const backgroundGap = 2_500;
const maxHold = 15 * 60_000;
const nullBody = new Set([101, 204, 205, 304]);

export function limitKind(status, text = '') {
  if (status === 402) return 'quota';
  if (status !== 429 && status !== 403) return null;
  if (/quota|daily|per[ -]?day|exhaust|credit|billing|insufficient|plan limit|usage limit/i.test(text)) return 'quota';
  return status === 429 ? 'rate' : null;
}

export function laneLimit(kind) {
  return kind === 'gnani' ? Math.max(1, Math.floor(Number(process.env.EVON_GNANI_CONCURRENCY)) || 1) : Infinity;
}

function pump(lane) {
  while (lane.active < lane.limit && lane.queue.length) {
    let index = lane.queue.findIndex(waiter => !waiter.background);
    if (index === -1) {
      // Background work (chat titles) waits for a quiet moment so read-aloud and the next prompt go first.
      const wait = lane.lastRelease + backgroundGap - Date.now();
      if (wait > 0) {
        lane.timer ??= setTimeout(() => { lane.timer = null; pump(lane); }, wait).unref();
        return;
      }
      index = 0;
    }
    lane.queue.splice(index, 1)[0].grant();
  }
}

function acquire(key, limit, background, signal) {
  if (limit === Infinity) return Promise.resolve(() => {});
  let lane = lanes.get(key);
  if (!lane) lanes.set(key, lane = { active: 0, limit, queue: [], lastRelease: 0, timer: null });
  return new Promise((resolve, reject) => {
    const waiter = {
      background,
      grant() {
        signal?.removeEventListener('abort', abandon);
        lane.active++;
        let released = false;
        const safety = setTimeout(() => release(), maxHold).unref();
        function release() {
          if (released) return;
          released = true;
          clearTimeout(safety);
          lane.active--;
          lane.lastRelease = Date.now();
          pump(lane);
        }
        resolve(release);
      },
    };
    function abandon() {
      lane.queue = lane.queue.filter(item => item !== waiter);
      reject(signal.reason);
    }
    if (signal?.aborted) return reject(signal.reason);
    signal?.addEventListener('abort', abandon, { once: true });
    lane.queue.push(waiter);
    pump(lane);
  });
}

// The slot stays taken until the response body is fully read or cancelled: a streamed reply is one active request.
function holdUntilRead(response, release) {
  if (!response.body || nullBody.has(response.status)) {
    release();
    return response;
  }
  const reader = response.body.getReader();
  const body = new ReadableStream({
    async pull(controller) {
      try {
        const { value, done } = await reader.read();
        if (done) { release(); controller.close(); }
        else controller.enqueue(value);
      } catch (error) { release(); controller.error(error); }
    },
    cancel(reason) { release(); return reader.cancel(reason); },
  });
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

const pause = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason);
  const done = () => { signal?.removeEventListener('abort', stop); resolve(); };
  const timer = setTimeout(done, ms);
  function stop() { clearTimeout(timer); reject(signal.reason); }
  signal?.addEventListener('abort', stop, { once: true });
});

function retryDelay(response, attempt) {
  const header = Number(response.headers.get('retry-after'));
  return Number.isFinite(header) && header > 0 ? Math.min(header * 1000, 10_000) : [2_000, 5_000][attempt];
}

export const laneKey = (kind, credential, fallback) => `${kind}:${createHash('sha256').update(credential || fallback || '').digest('hex').slice(0, 16)}`;

/**
 * fetch that queues per credential, tags Gnani requests with X-API-Request-ID,
 * retries temporary 429s twice and reports each request to trace().
 */
export function gatedFetch({ kind, key, background = false, trace = () => {}, retries = 2 }) {
  const limit = laneLimit(kind);
  return async (input, init = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    const queued = Date.now();
    const release = await acquire(key, limit, background, init.signal);
    try {
      for (let attempt = 0; ; attempt++) {
        const requestId = randomUUID();
        const headers = new Headers(init.headers);
        if (kind === 'gnani') headers.set('X-API-Request-ID', requestId);
        const started = Date.now();
        trace({ type: 'request', requestId, path: url.pathname, queuedMs: attempt ? 0 : started - queued, background });
        let response;
        try { response = await fetch(input, { ...init, headers, redirect: 'error' }); }
        catch (error) {
          trace({ type: 'response', requestId, ms: Date.now() - started, failed: init.signal?.aborted ? 'aborted' : 'network' });
          throw error;
        }
        const responseId = response.headers.get('x-request-id') || response.headers.get('request-id') || response.headers.get('x-api-request-id') || undefined;
        const event = { type: 'response', requestId, status: response.status, ms: Date.now() - started, ...(responseId && responseId !== requestId ? { responseId: responseId.slice(0, 120) } : {}) };
        if (response.status !== 429 && response.status !== 402) {
          trace(event);
          return holdUntilRead(response, release);
        }
        const text = await response.text().catch(() => '');
        const limitType = limitKind(response.status, text);
        trace({ ...event, limit: limitType });
        const again = () => new Response(text, { status: response.status, statusText: response.statusText, headers: response.headers });
        if (limitType !== 'rate' || attempt >= retries) {
          release();
          return again();
        }
        const delayMs = retryDelay(response, attempt);
        trace({ type: 'retry', requestId, delayMs, attempt: attempt + 1 });
        await pause(delayMs, init.signal);
      }
    } catch (error) {
      release();
      throw error;
    }
  };
}
