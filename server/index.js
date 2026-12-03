import 'dotenv/config';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import express from 'express';
import { createChatRoutes } from './chat.js';
import { listReports, listSuites, readSuite, runEval, saveReport } from './evals.js';
import { openHistory } from './history.js';
import { createLibrary, HarnessError } from './harness.js';
import { connectorConfig, probeConnector } from './mcp.js';
import { providerRegistry } from './providers.js';
import { knownCredentials } from './session.js';
import { createWorktree, workspaceFor } from './workspace.js';
import { voiceService } from './voice.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const history = openHistory();
const library = createLibrary(root);
const providers = providerRegistry(library);
const voice = voiceService(providers);
const chats = createChatRoutes({ root, history, library, providers });
const app = express();
const server = createServer(app);

app.disable('x-powered-by');
app.use((req, res, next) => {
  if (!/^(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(req.get('host') || '')) return res.sendStatus(403);
  return next();
});
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const origin = req.get('origin');
  if (origin && origin !== `http://${req.get('host')}`) return res.status(403).json({ error: 'Open Evon Studio from its local address.' });
  return next();
});
app.post('/api/harness/import', express.json({ limit: '34mb' }), (req, res) => res.status(201).json(library.upload(req.body?.files)));
app.use('/api', express.json({ limit: '768kb' }));

app.get('/api/harness', (req, res) => res.json(library.overview(workspaceFor(req.query.workspace))));
app.get('/api/harness/files', (_req, res) => res.json(library.files()));
app.patch('/api/harness/skills/:id/categories', (req, res) => {
  library.categorize(req.params.id, req.body?.categories, workspaceFor(req.body?.workspace));
  res.sendStatus(204);
});
app.post('/api/harness/sources', (req, res) => {
  library.link(req.body?.path);
  res.sendStatus(204);
});
app.delete('/api/harness/sources/:id', (req, res) => {
  library.change(settings => { settings.sources = settings.sources.filter(source => source.id !== req.params.id); });
  res.sendStatus(204);
});
app.post('/api/harness/connectors', async (req, res) => {
  const entry = connectorConfig(req.body);
  const workspace = workspaceFor(req.body?.workspace);
  const redact = knownCredentials(providers.list(), [entry, ...library.config().connectors]).redact;
  const serialized = JSON.stringify(entry);
  if (redact(serialized) !== serialized) throw new HarnessError('Use environment variable names for MCP credentials.');
  const saved = { ...entry, enabled: true, tools: [], lastChecked: Date.now() };
  try {
    saved.tools = (await probeConnector(entry, workspace || root)).map(redact);
    saved.connection = 'reachable';
  } catch (error) {
    if (!(error instanceof HarnessError)) throw error;
    saved.connection = 'unavailable';
    saved.problem = error.message;
  }
  library.change(settings => { settings.connectors.push(saved); });
  res.status(201).json(saved);
});
app.post('/api/harness/connectors/:id/test', async (req, res) => {
  const entry = library.config().connectors.find(connector => connector.id === req.params.id);
  if (!entry) throw new HarnessError('This MCP server could not be found.', 404);
  const workspace = workspaceFor(req.body?.workspace);
  function record(connection, tools, problem) {
    library.change(settings => {
      const current = settings.connectors.find(connector => connector.id === entry.id);
      if (current) Object.assign(current, { connection, lastChecked: Date.now(), tools, problem });
    });
  }
  try {
    const redact = knownCredentials(providers.list(), library.config().connectors).redact;
    const tools = (await probeConnector(entry, workspace || root)).map(redact);
    record('reachable', tools);
    res.json({ tools });
  } catch (error) {
    record('unavailable', entry.tools, error instanceof HarnessError ? error.message : 'The MCP server is unavailable.');
    throw error;
  }
});
app.patch('/api/harness/connectors/:id', (req, res) => {
  if (typeof req.body?.enabled !== 'boolean') throw new HarnessError('Choose whether to enable this server.');
  const saved = library.change(settings => {
    const current = settings.connectors.find(connector => connector.id === req.params.id);
    if (!current) throw new HarnessError('This MCP server could not be found.', 404);
    current.enabled = req.body.enabled;
    return current;
  });
  res.json(saved);
});
app.delete('/api/harness/connectors/:id', (req, res) => {
  library.change(settings => { settings.connectors = settings.connectors.filter(connector => connector.id !== req.params.id); });
  res.sendStatus(204);
});

