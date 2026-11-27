import { useEffect, useRef, useState } from 'react';
import { FileText, FolderInput, FolderOpen, Link2, RefreshCw, UploadCloud } from 'lucide-react';
import { privateName, selectionLimits as limits } from '../shared/harness-policy';
import { request, requestJSON } from './api';
import { fileImportLimit, maxImportBytes } from '../shared/document-formats';
import { SkillTable } from './skills';
import './harness.css';

export const emptyHarness = { skills: [], files: [], connectors: [] };
const selectionKey = id => `evon-studio.harness.${id || 'new'}`;
const memory = new Map();
const sizeFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

export function readHarness(id) {
  if (memory.has(id)) return memory.get(id);
  try {
    const saved = JSON.parse(localStorage.getItem(selectionKey(id)));
    return Object.fromEntries(Object.keys(emptyHarness).map(kind => [kind, Array.isArray(saved?.[kind]) ? saved[kind] : []]));
  } catch { return emptyHarness; }
}

export function saveHarness(id, selection) {
  memory.set(id, selection);
  try { localStorage.setItem(selectionKey(id), JSON.stringify(selection)); } catch { /* Available for the current tab. */ }
}

export const selectionSize = selection => Object.values(selection).reduce((sum, ids) => sum + ids.length, 0);

function fileData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1]);
    reader.onerror = () => reject(new Error(`${file.name} could not be read.`));
    reader.readAsDataURL(file);
  });
}

export async function uploadHarnessFiles(input) {
  const allowed = input.filter(({ path }) => !path.split(/[/\\]/).some(privateName));
  if (!allowed.length) throw new Error('Choose a skill file or local asset. Private configuration files are skipped.');
  if (allowed.length > 100 || allowed.some(({ file, path }) => file.size > fileImportLimit(path)) || allowed.reduce((sum, { file }) => sum + file.size, 0) > maxImportBytes) {
    throw new Error('Add up to 100 files and 24 MB total. PDF and Word documents can be up to 12 MB each. Other files can be up to 2 MB each.');
  }
  const files = await Promise.all(allowed.map(async ({ file, path }) => ({ path, data: await fileData(file) })));
  return requestJSON('/harness/import', { method: 'POST', body: JSON.stringify({ files }) });
}

