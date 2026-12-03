export async function request(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: options.headers ?? (options.body ? { 'Content-Type': 'application/json' } : undefined),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error || 'The local server did not respond. Try reloading the workspace.');
  }
  return response;
}

export async function requestJSON(path, options) {
  const response = await request(path, options);
  return response.status === 204 ? null : response.json();
}

export async function streamChat(body, controller, onEvent) {
  const seen = await streamEvents('/chat', body, controller, onEvent);
  if (!seen.has('finish')) throw new Error('The local connection was interrupted. You can retry the reply.');
}

/** POST a JSON body and pass each NDJSON event to onEvent. Returns the event types seen. */
export async function streamEvents(path, body, controller, onEvent) {
  const response = await request(path, { method: 'POST', body: JSON.stringify(body), signal: controller.signal });
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  const seen = new Set();
  let pending = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      pending += value;
      const lines = pending.split('\n');
      pending = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        seen.add(event.type);
        onEvent(event);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return seen;
}
