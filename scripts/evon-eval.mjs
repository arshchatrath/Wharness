import 'dotenv/config';
import { existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listSuites, readSuite, runEval, saveReport } from '../server/evals.js';
import { createLibrary } from '../server/harness.js';
import { providerRegistry } from '../server/providers.js';
import { knownCredentials } from '../server/session.js';

const usage = `Run an eval suite against one or more models with the same settings.

  npm run eval -- <suite> --target <provider>:<model> [--target …] [options]

  <suite>             A file in evals/ (for example punjabi-scripts) or a path to a suite JSON file
  --target p:m        Provider ID or name, then a model ID. Repeat for up to 4 targets. Required.
  --cases a,b         Run only these case IDs
  --temperature n     Override the suite temperature
  --max-tokens n      Override the suite output limit
  --dry-run           Print the number of requests and stop
  --json              Print NDJSON events (start, case, done), the same stream the Evals dialog reads
  --list              List suites and providers

Each case is one request per target. Gnani requests use your key's quota.`;

const root = fileURLToPath(new URL('../', import.meta.url));
const options = { targets: [], positional: [] };
const argv = process.argv.slice(2);
for (let index = 0; index < argv.length; index++) {
  const arg = argv[index];
  if (['--target', '--cases', '--temperature', '--max-tokens'].includes(arg)) {
    const value = argv[++index];
    if (value === undefined) { console.error(`${arg} needs a value.`); process.exit(2); }
    if (arg === '--target') options.targets.push(value);
    else options[arg.slice(2)] = value;
  } else if (arg.startsWith('--')) options[arg.slice(2)] = true;
  else options.positional.push(arg);
}

const library = createLibrary(root);
const providers = providerRegistry(library);
const suites = join(root, 'evals');

if (options.help || (!options.list && !options.positional.length)) {
  console.log(usage);
  process.exit(options.help ? 0 : 2);
}
if (options.list) {
  console.log('Suites:');
  for (const suite of listSuites(suites)) console.log(`  ${suite.file.replace(/\.json$/, '')}  ${suite.name} (${suite.cases} cases)`);
  console.log('Providers:');
  for (const entry of providers.list()) console.log(`  ${entry.id}  ${entry.name}  default model ${entry.model}${entry.configured ? '' : '  (credential missing)'}`);
  process.exit(0);
}

function suitePath(name) {
  for (const candidate of [resolve(name), join(suites, name), join(suites, `${name}.json`)]) if (existsSync(candidate)) return candidate;
  console.error(`Could not find the suite ${name}. Run with --list to see suites.`);
  process.exit(2);
}

function target(text) {
  const split = text.indexOf(':');
  const name = split === -1 ? text : text.slice(0, split);
  const entry = providers.list().find(item => item.id === name || item.name.toLowerCase() === name.toLowerCase());
  if (!entry) { console.error(`Unknown provider ${name}. Run with --list to see providers.`); process.exit(2); }
  return { providerId: entry.id, model: split === -1 ? entry.model : text.slice(split + 1) };
}

if (!options.targets.length) {
  console.error('Choose at least one --target, for example --target gnani:evon-v3.5.');
  process.exit(2);
}
const suite = readSuite(suitePath(options.positional[0]));
const targets = options.targets.map(target);
const caseIds = options.cases ? options.cases.split(',').map(id => id.trim()).filter(Boolean) : undefined;
const settings = {
  ...(options.temperature != null ? { temperature: Number(options.temperature) } : {}),
  ...(options['max-tokens'] != null ? { maxOutputTokens: Number(options['max-tokens']) } : {}),
};
const count = (caseIds ? suite.cases.filter(item => caseIds.includes(item.id)).length : suite.cases.length) * targets.length;
if (options['dry-run']) {
  console.log(`${suite.name}: ${count} requests (${count / targets.length} cases × ${targets.length} targets).`);
  process.exit(0);
}

const controller = new AbortController();
process.once('SIGINT', () => controller.abort());
const marks = { correct: 'correct', wrong: 'WRONG  ', blank: 'BLANK  ', format: 'FORMAT ', error: 'ERROR  ' };
const redact = knownCredentials(providers.list(), library.config().connectors).redact;
try {
  const report = await runEval({
    suite, targets, providers, redact, caseIds, settings, signal: controller.signal,
    onEvent(event) {
      if (options.json) return console.log(JSON.stringify(event));
      if (event.type === 'start') console.log(`${event.suite}: ${event.requests} requests\n`);
      if (event.type === 'case') {
        const { result } = event;
        const reply = result.text.replace(/\s+/g, ' ').slice(0, 60);
        console.log(`${marks[result.outcome]}  ${result.case.padEnd(22)} ${result.target}  ${(result.ms / 1000).toFixed(1)} s  ${reply}${result.outcome === 'correct' ? '' : `\n         ${result.reasons.join(' ')}`}`);
      }
    },
  });
  const name = saveReport(join(library.folder, 'evals'), report);
  if (!options.json) {
    console.log('');
    for (const row of report.summary) {
      const variants = Object.entries(row.variants).map(([variant, { correct, total }]) => `${variant} ${correct}/${total}`).join(', ');
      console.log(`${row.target}: ${row.correct} correct, ${row.wrong} wrong, ${row.blank} blank, ${row.format} format mismatch, ${row.error} errors. ${variants}`);
    }
    console.log(`\nSaved ${relative(process.cwd(), join(library.folder, 'evals', name))}`);
  }
} catch (error) {
  if (controller.signal.aborted) { console.error('Stopped.'); process.exit(130); }
  console.error(error.message);
  process.exit(1);
}
