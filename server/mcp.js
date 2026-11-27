import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { jsonSchema, tool } from 'ai';
import { HarnessError, readSkillFile } from './harness.js';

const environmentName = /^[a-z_][a-z_0-9]{0,127}$/i;

export function connectorConfig(input) {
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 70) throw new HarnessError('Enter an MCP server name of up to 70 characters.');
  const id = randomUUID();
  if (input.transport === 'http') {
    let url;
    try { url = new URL(input.url); } catch { throw new HarnessError('Enter the full Streamable HTTP MCP address.'); }
    if (url.username || url.password || url.search || url.hash ||
        (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
      throw new HarnessError('Use an HTTPS address or localhost HTTP without URL credentials, query parameters, or fragments.');
    }
    const tokenEnv = typeof input.tokenEnv === 'string' ? input.tokenEnv.trim() : '';
    if (tokenEnv && !environmentName.test(tokenEnv)) throw new HarnessError('Enter an environment variable name for the token.');
    return { id, name, transport: 'http', url: url.href, tokenEnv };
  }
  if (input.transport !== 'stdio') throw new HarnessError('Choose an MCP transport.');
  const command = typeof input.command === 'string' ? input.command.trim() : '';
  if (!command || command.length > 450 || /[\u0000-\u001f"<>|]/.test(command)) throw new HarnessError('Enter an executable name or path. Put parameters in the arguments field.');
  const { args = [], env = [] } = input;
  if (!Array.isArray(args) || args.length > 48 || args.some(arg => typeof arg !== 'string' || arg.length > 2000 || arg.includes('\0'))) {
    throw new HarnessError('Enter MCP arguments as a JSON array of strings.');
  }
  if (!Array.isArray(env) || env.length > 24 || env.some(key => typeof key !== 'string' || !environmentName.test(key))) {
    throw new HarnessError('Enter environment variable names separated by commas.');
  }
  const cwd = typeof input.cwd === 'string' ? input.cwd.trim() : '';
  if (cwd && (!isAbsolute(cwd) || /^[/\\]{2}/.test(cwd))) throw new HarnessError('Use an absolute working-folder path on this computer.');
  return { id, name, transport: 'stdio', command, args, cwd, env: [...new Set(env)] };
}

function stdio(entry, projectRoot) {
  let { command, args } = entry;
  // npm's Windows shims are batch files. Run npm's own JavaScript entry point without a shell.
  const shim = /^(npm|npx)(?:\.cmd)?$/i.exec(basename(command));
  if (process.platform === 'win32' && shim) {
    const base = isAbsolute(command) ? dirname(command) : dirname(process.execPath);
    const npmScript = join(base, 'node_modules', 'npm', 'bin', `${shim[1].toLowerCase()}-cli.js`);
    if (existsSync(npmScript)) {
      command = process.execPath;
      args = [npmScript, ...args];
    }
  }
  const env = Object.fromEntries(entry.env.map(key => {
    if (process.env[key] === undefined) throw new HarnessError(`Set ${key} in .env and restart Evon Studio.`);
    return [key, process.env[key]];
  }));
  return new StdioClientTransport({ command, args, env, cwd: entry.cwd || projectRoot, stderr: 'ignore' });
}

async function connect(entry, projectRoot, signal) {
  const client = new Client({ name: 'evon-studio', version: '1.0.0' });
  let transport;
  async function close() {
    if (transport instanceof StreamableHTTPClientTransport && transport.sessionId) {
      await transport.terminateSession().catch(() => {});
    }
    await client.close().catch(() => {});
  }
  try {
    signal?.throwIfAborted();
    if (entry.transport === 'http') {
      const token = entry.tokenEnv && process.env[entry.tokenEnv];
      if (entry.tokenEnv && !token) throw new HarnessError(`Set ${entry.tokenEnv} in .env and restart Evon Studio.`);
      transport = new StreamableHTTPClientTransport(new URL(entry.url), {
        requestInit: { headers: token ? { Authorization: `Bearer ${token}` } : {} },
        fetch: (input, init) => {
          const requestSignal = init?.method === 'DELETE'
            ? AbortSignal.any([init.signal, AbortSignal.timeout(1500)].filter(Boolean))
            : init?.signal;
          return fetch(input, { ...init, signal: requestSignal, redirect: 'error' });
        },
      });
    } else {
      transport = stdio(entry, projectRoot);
    }
    await client.connect(transport, { signal, timeout: 12_000 });
    const tools = [];
    if (client.getServerCapabilities()?.tools) {
      let cursor;
      for (let page = 0; page < 4 && tools.length < 60; page += 1) {
        const result = await client.listTools(cursor ? { cursor } : undefined, { signal, timeout: 10_000 });
        tools.push(...result.tools.slice(0, 60 - tools.length));
        cursor = result.nextCursor;
        if (!cursor) break;
      }
    }
    return { client, tools, close };
  } catch (error) {
    await close();
    if (signal?.aborted || error instanceof HarnessError) throw error;
    const hint = entry.transport === 'http' ? 'Check the endpoint and its authentication.' : 'Check the executable, arguments, and working folder.';
    throw new HarnessError(`Could not connect to ${entry.name}. ${hint}`, 502);
  }
}

export async function probeConnector(entry, projectRoot) {
  const signal = AbortSignal.timeout(25_000);
  let connection;
  try {
    connection = await connect(entry, projectRoot, signal);
    return connection.tools.map(({ name }) => name);
  } catch (error) {
    if (signal.aborted) throw new HarnessError(`Connecting to ${entry.name} timed out. Check that the server starts and responds.`, 504);
    throw error;
  } finally { await connection?.close(); }
}

function waitForDecision(id, signal, pending, publish) {
  return new Promise(resolve => {
    if (signal.aborted) { resolve('cancelled'); return; }
    const finish = value => {
      pending.delete(id);
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      resolve(value);
    };
    const cancel = () => finish('cancelled');
    const timer = setTimeout(() => finish('expired'), 90_000);
    pending.set(id, approval => finish(approval ? 'approved' : 'denied'));
    signal.addEventListener('abort', cancel, { once: true });
    publish();
  });
}

function resultText(result) {
  const text = result.content?.filter(item => item.type === 'text').map(item => item.text).join('\n\n');
  if (text) return text;
  if (result.structuredContent != null) return JSON.stringify(result.structuredContent, null, 2);
  return 'The server returned no text or structured result.';
}

export async function toolsForChat({ skills, connectors, projectRoot, local = {}, preset, pending, signal, onTool, onNotice, onConnector, redact }) {
  const completed = await Promise.allSettled(connectors.map(entry => connect(entry, projectRoot, AbortSignal.any([signal, AbortSignal.timeout(25_000)]))));
  const close = () => Promise.allSettled(completed.flatMap(item => item.status === 'fulfilled' ? [item.value.close()] : []));
  completed.forEach((item, index) => {
    if (signal.aborted) return;
    const entry = connectors[index];
    if (item.status === 'rejected') {
      onNotice(`${entry.name} is unavailable. This reply can continue with the other tools.`);
      onConnector(entry, 'unavailable');
    } else onConnector(entry, 'reachable', item.value.tools.map(definition => redact(definition.name)));
  });
  const toolCount = completed.reduce((total, item) => total + (item.value?.tools.length ?? 0), Object.keys(local).length + Number(Boolean(skills.length)));
  if (toolCount > 64) {
    await close();
    throw new HarnessError('Choose fewer MCP servers. This chat can load up to 64 tools.');
  }
  let calls = 0;

  function approvedTool({ name, source, kind = 'external', description, inputSchema, prepare, run }) {
    return tool({
      description,
      inputSchema: jsonSchema(inputSchema),
      async execute(input) {
        if (++calls > 16) return { error: 'This reply has reached its tool-call limit.' };
        const argumentsText = JSON.stringify(input ?? {}, null, 2);
        if (argumentsText.length > 24_000) return { error: 'Make a smaller request so its full arguments can be reviewed.' };
        if (redact(argumentsText) !== argumentsText) return { error: 'Remove credentials from tool arguments and use an environment reference for authentication.' };
        let prepared;
        try { prepared = prepare?.(input); }
        catch (error) { return { error: error instanceof HarnessError ? error.message : 'This tool request could not be prepared.' }; }
        const event = { id: randomUUID(), name: redact(name), source: redact(source), kind, arguments: argumentsText, preview: prepared?.preview && redact(prepared.preview) };
        const publish = (status, output) => onTool({ ...event, status, ...(output == null ? {} : { output }) });
        const decision = kind === 'read' ? 'approved' : await waitForDecision(event.id, signal, pending, () => publish('awaiting approval'));
        if (decision !== 'approved' || signal.aborted) {
          const state = signal.aborted ? 'cancelled' : decision;
          publish(state);
          return { error: `The user approval ended with status ${state}. Continue without this tool.` };
        }
        publish('running');
        let outcome;
        try { outcome = await run(input, prepared); }
        catch (error) { outcome = { error: true, text: error instanceof HarnessError ? error.message : 'The tool request failed.' }; }
        if (signal.aborted) { publish('cancelled'); return { error: 'The reply was stopped.' }; }
        const limit = 16_000;
        const clean = redact(outcome.text);
        const text = clean.length > limit ? `${clean.slice(0, limit)}\n[Result shortened]` : clean;
        publish(outcome.error ? 'failed' : 'completed', text.length > 4_000 ? `${text.slice(0, 4_000)}\n[Preview shortened]` : text);
        return outcome.error ? { error: text } : { result: text };
      },
    });
  }

  const definitions = Object.fromEntries(Object.entries(local).map(([key, descriptor]) => [key, approvedTool(descriptor)]));
  if (skills.length) {
    definitions.read_skill_file = approvedTool({
      name: 'Read skill file', source: 'Local skills', kind: preset ? 'read' : 'external',
      description: 'Read a UTF-8 reference file from one of the selected skills. Use its numbered skill and a relative path. This does not run scripts.',
      inputSchema: { type: 'object', properties: { skill: { type: 'integer', minimum: 1, maximum: skills.length }, path: { type: 'string' } }, required: ['skill', 'path'], additionalProperties: false },
      run: ({ skill, path }) => {
        const selected = skills[skill - 1];
        if (!Number.isInteger(skill) || !selected) throw new HarnessError('Choose one of the numbered skills.');
        return { text: readSkillFile(selected, path) };
      },
    });
  }

  connectors.forEach((entry, index) => {
    const connection = completed[index].value;
    if (!connection || preset === 'review') return;
    const { client, tools } = connection;
    tools.forEach((definition, toolIndex) => {
      const key = `mcp_${entry.id.replaceAll('-', '').slice(0, 16)}_${toolIndex}_${redact(definition.name).replace(/[^\w-]/g, '_').slice(0, 40)}`;
      const inputSchema = JSON.stringify(definition.inputSchema);
      if (redact(inputSchema) !== inputSchema) return;
      definitions[key] = approvedTool({
        name: definition.name, source: entry.name,
        description: redact(`${entry.name} / ${definition.name}. ${definition.description || ''}`).slice(0, 2200),
        inputSchema: definition.inputSchema,
        async run(input) {
          try {
            const result = await client.callTool({ name: definition.name, arguments: input }, undefined, { signal, timeout: 25_000 });
            return { text: resultText(result), error: result.isError };
          } catch {
            if (!signal.aborted) onConnector(entry, 'unavailable');
            return { error: true, text: `The call to ${entry.name} failed. Test the server in Harness before retrying.` };
          }
        },
      });
    });
  });
  return { definitions, close };
}
