import { randomUUID } from 'node:crypto';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { APICallError, generateText } from 'ai';
import { gatedFetch, laneKey, limitKind } from './gate.js';
import { HarnessError } from './harness.js';

const defaults = {
  deepseek: ['https://api.deepseek.com', 'DEEPSEEK_API_KEY'],
  openai: ['https://api.openai.com/v1', 'OPENAI_API_KEY'],
  anthropic: ['https://api.anthropic.com/v1', 'ANTHROPIC_API_KEY'],
  compatible: ['', ''],
};
const gnani = {
  id: 'gnani', name: 'Gnani', kind: 'gnani',
  endpoint: process.env.GNANI_BASE_URL?.trim() || 'https://api.vachana.ai/v1',
  credentialEnv: 'GNANI_API_KEY', model: process.env.GNANI_MODEL?.trim() || 'evon-v3.5',
};

function endpoint(value, kind) {
  let url;
  try { url = new URL(value); } catch { throw new HarnessError('Enter the full API base URL.'); }
  if (url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
    throw new HarnessError('Use HTTPS or localhost HTTP without credentials, query parameters, or fragments in the URL.');
  }
  const path = url.pathname.replace(/\/+$/, '').replace(/\/(chat\/completions|messages|models)$/, '');
  return url.origin + (path || (kind === 'deepseek' ? '' : '/v1'));
}

function modelId(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 240 || /[\s\u0000-\u001f]/.test(value.trim())) {
    throw new HarnessError('Enter a model ID without spaces.');
  }
  return value.trim();
}

function credential(entry) {
  return process.env[entry.credentialEnv]?.trim();
}

function route(entry, model, { background = false, trace } = {}) {
  const apiKey = credential(entry);
  if (entry.credentialEnv && !apiKey) throw new HarnessError(`Set ${entry.credentialEnv} in .env and restart Evon Studio.`, 503);
  const baseURL = endpoint(entry.endpoint, entry.kind);
  const settings = { baseURL, apiKey, fetch: gatedFetch({ kind: entry.kind, key: laneKey(entry.kind, apiKey, baseURL), background, trace }) };
  let adapter;
  if (entry.kind === 'anthropic') adapter = createAnthropic(settings)(model);
  else if (entry.kind === 'openai') adapter = createOpenAI(settings).chat(model);
  else adapter = createOpenAICompatible({
    ...settings, name: entry.kind, includeUsage: true,
    ...(entry.kind === 'gnani' ? { apiKey: undefined, headers: { 'X-API-Key-ID': apiKey } } : {}),
  }).chatModel(model);
  const options = entry.kind === 'deepseek' ? { providerOptions: { deepseek: { thinking: { type: 'disabled' } } } } : {};
  return { entry, model, adapter, options };
}

export function providerError(error, entry) {
  if (error instanceof HarnessError) return error.message;
  const status = APICallError.isInstance(error) ? error.statusCode : undefined;
  if (entry.kind === 'gnani' && status === 401) return 'Gnani rejected GNANI_API_KEY. Check the key from your invite and restart Evon Studio.';
  if (entry.kind === 'gnani' && status === 403) return 'This Gnani key needs LLM API access. Check its permissions in your Gnani account.';
  if (status === 401 || status === 403) return `${entry.name} rejected the credential or its permissions.`;
  if (status === 404) return `${entry.name} could not find this endpoint or model ID.`;
  const limit = limitKind(status, APICallError.isInstance(error) ? error.responseBody : '');
  if (limit === 'quota') return `${entry.name} reports that this key’s quota is used up, such as a daily limit. Retrying will not help until it resets. Switch the model in Session or wait for the reset.`;
  if (limit === 'rate' && entry.kind === 'gnani') return 'Gnani is still busy with another request on this key, which allows one at a time. Studio retried twice. Wait a moment and retry, or check for other scripts using the key.';
  if (status === 429) return `${entry.name}’s rate limit was reached. Studio retried twice. Wait a moment and retry.`;
  if (status === 400 || status === 422) return `${entry.name} rejected this request. Check the model options and supported tools.`;
  if (status >= 500) return `${entry.name} is temporarily unavailable. Try again shortly.`;
  return `The connection to ${entry.name} ended before the reply finished.`;
}

export function transientProviderError(error) {
  if (APICallError.isInstance(error)) return [402, 408, 429].includes(error.statusCode) || error.statusCode >= 500 || (!error.statusCode && error.isRetryable);
  return error instanceof TypeError && /fetch failed|network/i.test(error.message);
}