app.post('/api/workspace/worktree', async (req, res) => {
  const workspace = workspaceFor(req.body?.workspace);
  if (!workspace) throw new HarnessError('Enter the workspace folder first.');
  res.status(201).json(await createWorktree(workspace, join(library.folder, 'worktrees')));
});
const evalSuites = join(root, 'evals');
const evalReports = join(library.folder, 'evals');
const reportName = name => /^[\w.-]+\.json$/.test(name) ? name : null;
let evalRunning = false;
app.get('/api/evals', (_req, res) => res.json({ suites: listSuites(evalSuites), reports: listReports(evalReports) }));
app.get('/api/evals/reports/:name', (req, res) => {
  const name = reportName(req.params.name);
  if (!name || !existsSync(join(evalReports, name))) throw new HarnessError('This eval report could not be found.', 404);
  res.set('Content-Disposition', `attachment; filename="${name}"`);
  res.type('application/json').send(readFileSync(join(evalReports, name), 'utf8'));
});
app.post('/api/evals/run', async (req, res) => {
  const file = typeof req.body?.suite === 'string' && reportName(req.body.suite);
  if (!file || !existsSync(join(evalSuites, file))) throw new HarnessError('Choose an eval suite.');
  const { targets, cases } = req.body;
  if (!Array.isArray(targets) || !targets.length || targets.length > 4) throw new HarnessError('Choose 1 to 4 targets.');
  if (cases != null && (!Array.isArray(cases) || cases.some(id => typeof id !== 'string'))) throw new HarnessError('Choose valid case IDs.');
  targets.forEach(target => providers.selection(target));
  const suite = readSuite(join(evalSuites, file));
  if (evalRunning) throw new HarnessError('An eval is already running. Stop it first.', 409);
  evalRunning = true;
  const controller = new AbortController();
  res.on('close', () => controller.abort());
  res.set('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.flushHeaders();
  const send = event => { if (!res.destroyed) res.write(`${JSON.stringify(event)}\n`); };
  try {
    const redact = knownCredentials(providers.list(), library.config().connectors).redact;
    const report = await runEval({ suite, targets, caseIds: cases, providers, redact, signal: controller.signal, onEvent: send });
    send({ type: 'saved', name: saveReport(evalReports, report) });
  } catch (error) {
    if (!controller.signal.aborted) send({ type: 'error', message: error instanceof HarnessError ? error.message : 'The eval stopped unexpectedly.' });
  } finally {
    evalRunning = false;
    res.end();
  }
});
app.get('/api/providers', (_req, res) => res.json(providers.list()));
function saveProvider(req, res) {
  const serialized = JSON.stringify(req.body ?? {});
  if (knownCredentials([...providers.list(), { credentialEnv: req.body?.credentialEnv }], library.config().connectors).redact(serialized) !== serialized) {
    throw new HarnessError('Use an environment variable name for the API credential.');
  }
  return res.status(req.params.id ? 200 : 201).json(providers.save(req.body, req.params.id));
}
app.post('/api/providers', saveProvider);
app.put('/api/providers/:id', saveProvider);
app.delete('/api/providers/:id', (req, res) => { providers.remove(req.params.id); res.sendStatus(204); });
app.get('/api/providers/:id/models', async (req, res) => res.json(await providers.discover(req.params.id)));
app.post('/api/providers/:id/test', async (req, res) => res.json(await providers.test(req.params.id, req.body?.model)));
app.get('/api/voice/:id', async (req, res) => res.json(await voice.capabilities(req.params.id)));
app.post('/api/voice/:id/transcribe', express.raw({ type: 'audio/wav', limit: '6mb' }), async (req, res) => {
  const controller = new AbortController();
  res.once('close', () => controller.abort());
  const redact = knownCredentials(providers.list(), library.config().connectors).redact;
  res.json({ text: redact(await voice.transcribe(req.params.id, req.body, controller.signal)) });
});
app.post('/api/voice/:id/speech', async (req, res) => {
  const controller = new AbortController();
  res.once('close', () => controller.abort());
  const redact = knownCredentials(providers.list(), library.config().connectors).redact;
  const text = typeof req.body?.text === 'string' ? redact(req.body.text) : '';
  res.type('audio/wav').send(await voice.synthesize(req.params.id, text, controller.signal));
});
app.get('/api/status', (_req, res) => {
  const [entry] = providers.list();
  res.json({ configured: entry.configured, model: entry.model });
});
app.use('/api', chats.router);

app.use('/api', (_req, res) => res.status(404).json({ error: 'This endpoint could not be found.' }));
app.use('/api', (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof HarnessError) return res.status(error.status).json({ error: error.message });
  const status = error.status === 413 ? 413 : error.status === 400 ? 400 : 500;
  const message = status === 413 ? 'This request is too large.' : status === 400 ? 'This request could not be read.' : 'Evon Studio could not complete this action.';
  return res.status(status).json({ error: message });
});

let devServer;
if (process.argv.includes('--dev')) {
  const { createServer } = await import('vite');
  devServer = await createServer({
    root,
    server: { middlewareMode: true, hmr: { server }, cors: false, fs: { deny: ['.env', '.env.*', '.git/**', '**/server/**', '**/*.sqlite*', '**/.evon-harness/**', '**/.venv/**', '**/.share/**', `${library.folder.replaceAll('\\', '/')}/**`] } },
  });
  app.use(devServer.middlewares);
} else {
  app.use(express.static(join(root, 'dist')));
}

const port = Number(process.env.PORT || 4173);
server.listen(port, '127.0.0.1', () => console.log(`Evon Studio is running at http://127.0.0.1:${port}/`));
let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  chats.stopAll();
  devServer?.close().catch(() => { process.exitCode = 1; });
  server.close(() => {
    history.close();
  });
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
