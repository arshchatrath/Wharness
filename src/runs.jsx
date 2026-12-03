import { useState } from 'react';
import { ArrowDownToLine, X } from 'lucide-react';
import { request } from './api';
import { Modal } from './dialogs';
import { CopyButton } from './messages';
import './runs.css';

const number = new Intl.NumberFormat();
const seconds = ms => `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
const count = (value, unit) => `${number.format(value)} ${unit}${value === 1 ? '' : 's'}`;
const endLabels = {
  complete: 'Completed', error: 'Failed', stopped: 'Stopped', timeout: 'Timed out',
  'output-limit': 'Hit output limit', empty: 'Empty reply', 'step-limit': 'Hit step limit',
};
const summarySource = { new: 'new summary', reused: 'saved summary reused', excerpts: 'summary failed, excerpts used' };

function describe(event) {
  switch (event.type) {
    case 'context': return ['Context prepared'];
    case 'attempt': return [`${event.fallback ? 'Fallback model' : 'Model'}: ${event.provider} / ${event.model}`];
    case 'request': return [event.phase === 'context' ? 'Summary request sent' : 'Request sent',
      `${event.path}${event.queuedMs >= 100 ? ` · waited ${seconds(event.queuedMs)} for the key` : ''}${event.background ? ' · background' : ''}`];
    case 'response':
      if (event.failed) return [event.failed === 'aborted' ? 'Request cancelled' : 'Request failed before a response', seconds(event.ms)];
      return [`Response ${event.status}${event.limit ? ` · ${event.limit === 'quota' ? 'quota used up' : 'rate limit'}` : ''}`,
        `${seconds(event.ms)}${event.responseId ? ` · provider ID ${event.responseId}` : ''}`];
    case 'retry': return [`Retry ${event.attempt} after ${seconds(event.delayMs)}`];
    case 'step': return [`Step ${event.n} finished: ${event.finishReason}`,
      [event.inputTokens != null && `${number.format(event.inputTokens)} in`, event.outputTokens != null && `${number.format(event.outputTokens)} out`,
        event.reasoningTokens && `${number.format(event.reasoningTokens)} reasoning`].filter(Boolean).join(' · ')];
    case 'tool': return [`${event.name}: ${event.status}${event.autoApproved ? ' (always allowed)' : ''}`,
      `${event.source}${event.resultChars != null ? ` · result ${count(event.resultChars, 'character')}` : ''}${event.sentChars ? `, trimmed to ${number.format(event.sentChars)} for the model` : ''}`];
    case 'tools': return [`Tools switched on: ${event.names.join(', ')}`];
    case 'notice': return ['Notice', event.message];
    case 'error': return [`Error${event.status ? ` ${event.status}` : ''}`, event.message];
    default: return [event.type];
  }
}

function Context({ context }) {
  if (!context) return null;
  const { history, system, tools } = context;
  const rows = [
    ['Mode', { coding: 'Coding', review: 'Read-only Review' }[context.preset] ?? 'Chat'],
    ['History sent', `${history.sent} of ${count(history.total, 'message')} · ${number.format(history.chars)} of ${number.format(history.budget)} characters`],
    history.summary && ['Earlier messages', `${count(history.summary.covers, 'message')} summarized (${summarySource[history.summary.source]}), ${count(history.summary.chars, 'character')}`],
    ['Instructions', `${count(system.chars, 'character')}${system.custom ? `, ${number.format(system.custom)} from Settings` : ''}`],
    context.agents && ['AGENTS.md', `${count(context.agents.chars, 'character')}${context.agents.trimmed ? ' (trimmed)' : ''}`],
    context.skills.length > 0 && ['Skills', context.skills.map(skill => `${skill.name} (${number.format(skill.chars)})`).join(', ')],
    context.files.length > 0 && ['Files', context.files.map(file => `${file.name} (${number.format(file.chars)})`).join(', ')],
    ['Tools', tools.active != null && tools.active < tools.offered
      ? `${tools.active} of ${tools.offered} switched on at the start (provider limit ${tools.limit}); find_tools switches on the rest`
      : `${tools.offered} offered`],
  ].filter(Boolean);
  return <section>
    <h4>Context sent</h4>
    <dl className="run-context">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </section>;
}

function Run({ message, number: index, open }) {
  const { run } = message;
  if (!run) return <div className="run-card run-legacy"><strong>Reply {index}</strong><span>No run record. This reply was saved before Studio recorded runs.</span></div>;
  const requests = run.events.filter(event => event.type === 'request');
  const tokens = message.metrics?.totalTokens;
  const duration = run.ended ? seconds(run.ended - run.started) : 'running';
  return <details className="run-card" open={open} data-end={run.end ?? 'running'}>
    <summary>
      <span className="run-state">{run.end ? endLabels[run.end] ?? run.end : 'Running'}</span>
      <span className="run-meta">Reply {index} · {message.metrics?.provider} / {message.model} · {duration}{tokens ? ` · ${number.format(tokens)} tokens` : ''}</span>
    </summary>
    {message.error && <p className="run-error">{message.error}</p>}
    <Context context={run.context} />
    {requests.length > 0 && <section>
      <h4>Request IDs</h4>
      <ul className="run-ids">{requests.map(item => <li key={item.requestId}><code>{item.requestId}</code><CopyButton text={item.requestId} label="Copy request ID" /></li>)}</ul>
    </section>}
    <section>
      <h4>Timeline</h4>
      <ol className="run-events">{run.events.map((event, position) => {
        const [title, detail] = describe(event);
        return <li key={position} data-type={event.type}><time>+{seconds(event.t)}</time><div><strong>{title}</strong>{detail && <span>{detail}</span>}</div></li>;
      })}</ol>
    </section>
  </details>;
}

export function RunsPanel({ chat, onClose, onExport }) {
  const replies = chat.messages.filter(message => message.role === 'assistant').map((message, index) => ({ message, index: index + 1 })).reverse();
  return <aside className="runs-panel" aria-label="Runs">
    <div className="runs-head">
      <h2>Runs</h2>
      <div>
        <button type="button" className="quiet-button" onClick={onExport}><ArrowDownToLine size={15} /> Export</button>
        <button type="button" className="icon-button" aria-label="Close runs" onClick={onClose}><X size={18} /></button>
      </div>
    </div>
    <p className="runs-intro">What Studio sent, which requests ran, and how each reply ended.</p>
    {replies.length ? replies.map(({ message, index }, position) => <Run key={message.id} message={message} number={index} open={position === 0} />)
      : <p className="runs-intro">Runs appear here after you send a prompt.</p>}
  </aside>;
}

const exportOptions = [
  ['messages', 'Prompts and replies'],
  ['reasoning', 'Model reasoning'],
  ['tools', 'Tool arguments and results'],
];

export function DiagnosticsDialog({ chat, onClose }) {
  const [include, setInclude] = useState({ messages: false, reasoning: false, tools: false });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function download(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const query = new URLSearchParams(Object.entries(include).map(([name, on]) => [name, on ? '1' : '0']));
      const response = await request(`/chats/${encodeURIComponent(chat.id)}/diagnostics?${query}`);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `evon-diagnostics-${chat.id.slice(0, 8)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onClose();
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  }
  return <Modal heading="Export diagnostics" onClose={onClose}>
    <form className="settings-form" onSubmit={download}>
      <p className="dialog-note">The export includes request IDs, timing, token use, context sizes, tool states and errors. Studio redacts known environment credentials and full workspace and home paths. Review file names and any content you include before sharing.</p>
      {exportOptions.map(([name, label]) => <label className="check-row" key={name}>
        <input type="checkbox" checked={include[name]} onChange={event => setInclude(current => ({ ...current, [name]: event.target.checked }))} />{label}
      </label>)}
      {error && <p role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="quiet-button" onClick={onClose}>Cancel</button>
        <button className="btn filled" type="submit" disabled={busy}>{busy ? 'Preparing…' : 'Download JSON'}</button>
      </div>
    </form>
  </Modal>;
}
