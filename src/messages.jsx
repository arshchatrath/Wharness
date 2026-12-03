import { memo, useState } from 'react';
import { Activity, Check, ChevronDown, Copy, GitBranch, Pencil, RotateCcw, Undo2 } from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const numberFormat = new Intl.NumberFormat();
const secondsFormat = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Parsing Markdown is the costly part of a message: while a reply streams, earlier messages keep their text and skip it.
const remarkPlugins = [remarkGfm];
const Prose = memo(({ text }) => <Markdown remarkPlugins={remarkPlugins} components={markdownComponents} skipHtml>{text}</Markdown>);

export function CopyButton({ text, label = 'Copy message' }) {
  const [state, setState] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('Copied');
    } catch {
      setState('Clipboard unavailable');
    }
    setTimeout(() => setState(''), 1700);
  }
  return <>
    <button className="icon-button" type="button" aria-label={state || label} title={state || label} onClick={copy}>
      {state === 'Copied' ? <Check size={16} /> : <Copy size={16} />}
    </button>
    <span className="sr-only" role="status">{state}</span>
  </>;
}

const markdownComponents = {
  img: ({ alt }) => <span>{alt || 'Image'}</span>,
  a: ({ children, href }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
  pre: ({ children }) => {
    const text = children?.props?.children;
    const language = children?.props?.className?.replace(/^language-/, '') || 'Code';
    return <div className="code-block">
      <div className="code-header"><span>{language}</span><CopyButton text={String(text ?? '').replace(/\n$/, '')} label="Copy code" /></div>
      <pre>{children}</pre>
    </div>;
  },
};

function Metrics({ data, model }) {
  const fields = [
    ['Provider', data.provider],
    ['Model', model],
    ['Requested model', data.requestedModel !== model ? data.requestedModel : null],
    ['Time to first answer text', data.firstTextMs == null ? null : `${secondsFormat.format(data.firstTextMs / 1000)} s`],
    ['Total time', data.durationMs == null ? null : `${secondsFormat.format(data.durationMs / 1000)} s`],
    ['Input tokens', data.inputTokens],
    ['Output tokens', data.outputTokens],
    ['Reasoning tokens', data.reasoningTokens],
    ['Total tokens', data.totalTokens],
    ['Finish reason', data.finishReason],
  ];
  return <details className="inspection">
    <summary><Activity size={15} /> Reply details <ChevronDown size={13} /></summary>
    <dl>{fields.filter(([, value]) => value != null).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{typeof value === 'number' ? numberFormat.format(value) : value}</dd></div>)}</dl>
  </details>;
}

function ToolCall({ activity, canDecide, canRevert, onDecision, onRevert }) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [remember, setRemember] = useState(false);
  const [reverting, setReverting] = useState(false);
  const pending = canDecide && activity.status === 'awaiting approval';

  async function revert() {
    setReverting(true);
    setError('');
    try { await onRevert(activity.id); }
    catch (problem) { setError(problem.message); }
    finally { setReverting(false); }
  }

  async function decide(approved) {
    setSending(true);
    setError('');
    try { await onDecision(activity.id, approved, approved && remember); }
    catch (problem) { setError(problem.message); setSending(false); }
  }

  return <div className="tool-card" data-status={activity.status}>
    <div className="tool-head"><div><strong>{activity.name}</strong><small>{activity.source}{activity.kind ? ` · ${{ read: 'Read-only', write: 'File write', shell: 'Command', external: 'External action' }[activity.kind]}` : ''}{activity.autoApproved ? ' · Always allowed' : ''}</small></div><span className="tool-state" role="status">{activity.status}</span></div>
    {pending ? <>
      {activity.preview ? <pre tabIndex={0} className="tool-preview" aria-label="Proposed action">{activity.preview}</pre>
        : <pre tabIndex={0} aria-label="Requested arguments">{activity.arguments}</pre>}
      <p>{activity.kind === 'write' ? 'Apply this change to the workspace?' : activity.kind === 'shell' ? 'Run this command from the workspace?' : 'Send these arguments to the selected tool?'} The result goes to the model for this reply.</p>
      {activity.kind === 'shell' && <p className="runner-limits">Runs as you, with your operating system permissions. Studio sets the workspace as the working folder, passes a minimal environment without your API keys, stops it after 60 seconds, keeps 32 KB of output, and ends the whole process tree on Stop. Studio does not limit file writes outside the workspace or network access.</p>}
      {activity.rememberable && <label className="check-row remember-rule"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />
        {activity.kind === 'shell' ? 'Always allow this exact command in this chat' : `Always allow ${activity.name} from ${activity.source} in this chat`}</label>}
      {error && <p role="alert">{error}</p>}
      <div className="tool-decisions">
        <button className="quiet-button" type="button" disabled={sending} onClick={() => decide(false)}>Deny</button>
        <button className="btn filled" type="button" disabled={sending} onClick={() => decide(true)}>Run tool</button>
      </div>
    </> : <>{activity.revertible && activity.status === 'completed' && <div className="tool-revert">
      {activity.reverted ? <span>Edit reverted</span> : <button type="button" className="quiet-button" disabled={reverting || !canRevert} onClick={revert}><Undo2 size={14} /> Revert edit</button>}
      {error && <span role="alert">{error}</span>}
    </div>}<details>
      <summary>Arguments and result</summary>
      {activity.preview && <pre tabIndex={0} className="tool-preview" aria-label="Approved action preview">{activity.preview}</pre>}
      <pre tabIndex={0} aria-label="Tool arguments">{activity.arguments}</pre>
      {activity.output && <pre tabIndex={0} aria-label="Tool result">{activity.output}</pre>}
    </details></>}
  </div>;
}

