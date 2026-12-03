import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { generateText } from 'ai';
import { HarnessError } from './harness.js';
import { providerError } from './providers.js';

// One runner for the CLI (npm run eval) and the Evals dialog. Both emit the same events.
export const outcomes = ['correct', 'wrong', 'blank', 'format', 'error'];
const scripts = ['Latin', 'Devanagari', 'Gurmukhi', 'Bengali', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Arabic'];
const scriptPattern = Object.fromEntries(scripts.map(name => [name.toLowerCase(), new RegExp(`\\p{Script=${name}}`, 'u')]));
const letter = /[\p{L}\p{M}]/u;
const normalize = text => text.normalize('NFC').toLowerCase();

export function dominantScript(text) {
  const counts = {};
  let letters = 0;
  for (const char of text) {
    if (!letter.test(char)) continue;
    letters++;
    const script = Object.keys(scriptPattern).find(name => scriptPattern[name].test(char)) ?? 'other';
    counts[script] = (counts[script] ?? 0) + 1;
  }
  const [script = null, count = 0] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] ?? [];
  return { script, share: letters ? count / letters : 0 };
}

/** Sort one reply into correct, wrong, blank or format mismatch. Format checks run before answer checks. */
export function classify(text, expect = {}) {
  const reply = text.trim();
  if (!reply) return { outcome: 'blank', reasons: ['The reply was empty.'] };
  const format = [];
  if (expect.script) {
    const { script, share } = dominantScript(reply);
    if (script !== expect.script || share < (expect.scriptShare ?? 0.6)) format.push(`Expected ${expect.script} script; got ${script ?? 'no letters'} (${Math.round(share * 100)}%).`);
  }
  const words = reply.split(/\s+/).length;
  if (expect.maxWords && words > expect.maxWords) format.push(`Expected at most ${expect.maxWords} words; got ${words}.`);
  const lines = reply.split(/\r?\n/).filter(line => line.trim()).length;
  if (expect.maxLines && lines > expect.maxLines) format.push(`Expected at most ${expect.maxLines} lines; got ${lines}.`);
  if (expect.pattern && !new RegExp(expect.pattern, 'u').test(reply)) format.push(`The reply does not have the expected shape (${expect.pattern}).`);
  if (expect.json) {
    try { JSON.parse(reply.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { format.push('Expected JSON.'); }
  }
  if (format.length) return { outcome: 'format', reasons: format };
  const answer = [];
  const value = normalize(reply);
  if (expect.anyOf?.length && !expect.anyOf.some(item => value.includes(normalize(item)))) answer.push(`Expected one of: ${expect.anyOf.join(', ')}.`);
  for (const item of expect.allOf ?? []) if (!value.includes(normalize(item))) answer.push(`Missing: ${item}.`);
  for (const item of expect.noneOf ?? []) if (value.includes(normalize(item))) answer.push(`Should not contain: ${item}.`);
  if (expect.answerPattern && !new RegExp(expect.answerPattern, 'iu').test(reply)) answer.push(`Does not match ${expect.answerPattern}.`);
  return answer.length ? { outcome: 'wrong', reasons: answer } : { outcome: 'correct', reasons: [] };
}

export function readSuite(path) {
  let suite;
  try { suite = JSON.parse(readFileSync(path, 'utf8')); } catch { throw new HarnessError(`Could not read the eval suite ${basename(path)} as JSON.`); }
  if (!suite || typeof suite.name !== 'string' || !Array.isArray(suite.cases) || !suite.cases.length || suite.cases.length > 200) {
    throw new HarnessError('An eval suite needs a name and 1 to 200 cases.');
  }
  const ids = new Set();
  for (const item of suite.cases) {
    if (typeof item?.id !== 'string' || typeof item.prompt !== 'string' || !item.prompt.trim() || ids.has(item.id)) {
      throw new HarnessError('Each eval case needs a unique id and a prompt.');
    }
    ids.add(item.id);
  }
  return { ...suite, file: basename(path) };
}

export function listSuites(folder) {
  let names = [];
  try { names = readdirSync(folder).filter(name => name.endsWith('.json')).sort(); } catch { return []; }
  return names.flatMap(name => {
    try {
      const suite = readSuite(join(folder, name));
      return [{ file: suite.file, name: suite.name, description: suite.description ?? '', cases: suite.cases.length, settings: suite.settings ?? {} }];
    } catch { return []; }
  });
}

function summarize(results, targets) {
  return targets.map(target => {
    const own = results.filter(result => result.target === target.label);
    const counts = Object.fromEntries(outcomes.map(outcome => [outcome, own.filter(result => result.outcome === outcome).length]));
    const variants = {};
    for (const result of own) {
      const entry = variants[result.variant ?? 'All'] ??= { total: 0, correct: 0 };
      entry.total++;
      if (result.outcome === 'correct') entry.correct++;
    }
    return { target: target.label, ...counts, total: own.length, variants };
  });
}

/**
 * Run every case against every target with the same settings, one request at a time.
 * targets: [{ providerId, model }]. onEvent receives start, case and done events.
 */
export async function runEval({ suite, targets, providers, redact = text => text, signal, onEvent = () => {}, caseIds, settings: overrides = {} }) {
  if (!Array.isArray(targets) || !targets.length || targets.length > 4) throw new HarnessError('Choose 1 to 4 targets.');
  const seen = new Map();
  const resolved = targets.map(target => {
    const pick = providers.selection(target);
    const entry = providers.list().find(item => item.id === pick.providerId);
    // Results are keyed by label, so the same model twice becomes "… / model (2)".
    const label = `${entry.name} / ${pick.model}`;
    const count = (seen.get(label) ?? 0) + 1;
    seen.set(label, count);
    return { ...pick, label: count > 1 ? `${label} (${count})` : label };
  });
  const cases = caseIds?.length ? suite.cases.filter(item => caseIds.includes(item.id)) : suite.cases;
  if (!cases.length) throw new HarnessError('No cases matched.');
  const settings = { ...suite.settings, ...overrides };
  const started = Date.now();
  onEvent({ type: 'start', suite: suite.name, file: suite.file, targets: resolved, cases: cases.map(({ id, group, variant, prompt }) => ({ id, group, variant, prompt })), requests: cases.length * resolved.length, settings });
  const results = [];
  for (const target of resolved) {
    for (const item of cases) {
      signal?.throwIfAborted();
      const requestIds = [];
      const begun = Date.now();
      let result;
      try {
        const route = providers.route(target, { trace: event => { if (event.type === 'request') requestIds.push(event.requestId); } });
        const reply = await generateText({
          model: route.adapter, ...route.options, maxRetries: 0,
          system: item.system ?? suite.system, prompt: item.prompt,
          temperature: settings.temperature, maxOutputTokens: settings.maxOutputTokens,
          abortSignal: AbortSignal.any([signal ?? new AbortController().signal, AbortSignal.timeout(120_000)]),
        });
        const text = redact(reply.text ?? '');
        result = {
          ...classify(text, item.expect), text, finishReason: reply.finishReason,
          usage: { input: reply.usage?.inputTokens, output: reply.usage?.outputTokens, reasoning: reply.usage?.outputTokenDetails?.reasoningTokens },
        };
        if (result.outcome === 'blank' && reply.finishReason === 'length') result.reasons = ['The reply was empty because the model reached the output limit.'];
      } catch (error) {
        signal?.throwIfAborted();
        result = { outcome: 'error', reasons: [providerError(error, { kind: target.providerId === 'gnani' ? 'gnani' : '', name: target.label })], text: '' };
      }
      const record = { case: item.id, group: item.group, variant: item.variant, target: target.label, ...result, ms: Date.now() - begun, requestIds };
      results.push(record);
      onEvent({ type: 'case', result: record, done: results.length, total: cases.length * resolved.length });
    }
  }
  const report = { suite: suite.name, file: suite.file, started, ended: Date.now(), settings, targets: resolved, results, summary: summarize(results, resolved) };
  onEvent({ type: 'done', summary: report.summary });
  return report;
}

export function saveReport(folder, report) {
  mkdirSync(folder, { recursive: true });
  const name = `${new Date(report.started).toISOString().replace(/[:.]/g, '-')}-${report.file.replace(/\.json$/, '')}.json`;
  writeFileSync(join(folder, name), JSON.stringify(report, null, 2));
  return name;
}

export function listReports(folder) {
  try {
    return readdirSync(folder).filter(name => name.endsWith('.json')).sort().reverse().slice(0, 20).flatMap(name => {
      try {
        const { suite, started, targets, summary } = JSON.parse(readFileSync(join(folder, name), 'utf8'));
        return [{ name, suite, started, targets: targets.map(target => target.label), summary }];
      } catch { return []; }
    });
  } catch { return []; }
}
