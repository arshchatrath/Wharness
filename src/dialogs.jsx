import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, MessageSquare, Search, X } from 'lucide-react';

export const preferencesKey = 'evon-studio.settings.v1';
const defaultSettings = { temperature: '', maxOutputTokens: '', maxSteps: '', system: '', autoTitle: true };

export function readSettings() {
  try { return { ...defaultSettings, ...JSON.parse(localStorage.getItem(preferencesKey)) }; }
  catch { return defaultSettings; }
}

export function Modal({ heading, onClose, children, wide = false }) {
  const dialog = useRef(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className={wide ? 'dialog harness-dialog' : 'dialog'} onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }} aria-label={heading}>
    <div className="dialog-inner">
      <div className="dialog-title"><h2>{heading}</h2><button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={20} /></button></div>
      {children}
    </div>
  </dialog>;
}

export function Settings({ status, provider, settings, onSave, onClose, onProviders }) {
  const [draft, setDraft] = useState(settings);
  function update(event) {
    const { name, type, checked, value } = event.target;
    setDraft(previous => ({ ...previous, [name]: type === 'checkbox' ? checked : value }));
  }
  return <Modal heading="Settings" onClose={onClose}>
    <form className="settings-form" onSubmit={event => { event.preventDefault(); onSave(draft); }}>
      <div className="connection-panel">
        <div className="connection-heading"><strong>{provider?.name || 'Gnani'} API</strong><span><i className={status?.configured ? 'status-dot good' : 'status-dot'} />{status ? status.configured ? 'Configured' : 'Key required' : 'Checking'}</span></div>
        <p>{status?.configured ? 'Run a connection test from Manage providers.' : <>Add a key with LLM access as <code translate="no">{provider?.credentialEnv || 'GNANI_API_KEY'}</code> in the project’s <code translate="no">.env</code> file, then restart Evon Studio.</>}</p>
        <span className="model-reference">Model <code translate="no">{status?.model ?? 'evon-v3.5'}</code></span>
        <button type="button" className="quiet-button" onClick={onProviders}>Manage providers</button>
      </div>
      <div className="setting-pair">
        <label>Temperature<input name="temperature" type="number" min="0" max="2" step="0.1" autoComplete="off" placeholder="Model default" value={draft.temperature} onChange={update} /></label>
        <label>Max output tokens<input name="maxOutputTokens" type="number" min="256" max="32768" step="1" autoComplete="off" placeholder="Model default" value={draft.maxOutputTokens} onChange={update} /></label>
      </div>
      <label>Max tool steps<input name="maxSteps" type="number" min="2" max="40" step="1" autoComplete="off" placeholder="12" value={draft.maxSteps} onChange={update} /></label>
      <label>System instructions<textarea name="system" rows="3" maxLength="12000" placeholder="Optional instructions for future replies" value={draft.system} onChange={update} /></label>
      <label className="check-row"><input name="autoTitle" type="checkbox" checked={draft.autoTitle !== false} onChange={update} />Let the model write chat titles<small>Uses one extra model request per chat. When off, the title comes from your first prompt.</small></label>
      <div className="dialog-actions"><a className="mascot-preview-link" href="/mascot/" target="_blank" rel="noreferrer">Mascot preview</a><button type="button" className="quiet-button" onClick={() => setDraft(defaultSettings)}>Reset</button><button className="btn filled" type="submit">Save settings</button></div>
    </form>
  </Modal>;
}

export function SearchChats({ chats, onSelect, onClose }) {
  const [query, setQuery] = useState('');
  const matches = chats.filter(chat => chat.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <Modal heading="Find a chat" onClose={onClose}>
    <label className="search-field"><Search size={18} /><input autoFocus type="search" name="chat-search" autoComplete="off" aria-label="Search chat titles" placeholder="Search chat titles…" value={query} onChange={event => setQuery(event.target.value)} /></label>
    <div className="search-results" aria-label="Matching chats">
      {matches.length ? matches.map(chat => <button key={chat.id} onClick={() => onSelect(chat.id)}><MessageSquare size={16} /><span className={chat.emptyReply ? 'empty-reply-title' : undefined}>{chat.title}</span><ArrowRight size={14} /></button>) : <p>{query ? 'No chat titles match your search.' : 'Your saved chats will appear here.'}</p>}
    </div>
  </Modal>;
}