function limitRetry(message, tools) {
  const ranTools = tools.some(item => ['running', 'completed', 'failed'].includes(item.status));
  if (ranTools || (message.metrics?.finishReason !== 'length' && message.run?.end !== 'output-limit')) return null;
  const used = message.run?.settings?.maxOutputTokens ?? message.metrics?.outputTokens;
  if (used >= 32_768) return null;
  return used ? Math.min(32_768, Math.max(4096, Math.ceil(used * 2 / 1024) * 1024)) : 8192;
}

export function Message({ message, last, busy, onEdit, onRetry, onContinue, onDecision, onRevert, onFork }) {
  if (message.role === 'user') return <article className="message user-message" aria-label="Your message">
    <div className="user-text" dir="auto">{message.text}</div>
    {message.skills?.length > 0 && <div className="used-skills" aria-label="Skills attached to this prompt">
      {message.skills.map(skill => <span className="skill-chip" key={skill.id}>{skill.name}{skill.variant ? ` · ${skill.variant}` : ''}</span>)}
    </div>}
    <div className="message-actions">
      <CopyButton text={message.text} />
      <button className="icon-button" type="button" aria-label="Edit prompt" title="Edit prompt" onClick={() => onEdit(message)} disabled={busy}><Pencil size={16} /></button>
    </div>
  </article>;

  const generating = message.status === 'streaming';
  const tools = message.tools || [];
  const needsDecision = tools.some(entry => entry.status === 'awaiting approval');
  const raise = limitRetry(message, tools);
  return <article className="message assistant-message" aria-label="Evon reply" aria-busy={generating && !needsDecision}>
    <img className="reply-mark" src="/evon-icon.svg" width="30" height="30" alt="" />
    <div className="reply-body">
      <div className="assistant-name">Evon{message.metrics?.provider && <span className="reply-model">{message.metrics.provider} / {message.model}</span>}</div>
      {message.metrics?.notices?.map((notice, index) => <p className="reply-notice" key={index}>{notice}</p>)}
      {message.reasoning && <details className="reasoning">
        <summary>{generating && !message.text ? 'Thinking…' : 'Model reasoning'} <ChevronDown size={14} /></summary>
        <pre dir="auto">{message.reasoning}</pre>
      </details>}
      {tools.length > 0 && <div className="tool-stack" aria-label="Tool activity">
        {tools.map(activity => <ToolCall key={activity.id} activity={activity} canDecide={generating} canRevert={!busy} onDecision={onDecision} onRevert={onRevert} />)}
      </div>}
      {message.text && <div className="prose" dir="auto"><Prose text={message.text} /></div>}
      {generating && !message.text && !message.reasoning && !tools.length && <div className="thinking" role="status"><i /><i /><i /><span>Waiting for Evon</span></div>}
      {message.error && <p className="reply-notice" role="alert">{message.error}</p>}
      {message.status === 'stopped' && <p className="reply-notice">Generation stopped.</p>}
      {message.text && message.metrics?.finishReason === 'length' && <p className="reply-notice">The model reached the output limit.</p>}
      {last && !generating && raise && <div className="recovery-actions">
        <button type="button" className="quiet-button" disabled={busy} onClick={() => onRetry({ maxOutputTokens: raise })}>Retry with {numberFormat.format(raise)} output tokens</button>
        <span>Applies to this retry only. Reasoning models use part of the limit before answering.</span>
      </div>}
      {last && !generating && message.run?.end === 'step-limit' && <div className="recovery-actions">
        <button type="button" className="quiet-button" disabled={busy} onClick={onContinue}>Continue</button>
        <span>This reply used all {message.run.settings?.maxSteps ?? 12} tool steps, so tools were turned off for its final answer. Raise Max tool steps in Settings for longer tasks.</span>
      </div>}
      {!generating && <div className="message-actions reply-actions">
        {message.text && <CopyButton text={message.text} />}
        {last && <button className="icon-button" type="button" onClick={() => onRetry()} disabled={busy} aria-label="Regenerate reply" title="Regenerate reply"><RotateCcw size={16} /></button>}
        <button className="icon-button" type="button" onClick={() => onFork(message.id)} disabled={busy} aria-label="Fork from here" title="Fork from here: copy the chat up to this reply into a new chat"><GitBranch size={16} /></button>
        {message.metrics && <Metrics data={message.metrics} model={message.model} />}
      </div>}
    </div>
  </article>;
}
