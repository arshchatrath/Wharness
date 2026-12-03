import { useEffect, useId, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, GitBranch, Plus, Trash2 } from 'lucide-react';
import { requestJSON } from './api';

const providerTypes = {
  deepseek: ['DeepSeek', 'https://api.deepseek.com', 'DEEPSEEK_API_KEY', 'deepseek-flash'],
  openai: ['OpenAI', 'https://api.openai.com/v1', 'OPENAI_API_KEY', ''],
  anthropic: ['Anthropic', 'https://api.anthropic.com/v1', 'ANTHROPIC_API_KEY', ''],
  compatible: ['OpenAI-compatible', '', '', ''],
};
const emptyProvider = kind => {
  const [name, endpoint, credentialEnv, model] = providerTypes[kind];
  return { kind, name, endpoint, credentialEnv, model };
};
export const initialSession = { providerId: 'gnani', workspace: '', preset: '', useFallbacks: false, fallbacks: [] };
const fetchJSON = (path, method, data) => requestJSON(path, { method, body: data && JSON.stringify(data) });
export const loadProviders = () => fetchJSON('/providers');

export function ModelPicker({ value, providers, onChange, idLabel, allowEmpty }) {
  const [models, setModels] = useState([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const listId = useId();
  const entry = providers.find(item => item.id === value.providerId);
  useEffect(() => { setModels([]); setMessage(''); }, [value.providerId]);

  async function discover() {
    setBusy(true);
    setMessage('');
    try {
      const results = await fetchJSON(`/providers/${entry.id}/models`);
      setModels(results);
      setMessage(results.length ? `Found ${results.length} model IDs. Pick one or enter your own.` : 'No models listed. Enter a model ID manually.');
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  async function test() {
    setBusy(true);
    setMessage('');
    try {
      const tested = await fetchJSON(`/providers/${entry.id}/test`, 'POST', { model: value.model ?? entry.model });
      setMessage(`${tested.provider} / ${tested.model} responded successfully.`);
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  return <div className="model-picker">
    <label>{idLabel} provider<select disabled={busy} value={value.providerId} onChange={event => {
      const { value: providerId } = event.target;
      onChange({ providerId, model: providers.find(item => item.id === providerId)?.model ?? '' });
    }}>
      {allowEmpty && <option value="">Select a provider</option>}
      {value.providerId && !entry && <option value={value.providerId}>Removed provider</option>}
      {providers.map(item => <option key={item.id} value={item.id}>{item.name}{item.configured ? '' : ' (key needed)'}</option>)}
    </select></label>
    <label>{idLabel} model ID<input required={Boolean(value.providerId)} autoComplete="off" list={listId} value={value.model ?? entry?.model ?? ''} onChange={event => onChange({ ...value, model: event.target.value })} /></label>
    <datalist id={listId}>{models.map(model => <option key={model} value={model} />)}</datalist>
    <div className="model-actions">
      <button type="button" className="quiet-button" disabled={!entry || busy} onClick={discover}>Discover models</button>
      <button type="button" className="quiet-button" disabled={!entry || busy || !(value.model ?? entry.model)} onClick={test}>Test selected model</button>
    </div>
    {message && <p className="session-feedback" role="status">{message}</p>}
  </div>;
}

export function SessionPanel({ value, providers, onSave, onProviders }) {
  const [draft, setDraft] = useState(value);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const [worktree, setWorktree] = useState('');
  const [isolating, setIsolating] = useState(false);
  const change = next => setDraft(current => ({ ...current, ...next }));
  async function isolate() {
    setProblem('');
    setIsolating(true);
    try {
      const result = await fetchJSON('/workspace/worktree', 'POST', { workspace: draft.workspace });
      change({ workspace: result.workspace, preset: 'coding' });
      setWorktree(`Created branch ${result.branch} in a separate folder. Save the session to work there. Uncommitted changes in the original folder were not copied.`);
    } catch (error) { setProblem(error.message); }
    finally { setIsolating(false); }
  }
  const provider = providers.find(item => item.id === draft.providerId);
  const fallbackChange = (index, value) => change({ fallbacks: draft.fallbacks.map((entry, i) => i === index ? value : entry) });
  function reorder(index, target) {
    const fallbacks = [...draft.fallbacks];
    [fallbacks[index], fallbacks[target]] = [fallbacks[target], fallbacks[index]];
    change({ fallbacks });
  }
  async function save(event) {
    event.preventDefault();
    setProblem('');
    setSaving(true);
    try {
      const data = { ...draft, model: draft.model ?? provider?.model, fallbacks: draft.fallbacks.filter(entry => entry.providerId && entry.model) };
      await onSave(data);
    } catch (error) { setProblem(error.message); }
    finally { setSaving(false); }
  }
  return <form className="settings-form session-panel" onSubmit={save}>
    <div className="session-heading"><h3>Model</h3><button type="button" className="quiet-button" onClick={onProviders}>Manage providers</button></div>
    <ModelPicker value={draft} providers={providers} onChange={change} idLabel="Primary" />
    <h3>Workspace</h3>
    <label>Local folder<input name="workspace" value={draft.workspace} autoComplete="off" placeholder="Absolute path to your repository" onChange={event => change({
      workspace: event.target.value,
      preset: event.target.value ? draft.preset || 'review' : '',
    })} /></label>
    <label>Agent preset<select value={draft.preset || (draft.workspace ? 'review' : '')} onChange={event => change({ preset: event.target.value })}>
      <option value="" disabled={Boolean(draft.workspace)}>Chat</option>
      <option value="review">Read-only Review</option>
      <option value="coding" disabled={!draft.workspace}>Coding</option>
    </select></label>
    <p className="session-feedback">{draft.preset === 'coding' ? 'File edits always need approval. Commands and MCP calls need approval unless you allow them for the chat.' : draft.workspace || draft.preset === 'review' ? 'Inspect files and diffs with read-only tools.' : 'Choose a local folder to let the model inspect a repository.'}</p>
    {draft.workspace && !worktree && <div className="recovery-actions">
      <button type="button" className="quiet-button" disabled={isolating} onClick={isolate}><GitBranch size={15} /> {isolating ? 'Creating worktree…' : 'Use an isolated Git worktree'}</button>
      <span>Starts a new branch from the last commit, so edits stay off your current checkout.</span>
    </div>}
    {worktree && <p className="session-feedback" role="status">{worktree}</p>}
    <label className="session-check"><input type="checkbox" checked={draft.useFallbacks} onChange={event => change({ useFallbacks: event.target.checked })} />Allow automatic fallback for rate limits and outages</label>
    {draft.useFallbacks && <section className="fallback-list" aria-label="Ordered fallback models">
      <p className="session-feedback">These providers may receive the conversation and selected project context. Fallback stops after the first output or tool request.</p>
      {draft.fallbacks.map((entry, index) => <div className="fallback-item" key={index}>
        <div className="session-heading"><strong>Fallback {index + 1}</strong><div>
          <button className="icon-button" aria-label="Move fallback up" type="button" disabled={!index} onClick={() => reorder(index, index - 1)}><ArrowUp size={16} /></button>
          <button className="icon-button" aria-label="Move fallback down" type="button" disabled={index === draft.fallbacks.length - 1} onClick={() => reorder(index, index + 1)}><ArrowDown size={16} /></button>
          <button className="icon-button" aria-label="Remove fallback" type="button" onClick={() => change({ fallbacks: draft.fallbacks.filter((_, i) => i !== index) })}><Trash2 size={16} /></button>
        </div></div>
        <ModelPicker value={entry} providers={providers} onChange={value => fallbackChange(index, value)} idLabel={`Fallback ${index + 1}`} allowEmpty />
      </div>)}
      <button type="button" className="quiet-button" disabled={draft.fallbacks.length === 5} onClick={() => change({ fallbacks: [...draft.fallbacks, { providerId: '', model: '' }] })}><Plus size={15} /> Add fallback</button>
    </section>}
    {problem && <p className="reply-notice" role="alert">{problem}</p>}
    <div className="dialog-actions"><button type="submit" className="btn filled" disabled={saving || !provider}>{saving ? 'Saving…' : 'Save session'}</button></div>
  </form>;
}

export function ProvidersPanel({ providers, refresh, onBack }) {
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const change = next => setForm(current => ({ ...current, ...next }));
  async function action(callback) {
    setBusy(true);
    setFeedback(null);
    try { await callback(); }
    catch (error) { setFeedback({ error: true, text: error.message }); }
    finally { setBusy(false); }
  }
  return <div className="settings-form session-panel">
    <div className="session-heading">
      <button type="button" className="quiet-button" onClick={onBack}><ChevronLeft size={17} /> Session</button>
      {!form && <button type="button" className="btn filled" disabled={busy} onClick={() => { setForm(emptyProvider('compatible')); setFeedback(null); }}><Plus size={16} /> Add provider</button>}
    </div>
    <p className="session-feedback">Put API credentials in <code>.env</code> or your process environment and restart Evon Studio. Enter the variable name here.</p>
    {providers.map(entry => <div className="provider-row" key={entry.id}>
      <div><strong>{entry.name}</strong><small>{entry.model} · {entry.configured ? 'Ready to test' : 'Credential needed'}</small></div>
      <div className="provider-actions">
        <button type="button" className="quiet-button" disabled={busy} onClick={() => action(async () => {
          const tested = await fetchJSON(`/providers/${entry.id}/test`, 'POST', { model: entry.model });
          setFeedback({ text: `${tested.provider} / ${tested.model} responded successfully.` });
        })}>Test {entry.name}</button>
        {entry.id !== 'gnani' && <>
          <button type="button" className="quiet-button" disabled={busy} onClick={() => { setForm(entry); setFeedback(null); }}>Edit {entry.name}</button>
          <button type="button" className="icon-button" disabled={busy} aria-label={`Remove ${entry.name}`} onClick={() => action(async () => {
            await fetchJSON(`/providers/${entry.id}`, 'DELETE');
            if (form?.id === entry.id) setForm(null);
            await refresh();
          })}><Trash2 size={16} /></button>
        </>}
      </div>
    </div>)}
    {form && <form className="provider-form" onSubmit={event => {
      event.preventDefault();
      action(async () => {
        await fetchJSON(form.id ? `/providers/${form.id}` : '/providers', form.id ? 'PUT' : 'POST', form);
        await refresh();
        setFeedback({ text: `${form.name} saved.` });
        setForm(null);
      });
    }}>
      <label>Provider type<select value={form.kind} onChange={event => setForm({ ...emptyProvider(event.target.value), id: form.id })}>
        {Object.entries(providerTypes).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>Provider name<input required value={form.name} maxLength={60} onChange={event => change({ name: event.target.value })} /></label>
      <label>API base URL<input type="url" required autoComplete="off" value={form.endpoint} placeholder="http://127.0.0.1:11434/v1" onChange={event => change({ endpoint: event.target.value })} /></label>
      <label>Credential environment variable<input required={form.kind !== 'compatible'} value={form.credentialEnv} autoComplete="off" spellCheck={false} placeholder={form.kind === 'compatible' ? 'Optional for endpoints without authentication' : 'PROVIDER_API_KEY'} onChange={event => change({ credentialEnv: event.target.value })} /></label>
      <label>Default model ID<input required value={form.model} autoComplete="off" onChange={event => change({ model: event.target.value })} /></label>
      <div className="dialog-actions"><button type="button" className="quiet-button" disabled={busy} onClick={() => setForm(null)}>Cancel</button><button type="submit" className="btn filled" disabled={busy}>Save provider</button></div>
    </form>}
    {feedback && <p className={feedback.error ? 'reply-notice' : 'session-feedback'} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
  </div>;
}
