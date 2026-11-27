import { useEffect, useRef, useState } from 'react';
import { request, requestJSON } from './api';

const silent = { stt: false, tts: false };
const captureLimit = 45_000;

function encodeWave(buffer) {
  const frames = buffer.getChannelData(0);
  const wav = new ArrayBuffer(44 + frames.length * 2);
  const view = new DataView(wav);
  const write = (offset, label) => [...label].forEach((value, index) => view.setUint8(offset + index, value.charCodeAt(0)));
  write(0, 'RIFF');
  view.setUint32(4, wav.byteLength - 8, true);
  write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, frames.length * 2, true);
  for (let index = 0; index < frames.length; index++) {
    const sample = Math.max(-1, Math.min(1, frames[index]));
    view.setInt16(44 + index * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
  }
  return wav;
}

function speechParts(markdown) {
  const text = markdown
    .replace(/(?:\x60{3,}|~{3,})[\s\S]*?(?:\x60{3,}|~{3,})/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>\n]+>/g, ' ')
    .replace(/^\s*(?:[#>*-]+|\d+\.)\s+/gm, '')
    .replace(/[\x60*_~|]/g, '')
    .replace(/\s+/g, ' ').trim();
  const parts = [];
  let remaining = text;
  while (remaining.length > 900) {
    const sentence = remaining.slice(0, 900).match(/.*[.!?।]\s/);
    const space = remaining.lastIndexOf(' ', 900);
    const end = sentence?.[0].length > 400 ? sentence[0].length : space > 400 ? space : 900;
    parts.push(remaining.slice(0, end).trim());
    remaining = remaining.slice(end).trimStart();
  }
  if (remaining) parts.push(remaining);
  return parts;
}

function stopRecording(capture) {
  clearTimeout(capture.timer);
  if (capture.recorder?.state === 'recording') capture.recorder.stop();
  capture.stream?.getTracks().forEach(track => track.stop());
}

export function useVoice(provider, onTranscript, onError) {
  const [support, setSupport] = useState(null);
  const [micState, setMicState] = useState('idle');
  const [playState, setPlayState] = useState('idle');
  const [readAloud, setReadAloud] = useState(false);
  const supportRef = useRef(null);
  const audio = useRef(null);
  const capture = useRef(null);
  const playing = useRef(null);
  const enabled = useRef(false);
  const providerRef = useRef(provider);
  providerRef.current = provider;

  function stopPlayback() {
    const run = playing.current;
    playing.current = null;
    run?.controller.abort();
    if (run?.source) run.source.stop();
    setPlayState('idle');
  }

  function cancel() {
    stopPlayback();
    const run = capture.current;
    capture.current = null;
    if (run) {
      run.controller.abort();
      stopRecording(run);
    }
    setMicState('idle');
  }

  useEffect(() => {
    const controller = new AbortController();
    supportRef.current = null;
    if (provider?.configured) {
      requestJSON('/voice/' + encodeURIComponent(provider.id), { signal: controller.signal })
        .then(result => {
          if (controller.signal.aborted) return;
          const available = { id: provider.id, ...result };
          supportRef.current = available;
          setSupport(available);
        }).catch(() => {});
    }
    return () => {
      controller.abort();
      cancel();
      const context = audio.current;
      audio.current = null;
      if (context) void context.close().catch(() => {});
      enabled.current = false;
      setReadAloud(false);
      setSupport(null);
    };
  }, [provider?.id, provider?.configured, provider?.endpoint, provider?.credentialEnv]);

  async function audioContext() {
    audio.current ??= new AudioContext({ sampleRate: 24_000 });
    const context = audio.current;
    await context.resume();
    return context;
  }

  async function toggleReadAloud() {
    if (enabled.current) {
      enabled.current = false;
      setReadAloud(false);
      stopPlayback();
      return;
    }
    const id = providerRef.current?.id;
    try {
      await audioContext();
      if (id !== providerRef.current?.id || !supportRef.current?.tts) return;
      enabled.current = true;
      setReadAloud(true);
    } catch { onError('Browser audio is unavailable. Try again in a browser with audio playback enabled.'); }
  }

  async function speak(reply) {
    const features = supportRef.current;
    if (!enabled.current || !features?.tts || capture.current || features.id !== reply.metrics?.providerId) return;
    const parts = speechParts(reply.text);
    if (!parts.length) return;
    stopPlayback();
    const run = { controller: new AbortController(), source: null };
    playing.current = run;
    const signal = run.controller.signal;
    try {
      const context = await audioContext();
      for (const text of parts) {
        signal.throwIfAborted();
        setPlayState('loading');
        const response = await request('/voice/' + encodeURIComponent(features.id) + '/speech', {
          method: 'POST', signal, body: JSON.stringify({ text }),
        });
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        signal.throwIfAborted();
        const source = context.createBufferSource();
        run.source = source;
        source.buffer = buffer;
        source.connect(context.destination);
        setPlayState('playing');
        await new Promise(resolve => {
          source.onended = resolve;
          source.start();
        });
        run.source = null;
        source.disconnect();
      }
    } catch (error) {
      if (!signal.aborted) onError(error.message || 'Read aloud could not play this reply.');
    } finally {
      if (playing.current === run) {
        playing.current = null;
        setPlayState('idle');
      }
    }
  }

  async function toggleMic() {
    if (capture.current?.recorder?.state === 'recording') {
      stopRecording(capture.current);
      return;
    }
    const features = supportRef.current;
    if (!features?.stt || capture.current) return;
    stopPlayback();
    const run = { controller: new AbortController(), chunks: [] };
    capture.current = run;
    setMicState('starting');
    function finish() {
      if (capture.current === run) {
        capture.current = null;
        setMicState('idle');
      }
    }
    try {
      const context = await audioContext();
      if (run.controller.signal.aborted) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true } });
      run.stream = stream;
      if (run.controller.signal.aborted) { stopRecording(run); return; }
      const recorder = new MediaRecorder(stream);
      run.recorder = recorder;
      recorder.addEventListener('dataavailable', event => { if (event.data.size) run.chunks.push(event.data); });
      recorder.addEventListener('error', () => {
        if (!run.controller.signal.aborted) onError('The microphone recording ended unexpectedly.');
        run.controller.abort();
        stopRecording(run);
        finish();
      }, { once: true });
      recorder.addEventListener('stop', async () => {
        stopRecording(run);
        const signal = run.controller.signal;
        if (signal.aborted) return;
        setMicState('transcribing');
        try {
          if (!run.chunks.length) throw new Error('Record a little longer before transcribing.');
          const sound = new Blob(run.chunks, { type: recorder.mimeType });
          const buffer = await context.decodeAudioData(await sound.arrayBuffer());
          signal.throwIfAborted();
          const { text } = await requestJSON('/voice/' + encodeURIComponent(features.id) + '/transcribe', {
            method: 'POST', signal, headers: { 'Content-Type': 'audio/wav' }, body: encodeWave(buffer),
          });
          if (!signal.aborted) onTranscript(text);
        } catch (error) {
          if (!signal.aborted) onError(error.message || 'Could not transcribe this recording.');
        } finally { finish(); }
      }, { once: true });
      recorder.start();
      run.timer = setTimeout(() => stopRecording(run), captureLimit);
      setMicState('recording');
    } catch (error) {
      stopRecording(run);
      if (!run.controller.signal.aborted) onError(error.name === 'NotAllowedError' ? 'Allow microphone access to dictate a prompt.' : 'The browser could not start the microphone.');
      finish();
    }
  }

  const features = support && support.id === provider?.id ? support : silent;
  return {
    canListen: Boolean(features.stt && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined' && typeof AudioContext !== 'undefined'),
    canSpeak: Boolean(features.tts && typeof AudioContext !== 'undefined'),
    micState, playState, readAloud, toggleMic, toggleReadAloud, speak, cancel,
  };
}