export function providerRegistry(library) {
  const entries = () => [gnani, ...(library.config().providers ?? [])];
  function find(id) {
    const entry = entries().find(item => item.id === id);
    if (!entry) throw new HarnessError('This provider could not be found.', 404);
    return entry;
  }
  const publicEntry = entry => ({ ...entry, configured: !entry.credentialEnv || Boolean(credential(entry)) });

  function selection(value) {
    const entry = find(value?.providerId ?? 'gnani');
    return { providerId: entry.id, model: modelId(value?.model ?? entry.model) };
  }

  return {
    list: () => entries().map(publicEntry),
    voiceAccess(id) {
      const entry = find(id);
      const key = credential(entry);
      if ((entry.credentialEnv && !key) || !['gnani', 'openai', 'compatible'].includes(entry.kind)) return null;
      return { kind: entry.kind, baseURL: endpoint(entry.endpoint, entry.kind), key };
    },
    selection,
    route(value, options) {
      const pick = selection(value);
      return route(find(pick.providerId), pick.model, options);
    },
    save(input, id) {
      if (id === 'gnani') throw new HarnessError('Gnani is configured in .env.');
      if (id) find(id);
      if (!Object.hasOwn(defaults, input?.kind)) throw new HarnessError('Choose a provider type.');
      const [defaultURL, defaultEnv] = defaults[input.kind];
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      const credentialEnv = typeof input.credentialEnv === 'string' ? input.credentialEnv.trim() : defaultEnv;
      if (!name || name.length > 60 || /[\u0000-\u001f]/.test(name)) throw new HarnessError('Enter a provider name of up to 60 characters.');
      if ((credentialEnv && !/^[a-z_][a-z0-9_]{0,127}$/i.test(credentialEnv)) || (!credentialEnv && input.kind !== 'compatible')) {
        throw new HarnessError('Enter the name of the environment variable containing the API credential.');
      }
      const saved = { id: id || randomUUID(), name, kind: input.kind, endpoint: endpoint(input.endpoint?.trim() || defaultURL, input.kind), credentialEnv, model: modelId(input.model) };
      library.change(settings => {
        settings.providers = [...(settings.providers ?? []).filter(entry => entry.id !== saved.id), saved];
      });
      return publicEntry(saved);
    },
    remove(id) {
      if (id === 'gnani') throw new HarnessError('The built-in Gnani provider cannot be removed.');
      find(id);
      library.change(settings => { settings.providers = settings.providers.filter(entry => entry.id !== id); });
    },
    async discover(id) {
      const entry = find(id);
      const key = credential(entry);
      if (entry.credentialEnv && !key) throw new HarnessError(`Set ${entry.credentialEnv} in .env and restart Evon Studio.`);
      const send = gatedFetch({ kind: entry.kind, key: laneKey(entry.kind, key, entry.endpoint) });
      const headers = entry.kind === 'anthropic' ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
        : entry.kind === 'gnani' ? { 'X-API-Key-ID': key } : key ? { Authorization: `Bearer ${key}` } : {};
      try {
        const models = [];
        let cursor;
        for (let i = 0; i < 5; i++) {
          const url = new URL(`${endpoint(entry.endpoint, entry.kind)}/models`);
          if (cursor) url.searchParams.set('after_id', cursor);
          const response = await send(url, { headers, signal: AbortSignal.timeout(10_000) });
          if (!response.ok) { await response.body?.cancel(); throw new Error(); }
          const data = await response.json();
          if (!Array.isArray(data.data)) throw new Error();
          models.push(...data.data.map(item => item?.id).filter(id => typeof id === 'string' && id.length <= 240));
          cursor = entry.kind === 'anthropic' && data.has_more && data.last_id;
          if (!cursor) break;
        }
        return [...new Set(models)].sort();
      } catch { throw new HarnessError('Model discovery did not succeed. You can enter a model ID manually.', 502); }
    },
    async test(id, value) {
      const entry = find(id);
      const picked = modelId(value ?? entry.model);
      try {
        const { adapter, options } = route(entry, picked);
        await generateText({ model: adapter, ...options, prompt: 'Reply with OK.', maxOutputTokens: 128, maxRetries: 0, abortSignal: AbortSignal.timeout(18_000) });
        return { model: picked, provider: entry.name };
      } catch (error) { throw new HarnessError(providerError(error, entry), error instanceof HarnessError ? error.status : 502); }
    },
  };
}
