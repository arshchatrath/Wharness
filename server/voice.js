import { createHash } from 'node:crypto';
import { gatedFetch, laneKey } from './gate.js';
import { HarnessError } from './harness.js';

const none = { stt: false, tts: false };
const wavFile = buffer => Buffer.isBuffer(buffer) && buffer.length > 44 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WAVE';
const speechLimit = 1_200;

function upstream(access, feature, init, queued = true) {
  const gnani = access.kind === 'gnani';
  const paths = gnani ? { stt: '/stt/v3', tts: '/api/v1/tts/inference' } : { stt: '/audio/transcriptions', tts: '/audio/speech' };
  const base = gnani ? new URL(access.baseURL).origin : access.baseURL;
  const headers = gnani ? { 'X-API-Key-ID': access.key } : access.key ? { Authorization: `Bearer ${access.key}` } : {};
  // Probes are empty requests that the gateway rejects at once, so they skip the per-key queue.
  const send = queued ? gatedFetch({ kind: access.kind, key: laneKey(access.kind, access.key, access.baseURL) }) : (url, options) => fetch(url, { ...options, redirect: 'error' });
  return send(base + paths[feature], { ...init, headers: { ...headers, ...init.headers }, method: 'POST' });
}

async function probe(access, feature) {
  try {
    const response = await upstream(access, feature, {
      headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(5_000),
    }, false);
    await response.body?.cancel();
    // The gateway authenticates before validating this intentionally incomplete request.
    return [400, 415, 422, 429].includes(response.status);
  } catch { return false; }
}

export function voiceService(providers) {
  const cache = new Map();

  async function detect(id, access) {
    const models = access.kind === 'gnani' ? ['prisma-v3.0', 'timbre-v3.0'] : await providers.discover(id).catch(() => []);
    const stt = access.kind === 'gnani' ? models[0] : ['gpt-transcribe', 'gpt-4o-transcribe', 'whisper-1'].find(model => models.includes(model))
      || models.find(model => /(?:^|[/_-])(?:whisper|transcribe)(?:$|[/_-])/i.test(model));
    const tts = access.kind === 'gnani' ? models[1] : ['gpt-4o-mini-tts', 'tts-1', 'tts-1-hd'].find(model => models.includes(model))
      || models.find(model => /(?:^|[/_-])(?:tts|kokoro)(?:$|[/_-])/i.test(model));
    const [canListen, canSpeak] = await Promise.all([stt && probe(access, 'stt'), tts && probe(access, 'tts')]);
    return { stt: canListen ? stt : null, tts: canSpeak ? tts : null };
  }

  async function availability(id, access) {
    const signature = createHash('sha256').update(JSON.stringify(access)).digest('hex');
    const pending = cache.get(id);
    if (pending?.signature === signature && pending.expires > Date.now()) return pending.result;
    const result = detect(id, access);
    const entry = { signature, result, expires: Date.now() + 600_000 };
    cache.set(id, entry);
    const features = await result;
    if (!features.stt || !features.tts) entry.expires = Date.now() + 60_000;
    return features;
  }

  async function route(id, type) {
    const access = providers.voiceAccess(id);
    const model = access && (await availability(id, access))[type];
    if (!model) throw new HarnessError('This provider does not have this voice feature enabled.', 404);
    return { access, model, gnani: access.kind === 'gnani' };
  }

  async function requestVoice(id, access, type, body, headers, signal) {
    let response;
    try {
      response = await upstream(access, type, { body, headers, signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]) });
    } catch {
      signal.throwIfAborted();
      throw new HarnessError('The voice service did not respond. Try again.', 502);
    }
    if (!response.ok) {
      await response.body?.cancel();
      if ([401, 403, 404].includes(response.status)) {
        cache.delete(id);
        throw new HarnessError('The provider denied access to this voice feature. Check the API key’s speech permissions.', 502);
      }
      if (response.status === 429) throw new HarnessError('The voice service reached its rate limit. Try again shortly.', 429);
      throw new HarnessError(type === 'stt' ? 'The provider could not transcribe this recording.' : 'The provider could not read this reply aloud.', 502);
    }
    return response;
  }

  return {
    async capabilities(id) {
      const access = providers.voiceAccess(id);
      if (!access) return none;
      const features = await availability(id, access);
      return { stt: Boolean(features.stt), tts: Boolean(features.tts) };
    },
    async transcribe(id, audio, signal) {
      if (!wavFile(audio)) throw new HarnessError('Record a short audio clip before transcribing.');
      const { access, model, gnani } = await route(id, 'stt');
      const form = new FormData();
      form.set(gnani ? 'audio_file' : 'file', new Blob([audio], { type: 'audio/wav' }), 'prompt.wav');
      form.set('model', model);
      if (gnani) form.set('language_code', 'indic-auto');
      const response = await requestVoice(id, access, 'stt', form, undefined, signal);
      const data = await response.json().catch(() => null);
      const text = String(data?.transcript ?? data?.text ?? '').trim();
      if (!text) throw new HarnessError('No speech was detected. Try speaking closer to the microphone.', 422);
      return text.slice(0, 30_000);
    },
    async synthesize(id, input, signal) {
      const text = typeof input === 'string' ? input.trim() : '';
      if (!text || text.length > speechLimit) throw new HarnessError('Enter up to 1,200 characters for read aloud.');
      const { access, model, gnani } = await route(id, 'tts');
      const payload = gnani
        ? { model, text, voice: 'Avinash', language: 'auto', audio_config: { encoding: 'linear_pcm', container: 'wav', sample_rate: 24_000, sample_width: 2, num_channels: 1 } }
        : { model, input: text, voice: 'alloy', response_format: 'wav' };
      const response = await requestVoice(id, access, 'tts', JSON.stringify(payload), { 'Content-Type': 'application/json' }, signal);
      const chunks = [];
      let bytes = 0;
      for await (const chunk of response.body ?? []) {
        bytes += chunk.length;
        if (bytes > 12 * 1024 * 1024) throw new HarnessError('The voice response was too large to play.', 502);
        chunks.push(chunk);
      }
      const audio = Buffer.concat(chunks);
      if (!wavFile(audio)) throw new HarnessError('The voice service did not return playable audio.', 502);
      return audio;
    },
  };
}