async function filesInDrop(transfer) {
  const fallback = [...transfer.files].map(file => ({ file, path: file.webkitRelativePath || file.name }));
  const roots = [...transfer.items].map(item => item.webkitGetAsEntry?.()).filter(Boolean);
  if (!roots.some(entry => entry.isDirectory)) return fallback;
  const files = [];
  let directories = 0;
  async function visit(entry) {
    if (privateName(entry.name)) return;
    if (entry.isFile) {
      if (files.length >= 100) throw new Error('Import up to 100 files at a time. Link a larger skills folder by its path.');
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      files.push({ file, path: entry.fullPath.replace(/^\//, '') });
    } else if (entry.isDirectory) {
      if (++directories > 150) throw new Error('Link this folder using its local path.');
      const reader = entry.createReader();
      for (;;) {
        const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
        if (!batch.length) break;
        for (const child of batch) await visit(child);
      }
    }
  }
  for (const entry of roots) await visit(entry);
  return files;
}

function ImportZone({ busy, run, description, onAttach }) {
  const fileInput = useRef(null);
  const folderInput = useRef(null);
  const [over, setOver] = useState(false);

  function importFiles(getFiles) {
    run('Importing…', async () => {
      const result = await uploadHarnessFiles(await getFiles());
      const saved = result.skills ? `Imported ${result.skills} ${result.skills === 1 ? 'skill' : 'skills'} and saved ${result.files} source files.` : `Saved ${result.files} ${result.files === 1 ? 'file' : 'files'} locally.`;
      if (!onAttach || !result.attachmentIds?.length) return saved;
      const added = onAttach(result.attachmentIds);
      if (added === result.files) return `Attached ${added} ${added === 1 ? 'file' : 'files'} to this chat.`;
      const attached = added ? ` Attached ${added} to this chat.` : '';
      const full = added < result.attachmentIds.length ? ` A chat can have up to ${limits.files} attached files.` : '';
      return saved + attached + full;
    });
  }

  function picked(event) {
    const files = [...event.target.files].map(file => ({ file, path: file.webkitRelativePath || file.name }));
    event.target.value = '';
    if (files.length) importFiles(() => files);
  }

  return <div className={`harness-drop${over ? ' drag-over' : ''}`} onDragOver={event => { event.preventDefault(); if (!busy) setOver(true); }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(false); }}
    onDrop={event => { event.preventDefault(); setOver(false); if (!busy) importFiles(() => filesInDrop(event.dataTransfer)); }}>
    <UploadCloud size={22} aria-hidden="true" />
    <div><strong>Drop files or a folder</strong><p>{description}</p></div>
    <div className="harness-actions">
      <button className="quiet-button" type="button" onClick={() => fileInput.current.click()} disabled={busy}>Browse files</button>
      <button className="quiet-button" type="button" onClick={() => folderInput.current.click()} disabled={busy}>Browse folder</button>
    </div>
    <input ref={fileInput} type="file" multiple hidden aria-label="Choose files for the Harness" onChange={picked} />
    <input ref={folderInput} type="file" webkitdirectory="" multiple hidden aria-label="Choose a folder for the Harness" onChange={picked} />
  </div>;
}

function ConnectorForm({ workspace, busy, run }) {
  const [transport, setTransport] = useState('stdio');
  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const name = data.get('name');
    const fields = transport === 'http' ? { url: data.get('url'), tokenEnv: data.get('tokenEnv') } : {
      command: data.get('command'), args: data.get('args').split(/\r?\n/).map(line => line.trim()).filter(Boolean), cwd: data.get('cwd'),
      env: data.get('env').split(',').map(value => value.trim()).filter(Boolean),
    };
    run('Connecting…', async () => {
      const result = await requestJSON('/harness/connectors', { method: 'POST', body: JSON.stringify({ name, transport, workspace, ...fields }) });
      form.reset();
      if (result.problem) return `Saved ${result.name}. ${result.problem}`;
      return `Connected to ${result.name}. Found ${result.tools.length} ${result.tools.length === 1 ? 'tool' : 'tools'}.`;
    });
  }
  return <form className="harness-box harness-connector" onSubmit={submit}>
    <div className="harness-form-heading"><h3>Connect a server</h3><button className="btn filled" type="submit" disabled={busy}>Add &amp; connect</button></div>
    <div className="harness-fields">
      <label>Name<input name="name" maxLength="70" placeholder="My MCP server…" required autoComplete="off" /></label>
      <label>Transport<select value={transport} onChange={event => setTransport(event.target.value)}><option value="stdio">Local command (stdio)</option><option value="http">Streamable HTTP</option></select></label>
      {transport === 'http' ? <>
        <label>MCP endpoint<input name="url" type="url" placeholder="https://example.com/mcp…" required autoComplete="off" spellCheck="false" /></label>
        <label>Bearer token variable <span>(optional)</span><input name="tokenEnv" placeholder="MY_MCP_TOKEN…" autoComplete="off" spellCheck="false" /></label>
      </> : <>
        <label>Executable<input name="command" placeholder="node or npx…" required autoComplete="off" spellCheck="false" /></label>
        <label>Working folder <span>(optional)</span><input name="cwd" placeholder="C:\path\to\server…" autoComplete="off" spellCheck="false" /></label>
        <label>Arguments, one per line<textarea name="args" rows="2" placeholder="C:\path\to\server.mjs…" autoComplete="off" spellCheck="false" /></label>
        <label>Environment variable names <span>(optional)</span><input name="env" placeholder="MY_API_TOKEN, ANOTHER_TOKEN…" autoComplete="off" spellCheck="false" /></label>
      </>}
    </div>
    <p className="harness-help">{transport === 'stdio' ? 'Connecting launches the command you enter. Use a server you trust.' : 'Use the server’s MCP endpoint. Put token values in .env.'}</p>
  </form>;
}

function FileItem({ item, selection, onToggle }) {
  const checked = selection.files.includes(item.id);
  const disabled = !item.attachable || (!checked && selection.files.length >= limits.files);
  return <li className="harness-item">
    <label className="harness-pick">
      <input type="checkbox" aria-label={`Attach ${item.name} to this chat`} checked={checked} disabled={disabled} onChange={event => onToggle('files', item.id, event.target.checked)} />
      <span><strong dir="auto">{item.name}</strong><small><FileText size={13} aria-hidden="true" /> {sizeFormat.format(item.size / 1024)} KB{item.document && ` · ${item.document}`}{!item.attachable && ' · saved locally'}</small></span>
    </label>
  </li>;
}

export function HarnessPanel({ workspace, prompt, promptSkills, selection, onToggle, onPromptToggle, onRemovePromptSkills, onClear, initialTab = 'skills' }) {
  const [tab, setTab] = useState(initialTab);
  const [registry, setRegistry] = useState(null);
  const [path, setPath] = useState('');
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState('');
  const working = useRef(false);

  async function read() {
    setRegistry(await requestJSON(workspace ? `/harness?workspace=${encodeURIComponent(workspace)}` : '/harness'));
  }

  async function run(label, action) {
    if (working.current) return;
    working.current = true;
    setBusy(label);
    setMessage(null);
    try {
      const message = await action?.();
      await read();
      if (message) setMessage({ text: message });
      return true;
    } catch (error) {
      setMessage({ text: error.message, error: true });
      await read().catch(() => {});
      return false;
    }
    finally { working.current = false; setBusy(''); }
  }

  useEffect(() => { run('Loading Harness…'); }, []);

  function link(event) {
    event.preventDefault();
    run('Linking folder…', async () => {
      await request('/harness/sources', { method: 'POST', body: JSON.stringify({ path }) });
      setPath('');
      return 'Linked the local skills folder.';
    });
  }

  function unlink(source) {
    run('Unlinking…', async () => {
      await request(`/harness/sources/${source.id}`, { method: 'DELETE' });
      const ids = registry.skills.filter(skill => skill.source === source.path).map(skill => skill.id);
      onToggle('skills', ids, false);
      onRemovePromptSkills(ids);
      return 'Folder unlinked.';
    });
  }

  function categorize(skill, categories) {
    return run('Saving categories…', async () => {
      await request(`/harness/skills/${skill.id}/categories`, { method: 'PATCH', body: JSON.stringify({ categories, workspace }) });
      return `Categories updated for ${skill.name}.`;
    });
  }

  const items = registry?.[tab] || [];
  const matches = items.filter(item => item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const selected = selectionSize(selection);
  const skillCount = new Set([...selection.skills, ...promptSkills.map(skill => skill.id)]).size;
  return <div className="harness-panel">
    <div className="harness-bar">
      <nav className="harness-tabs" aria-label="Harness sections">
        {[['skills', 'Skills'], ['files', 'Files'], ['connectors', 'MCP servers']].map(([kind, label]) => <button type="button" key={kind}
          aria-pressed={tab === kind} onClick={() => { setTab(kind); setQuery(''); }}>{label}{(kind === 'skills' ? skillCount : selection[kind].length) > 0 && <span>{kind === 'skills' ? skillCount : selection[kind].length}</span>}</button>)}
      </nav>
      <button type="button" className="icon-button" aria-label="Refresh Harness library" title="Refresh Harness library" disabled={Boolean(busy)} onClick={() => run('Refreshing…')}><RefreshCw size={17} /></button>
    </div>

    {tab === 'files' && <ImportZone busy={Boolean(busy)} run={run} onAttach={ids => onToggle('files', ids, true)}
      description="PDF, Word, and supported text files you add attach to this chat. For saved files or folder imports, select what to attach below." />}
    {tab === 'connectors' && <ConnectorForm workspace={workspace} busy={Boolean(busy)} run={run} />}

    {(busy || message) && <p className={`harness-message${message?.error ? ' harness-error' : ''}`} role={message?.error ? 'alert' : 'status'}>{busy || message.text}</p>}

    {tab === 'skills' && registry && <SkillTable items={registry.skills} prompt={prompt} promptSkills={promptSkills}
      chatSkills={selection.skills} onPromptToggle={onPromptToggle} onChatToggle={(id, enabled) => onToggle('skills', id, enabled)}
      onCategorize={categorize} limit={limits.skills} busy={Boolean(busy)} />}

    {tab === 'skills' && <details className="skill-intake">
      <summary>Import or link skills</summary>
      <div className="harness-intake">
        <ImportZone busy={Boolean(busy)} run={run} description="Import a SKILL.md file or its entire skill folder." />
        <form className="harness-box harness-link" onSubmit={link}>
          <FolderOpen size={22} aria-hidden="true" />
          <label><strong>Link a folder on this PC</strong><input value={path} onChange={event => setPath(event.target.value)} name="skills-path" placeholder="C:\Users\you\.agents\skills…" required autoComplete="off" spellCheck="false" /></label>
          <button className="btn filled" type="submit" disabled={Boolean(busy) || !path.trim()}><FolderInput size={16} /> Link folder</button>
        </form>
      </div>
    </details>}
    {tab === 'skills' && Boolean(registry?.sources.length) && <details className="harness-roots">
      <summary>Linked folders ({registry.sources.length})</summary>
      {registry.sources.map(source => <div key={source.id}><code>{source.path}</code><button type="button" className="quiet-button" disabled={Boolean(busy)} onClick={() => unlink(source)}>Unlink</button></div>)}
    </details>}

    {tab !== 'skills' && <>
    <div className="harness-list-heading">
      <h3>{tab === 'files' ? 'Local files' : 'Configured servers'}</h3>
      {items.length > 4 && <input type="search" aria-label="Filter this list" placeholder="Filter…" value={query} onChange={event => setQuery(event.target.value)} />}
    </div>
    {!items.length && registry && <p className="harness-empty">{tab === 'files' ? 'Files you add appear here.' : 'Connect a server to discover its tools.'}</p>}
    {items.length > 0 && !matches.length && <p className="harness-empty">No matches for the current filter.</p>}
    <ul className="harness-list">
      {matches.map(item => tab === 'connectors' ? <li className="harness-item harness-server" key={item.id}>
        <label className="harness-pick"><input type="checkbox" checked={selection.connectors.includes(item.id)} disabled={item.enabled === false || (!selection.connectors.includes(item.id) && selection.connectors.length >= limits.connectors)}
          onChange={event => onToggle('connectors', item.id, event.target.checked)} />
          <span><strong>{item.name}</strong><small>{item.transport === 'stdio' ? 'Local command' : 'HTTP'} · {item.enabled === false ? 'Disabled' : item.connection === 'reachable' ? 'Last test passed' : item.connection === 'unavailable' ? 'Unavailable' : 'Test to check'} · {item.tools.length} {item.tools.length === 1 ? 'tool' : 'tools'}</small></span></label>
        <div className="harness-actions">
          <button className="quiet-button" type="button" disabled={Boolean(busy)} onClick={() => run('Testing…', async () => {
            const { tools } = await requestJSON(`/harness/connectors/${item.id}/test`, { method: 'POST', body: JSON.stringify({ workspace }) });
            return `${item.name} is reachable. Found ${tools.length} ${tools.length === 1 ? 'tool' : 'tools'}.`;
          })}>Test</button>
          <button className="quiet-button" type="button" disabled={Boolean(busy)} onClick={() => run('Saving…', async () => {
            const enabled = item.enabled === false;
            await request(`/harness/connectors/${item.id}`, { method: 'PATCH', body: JSON.stringify({ enabled }) });
            if (!enabled) onToggle('connectors', item.id, false);
            return `${item.name} ${enabled ? 'enabled' : 'disabled'}.`;
          })}>{item.enabled === false ? 'Enable' : 'Disable'}</button>
          <button className="quiet-button" type="button" disabled={Boolean(busy)} onClick={() => run('Removing…', async () => {
            await request(`/harness/connectors/${item.id}`, { method: 'DELETE' });
            onToggle('connectors', item.id, false);
            return `Removed ${item.name} from Harness.`;
          })}>Remove</button>
        </div>
        {Boolean(item.tools?.length) && <details><summary>Discovered tools</summary><p>{item.tools.join(', ')}</p></details>}
        {item.problem && <p className="harness-help">{item.problem}</p>}
      </li> : <FileItem key={item.id} item={item} selection={selection} onToggle={onToggle} />)}
    </ul>
    </>}
    <footer className="harness-foot">
      <div><strong>{promptSkills.length ? `${promptSkills.length} for the next prompt` : selected ? `${selected} selected for this chat` : 'Choose items to attach'}</strong><p>Selected instructions, attachments, and approved tool results go to the session model.</p></div>
      {selected + promptSkills.length > 0 && <button type="button" className="quiet-button" onClick={onClear}>Clear selection</button>}
    </footer>
    {tab === 'skills' && registry?.copies && <p className="harness-library-path"><FolderOpen size={14} aria-hidden="true" /><span>Copied skills <code>{registry.copies}</code></span></p>}
    {registry && <p className="harness-library-path"><Link2 size={14} aria-hidden="true" /><span>Local library <code>{registry.folder}</code></span></p>}
  </div>;
}
