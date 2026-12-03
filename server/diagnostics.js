import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { laneLimit } from './gate.js';

const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const home = homedir();
const spellings = path => [...new Set([path, path.replaceAll('\\', '/')])].filter(item => item.length > 3);

// Replace the workspace path first, then the home folder, in every string.
function scrub(value, redact, paths) {
  if (typeof value === 'string') return paths.reduce((text, [path, label]) => text.split(path).join(label), redact(value));
  if (Array.isArray(value)) return value.map(item => scrub(item, redact, paths));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrub(item, redact, paths)]));
  return value;
}

function host(url) {
  try { return new URL(url).host; } catch { return ''; }
}

/** A shareable record of a chat's runs. Credentials are always removed; contents are opt-in. */
export function diagnosticReport({ chat, checkpoint, providers, connectors, redact, include }) {
  const tool = item => ({
    name: item.name, source: item.source, kind: item.kind, status: item.status,
    ...(item.resultChars != null ? { resultChars: item.resultChars } : {}), ...(item.sentChars ? { sentChars: item.sentChars } : {}),
    ...(item.autoApproved ? { autoApproved: true } : {}), ...(item.reverted ? { reverted: true } : {}),
    ...(include.tools ? { arguments: item.arguments, preview: item.preview, output: item.output } : {}),
  });
  const session = chat.session ?? {};
  const report = {
    format: 'evon-studio-diagnostics', version: 1, exported: new Date().toISOString(),
    included: include,
    app: { version, node: process.version, platform: `${process.platform}-${process.arch}` },
    limits: { contextChars: Math.max(4000, Number(process.env.EVON_CONTEXT_CHARS) || 52_000), gnaniConcurrentRequests: laneLimit('gnani') },
    providers: providers.map(entry => ({ id: entry.id, name: entry.name, kind: entry.kind, host: host(entry.endpoint), model: entry.model, configured: entry.configured })),
    connectors: connectors.map(entry => ({ id: entry.id, name: entry.name, transport: entry.transport, enabled: entry.enabled !== false, tools: entry.tools?.length ?? 0 })),
    chat: {
      id: chat.id, created: chat.created, updated: chat.updated, ...(include.messages ? { title: chat.title } : {}),
      session: {
        providerId: session.providerId, model: session.model, preset: session.preset || 'chat',
        workspace: session.workspace ? basename(session.workspace) : null, useFallbacks: Boolean(session.useFallbacks), fallbacks: session.fallbacks ?? [],
      },
      checkpoint: checkpoint ? { through: checkpoint.through, chars: checkpoint.summary?.length ?? 0, ...(include.messages ? { summary: checkpoint.summary } : {}) } : null,
    },
    turns: chat.messages.map(message => message.role === 'user' ? {
      role: 'user', id: message.id, created: message.created, chars: message.text.length,
      skills: message.skills ?? [], ...(include.messages ? { text: message.text } : {}),
    } : {
      role: 'assistant', id: message.id, created: message.created, status: message.status, error: message.error, model: message.model,
      metrics: message.metrics, run: message.run ?? null, chars: message.text.length, reasoningChars: message.reasoning.length,
      tools: message.tools.map(tool),
      ...(include.messages ? { text: message.text } : {}), ...(include.reasoning ? { reasoning: message.reasoning } : {}),
    }),
  };
  const paths = [...(session.workspace ? spellings(session.workspace).map(path => [path, '<workspace>']) : []), ...spellings(home).map(path => [path, '~'])];
  return JSON.stringify(scrub(report, redact, paths), null, 2);
}
