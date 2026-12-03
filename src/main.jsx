import '@fontsource-variable/manrope';
import '@fontsource-variable/newsreader';
import '@fontsource-variable/newsreader/wght-italic.css';
import '@fontsource-variable/noto-sans-devanagari';
import '@fontsource-variable/noto-sans-tamil';
import './styles.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, FlaskConical, ArrowDown, ArrowDownToLine, ArrowUp, AudioLines, BookOpen, CircleHelp, HardDrive, KeyRound, Languages, Menu, MessageSquare, Mic, MoreHorizontal, Paperclip, Pause, Pencil, Play, Plus, Puzzle, Search, ShieldOff, SlidersHorizontal, Square, Trash2, X } from 'lucide-react';
import { request, requestJSON, streamChat } from './api';
import { Message } from './messages';
import { DiagnosticsDialog, RunsPanel } from './runs';
import { EvalsPanel } from './evals';
import { HarnessPanel, emptyHarness, readHarness, saveHarness, selectionSize } from './harness';
import { selectionLimits } from '../shared/harness-policy';
import { AttachmentChips, useFileDrop } from './composer-attachments';
import { Modal, Settings, SearchChats, preferencesKey, readSettings } from './dialogs';
import { initialSession, loadProviders, ProvidersPanel, SessionPanel } from './session';
import './session.css';
import { GnaniMascot } from './GnaniMascot';
import { useMascotActivity } from './useMascotActivity';
import { useVoice } from './useVoice';
import './voice.css';

const samples = [
  { label: 'Translate', example: 'English to Tamil', icon: Languages, prompt: 'Translate “I’ll be home before the rain starts. Put the kettle on, will you?” into natural, conversational Tamil. Explain any choices you made in English.' },
  { label: 'Write something', example: 'हिंदी में एक कहानी', lang: 'hi', icon: Pencil, prompt: 'एक छोटी-सी कहानी लिखो जिसमें मुंबई की बारिश और एक भूली हुई चिट्ठी हो। अंत में एक छोटा-सा आश्चर्य रखो।' },
  { label: 'Explain a concept', example: 'UPI, in simple terms', icon: BookOpen, prompt: 'Explain how UPI works to someone who has only ever paid in cash. Use a chai-stall example and keep it under 150 words.' },
  { label: 'Try code-switching', example: 'A reply in Hinglish', icon: AudioLines, prompt: 'Yaar, train miss ho gayi aur I’m running an hour late. Mere dost ko ek casual Hinglish message likh do, thoda funny but genuinely apologetic.' },
];

const motionKey = 'evon-studio.motion-paused';
const readRoute = () => new URLSearchParams(window.location.search).get('chat');
const loadLocalAsset = path => import(/* @vite-ignore */ new URL(path, window.location.origin).href);

function chatUrl(id) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set('chat', id);
  else url.searchParams.delete('chat');
  return url;
}

function Welcome() {
  return <div className="workspace-width welcome-intro">
    <div className="intro-copy">
      <h1 id="welcome-title" data-enter-whole>Chat with <span className="display-mark" translate="no">Evon</span><br /><em>in your language.</em></h1>
      <p>Ask in English, an Indian language, or a mix of both.</p>
    </div>
    <div className="welcome-art" data-visual data-enter-media>
      <img src="/stepwell.webp" alt="Sunlit sandstone steps beside a carved jali window" width="800" height="534" fetchPriority="high" />
    </div>
  </div>;
}

function SamplePrompts({ onSample }) {
  return <div className="workspace-width sample-area" role="group" aria-labelledby="sample-label">
    <div className="sample-label" id="sample-label">Try a prompt</div>
    <div className="samples">
      {samples.map(({ label, example, lang, icon: Icon, prompt }) => <button type="button" className="sample" key={label} onClick={() => onSample(prompt)}>
        <span className="sample-icon"><Icon size={18} strokeWidth={1.75} /></span>
        <span className="sample-text"><span className="sample-title">{label}</span><span className="sample-example" lang={lang}>{example}</span></span>
      </button>)}
    </div>
  </div>;
}

function ExportChat({ chat, onDone }) {
  function exportFile() {
    const title = chat.title.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').slice(0, 70).replace(/[. ]+$/, '') || 'evon-chat';
    const markdown = `# ${chat.title}\n\n${chat.messages.filter(message => message.text).map(message => `## ${message.role === 'user' ? 'You' : 'Evon'}\n\n${message.text}`).join('\n\n')}`;
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${title}.md`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onDone();
  }
  return <button type="button" onClick={exportFile}><ArrowDownToLine size={16} /> Export Markdown</button>;
}

function VoiceMeter() {
  return <span className="voice-meter" aria-hidden="true"><i /><i /><i /><i /><i /></span>;
}

function App() {
  const [id, setId] = useState(readRoute);
  const [chats, setChats] = useState([]);
  const [cache, setCache] = useState({});
  const [status, setStatus] = useState(null);
  const [providers, setProviders] = useState([]);
  const [newSession, setNewSession] = useState(() => {
    try { return { ...initialSession, ...JSON.parse(localStorage.getItem('evon-studio-new-session')) }; }
    catch { return initialSession; }
  });
  const [settings, setSettings] = useState(readSettings);
  const [draft, setDraft] = useState('');
  const [harness, setHarness] = useState(() => readHarness(id));
  const [promptSkills, setPromptSkills] = useState([]);
  const [editing, setEditing] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState(false);
  const [notice, setNotice] = useState('');
  const [listError, setListError] = useState('');
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [scrolledUp, setScrolledUp] = useState(false);
  const [runsOpen, setRunsOpen] = useState(false);
  const [motionPaused, setMotionPaused] = useState(() => {
    try { return localStorage.getItem(motionKey) === 'true'; }
    catch { return false; }
  });
  const input = useRef(null);
  const scroll = useRef(null);
  const menuRef = useRef(null);
  const mobileMenu = useRef(null);
  const sidebar = useRef(null);
  const active = useRef(null);
  const titleAttempts = useRef(new Map());
  const routeRevision = useRef(0);
  const pinToBottom = useRef(true);
  const chat = id ? cache[id] : null;
  const session = id ? chat?.session || initialSession : newSession;
  const selectedProvider = providers.find(entry => entry.id === session.providerId);
  const currentRunning = running && active.current?.id === id;
  const mascotActivity = useMascotActivity({ draft, running: currentRunning, latest: chat?.messages.at(-1) });
  const voice = useVoice(selectedProvider, text => {
    setDraft(current => (current ? `${current.trimEnd()} ${text}` : text).slice(0, 100_000));
    input.current?.focus();
  }, setNotice);
  const fileDrop = useFileDrop({
    activeReply: active,
    routeRevision,
    availableSlots: () => selectionLimits.files - readHarness(id).files.length,
    onAttach: ids => toggleHarness('files', ids, true),
    onNotice: setNotice,
  });

  function openChat(nextId, push = true) {
    routeRevision.current += 1;
    voice.cancel();
    fileDrop.reset();
    setId(nextId);
    setHarness(readHarness(nextId));
    setDraft('');
    setPromptSkills([]);
    setNotice('');
    setEditing(null);
    setMenu(false);
    setDrawer(false);
    setDialog(null);
    setScrolledUp(false);
    pinToBottom.current = true;
    if (push) {
      const url = chatUrl(nextId);
      if (url.href !== window.location.href) window.history.pushState(null, '', url);
    }
  }

  function upsertChat(next) {
    setCache(previous => ({ ...previous, [next.id]: next }));
    const { messages: _messages, ...metadata } = next;
    setChats(previous => [metadata, ...previous.filter(entry => entry.id !== metadata.id)].sort((a, b) => b.updated - a.updated));
  }

  function requestChatTitle(chat) {
    if (chat.title_state !== 'pending') return;
    const reply = chat.messages.findLast(message => message.role === 'assistant' && ['complete', 'error'].includes(message.status) && message.metrics?.providerId);
    if (!reply || titleAttempts.current.get(chat.id) === reply.id) return;
    titleAttempts.current.set(chat.id, reply.id);
    const promptTitle = [...(chat.messages.find(message => message.role === 'user')?.text.trim().split(/\s+/).slice(0, 8).join(' ') ?? '')].slice(0, 60).join('');
    requestJSON(`/chats/${encodeURIComponent(chat.id)}${settings.autoTitle === false && promptTitle ? '' : '/title'}`,
      settings.autoTitle === false && promptTitle ? { method: 'PATCH', body: JSON.stringify({ title: promptTitle }) } : { method: 'POST' })
      .then(({ title, title_state }) => {
        if (title_state !== 'saved') return;
        const metadata = { title, title_state };
        setCache(previous => {
          const entry = previous[chat.id];
          return entry?.title_state === 'pending' ? { ...previous, [chat.id]: { ...entry, ...metadata } } : previous;
        });
        setChats(previous => previous.map(entry => entry.id === chat.id && entry.title_state === 'pending' ? { ...entry, ...metadata } : entry));
      }).catch(() => {});
  }

  function refreshChats() {
    return requestJSON('/chats').then(items => { setChats(items); setListError(''); })
      .catch(() => setListError('Chat history could not be loaded.'));
  }

  function refreshStatus() {
    return requestJSON('/status').then(info => { setStatus(info); return info; }).catch(() => null);
  }

  async function refreshProviders() {
    const items = await loadProviders();
    setProviders(items);
    return items;
  }

  useEffect(() => {
    refreshChats();
    refreshStatus();
    refreshProviders().catch(() => {});
    const pop = () => openChat(readRoute(), false);
    const keys = event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        if (document.querySelector('dialog[open]')) return;
        event.preventDefault();
        setDialog({ type: 'search' });
      }
    };
    window.addEventListener('popstate', pop);
    window.addEventListener('focus', refreshStatus);
    document.addEventListener('keydown', keys);
    loadLocalAsset('/assets/motion/motion.js').then(module => module.refresh()).catch(() => {});
    return () => {
      window.removeEventListener('popstate', pop);
      window.removeEventListener('focus', refreshStatus);
      document.removeEventListener('keydown', keys);
    };
  }, []);

  useEffect(() => {
    if (!id || active.current?.id === id) return undefined;
    const controller = new AbortController();
    requestJSON(`/chats/${encodeURIComponent(id)}`, { signal: controller.signal })
      .then(next => {
        if (controller.signal.aborted || active.current?.id === id) return;
        upsertChat(next);
        requestChatTitle(next);
      })
      .catch(error => { if (!controller.signal.aborted) setNotice(error.message); });
    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    if (!menu) return undefined;
    const closeOutside = event => { if (!menuRef.current?.contains(event.target)) setMenu(false); };
    const escape = event => {
      if (event.key === 'Escape') {
        setMenu(false);
        menuRef.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', escape);
    };
  }, [menu]);

  useEffect(() => {
    if (!drawer) return undefined;
    const panel = sidebar.current;
    panel.querySelector('.close-drawer')?.focus();
    const mobile = window.matchMedia('(max-width: 900px)');
    const closeOnDesktop = event => { if (!event.matches) setDrawer(false); };
    const keys = event => {
      if (document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape') closeDrawer();
      if (event.key !== 'Tab' || !panel.contains(document.activeElement)) return;
      const controls = [...panel.querySelectorAll('button:not([disabled]), a[href]')].filter(element => element.getClientRects().length);
      if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
      else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0]?.focus(); }
    };
    mobile.addEventListener('change', closeOnDesktop);
    document.addEventListener('keydown', keys);
    return () => {
      mobile.removeEventListener('change', closeOnDesktop);
      document.removeEventListener('keydown', keys);
    };
  }, [drawer]);

  useLayoutEffect(() => {
    const element = input.current;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 162)}px`;
  }, [draft]);

  useLayoutEffect(() => {
    if (pinToBottom.current && scroll.current && id) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [id, chat]);

  function showSettings() {
    refreshStatus();
    setDialog({ type: 'settings' });
  }

  function showSession(type = 'session') {
    refreshProviders().catch(error => setNotice(error.message));
    setDialog({ type });
  }

  async function saveSession(data) {
    const path = id ? `/chats/${encodeURIComponent(id)}/session` : '/session';
    const next = await requestJSON(path, { method: id ? 'PUT' : 'POST', body: JSON.stringify(data) });
    if (id) upsertChat(next);
    else {
      setNewSession(next);
      try { localStorage.setItem('evon-studio-new-session', JSON.stringify(next)); } catch { /* The current draft still has its configuration. */ }
    }
    setDialog(null);
  }

  function changeHarness(next) {
    saveHarness(id, next);
    if (readRoute() === id) setHarness(next);
  }

  function toggleHarness(kind, item, enabled) {
    const items = Array.isArray(item) ? item : [item];
    const current = readHarness(id);
    const next = enabled ? [...new Set([...current[kind], ...items])].slice(0, selectionLimits[kind])
      : current[kind].filter(entry => !items.includes(entry));
    changeHarness({ ...current, [kind]: next });
    return next.length - current[kind].length;
  }

  function removePromptSkills(ids) {
    setPromptSkills(current => current.filter(skill => !ids.includes(skill.id)));
  }

  function togglePromptSkill(skill, enabled) {
    if (enabled) setPromptSkills(current => current.some(entry => entry.id === skill.id) ? current :
      [...current, { id: skill.id, name: skill.name, variant: skill.variant }]);
    else removePromptSkills([skill.id]);
  }

  function closeDrawer() {
    setDrawer(false);
    requestAnimationFrame(() => mobileMenu.current?.focus());
  }

  function selectSavedChat(event, chatId) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openChat(chatId);
    if (drawer) requestAnimationFrame(() => mobileMenu.current?.focus());
  }

  function toggleMotion() {
    const next = !motionPaused;
    setMotionPaused(next);
    try { localStorage.setItem(motionKey, String(next)); }
    catch { /* The setting remains active for this tab. */ }
  }

  async function submit({ regenerate = false, maxOutputTokens, preset } = {}) {
    const prompt = (preset ?? draft).trim();
    if (active.current || fileDrop.upload.current || voice.micState !== 'idle' || (id && !chat) || (!prompt && !regenerate)) return;
    voice.cancel();
    const run = { id, controller: new AbortController(), revision: routeRevision.current };
    active.current = run;
    setRunning(true);
    setNotice('');
    pinToBottom.current = true;
    setScrolledUp(false);
    try {
      if (session.providerId === 'gnani') {
        const connection = status?.configured ? status : await refreshStatus();
        if (connection?.configured === false) { showSettings(); return; }
      }
      const parameters = {
        temperature: settings.temperature === '' ? undefined : Number(settings.temperature),
        maxOutputTokens: maxOutputTokens ?? (settings.maxOutputTokens === '' ? undefined : Number(settings.maxOutputTokens)),
        maxSteps: settings.maxSteps === '' || settings.maxSteps == null ? undefined : Number(settings.maxSteps),
        system: settings.system || undefined,
      };
      const turnHarness = regenerate || preset ? harness : { ...harness, skills: [...new Set([...harness.skills, ...promptSkills.map(skill => skill.id)])] };
      await streamChat({ chatId: id, prompt, regenerate, editId: regenerate || preset ? undefined : editing?.id, settings: parameters, harness: turnHarness, session }, run.controller, event => {
        if (event.type === 'start') {
          run.id = event.chat.id;
          if (!id) {
            saveHarness(run.id, harness);
            if (routeRevision.current === run.revision) saveHarness(null, emptyHarness);
          }
          upsertChat(event.chat);
          if (routeRevision.current === run.revision) {
            if (!id) openChat(run.id);
            else if (!regenerate && !preset) { setDraft(''); setPromptSkills([]); setEditing(null); }
          }
        } else if (event.type === 'finish') {
          upsertChat(event.chat);
          requestChatTitle(event.chat);
          const last = event.chat.messages.at(-1);
          if (readRoute() === run.id) {
            if (last?.status === 'complete') {
              mascotActivity.celebrate();
              void voice.speak(last);
            }
            else if (last?.status === 'error') mascotActivity.failure();
          }
        } else if (['text', 'reasoning', 'tool', 'notice', 'run'].includes(event.type)) {
          if (event.type === 'tool' && readRoute() === run.id) {
            if (event.tool.status === 'completed') mascotActivity.celebrate();
            else if (event.tool.status === 'failed') mascotActivity.failure();
          }
          setCache(previous => {
            const current = previous[run.id];
            if (!current) return previous;
            const messages = current.messages.map(message => {
              if (message.id !== event.id) return message;
              if (event.type === 'run') return { ...message, run: event.run };
              if (event.type === 'notice') return { ...message, metrics: { ...message.metrics, notices: [...(message.metrics?.notices ?? []), event.message] } };
              if (event.type !== 'tool') return { ...message, [event.type]: message[event.type] + event.delta };
              const tools = message.tools || [];
              return { ...message, tools: tools.some(item => item.id === event.tool.id) ? tools.map(item => item.id === event.tool.id ? event.tool : item) : [...tools, event.tool] };
            });
            return { ...previous, [run.id]: { ...current, messages } };
          });
        }
      });
    } catch (error) {
      if (!run.controller.signal.aborted) setNotice(error.message);
      if (run.id) {
        setCache(previous => {
          const current = previous[run.id];
          if (!current) return previous;
          const messages = current.messages.map(message => message.status !== 'streaming' ? message : {
            ...message, status: 'stopped',
            tools: message.tools?.map(item => ['awaiting approval', 'running'].includes(item.status) ? { ...item, status: 'cancelled' } : item),
          });
          return { ...previous, [run.id]: { ...current, messages } };
        });
      }
    } finally {
      active.current = null;
      setRunning(false);
      setStopping(false);
    }
  }

  async function forkChat(messageId) {
    try {
      const next = await requestJSON(`/chats/${encodeURIComponent(id)}/fork`, { method: 'POST', body: JSON.stringify({ messageId }) });
      saveHarness(next.id, readHarness(id));
      upsertChat(next);
      openChat(next.id);
    } catch (error) { setNotice(error.message); }
  }

  async function revertTool(toolId) {
    upsertChat(await requestJSON(`/chats/${encodeURIComponent(id)}/tools/${encodeURIComponent(toolId)}/revert`, { method: 'POST' }));
  }

  async function stop() {
    const run = active.current;
    if (!run || stopping) return;
    setStopping(true);
    if (!run.id) { run.controller.abort(); return; }
    try { await request(`/chats/${encodeURIComponent(run.id)}/stop`, { method: 'POST' }); }
    catch { run.controller.abort(); }
  }

  function compose(value) {
    setDraft(value);
    input.current.focus();
  }

  function beginEdit(message) {
    setEditing({ id: message.id, previous: draft, previousSkills: promptSkills });
    setPromptSkills((message.skills ?? []).filter(skill => !harness.skills.includes(skill.id)));
    compose(message.text);
  }

  async function handleChatAction(event) {
    event.preventDefault();
    const { type, target } = dialog;
    const form = event.currentTarget;
    const data = new FormData(form);
    const submitButton = form.querySelector('[type=submit]');
    submitButton.disabled = true;
    try {
      const response = await request(`/chats/${encodeURIComponent(target.id)}`, type === 'rename'
        ? { method: 'PATCH', body: JSON.stringify({ title: data.get('title') }) }
        : { method: 'DELETE' });
      if (type === 'rename') upsertChat(await response.json());
      else {
        saveHarness(target.id, emptyHarness);
        setChats(previous => previous.filter(entry => entry.id !== target.id));
        setCache(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => key !== target.id)));
        if (id === target.id) openChat(null);
      }
      setDialog(null);
    } catch (error) {
      setDialog(previous => previous && ({ ...previous, error: error.message }));
    } finally { submitButton.disabled = false; }
  }

  const modelId = session.model || selectedProvider?.model || status?.model || 'evon-v3.5';
  const modelLabel = modelId === 'evon-v3.5' ? 'Evon v3.5' : modelId;
  const needsKey = session.providerId === 'gnani' && status?.configured === false;
  const configuring = needsKey ? 'Set up API' : 'Settings';
  const selectedCount = selectionSize(harness) + promptSkills.filter(skill => !harness.skills.includes(skill.id)).length;
  return <section className={id ? 'studio' : 'studio hero'} id="studio" data-enter={id ? undefined : ''} aria-label="Evon Studio">
    <div className="wrap studio-wrap">
    <div className="hero-text app-frame frame app-shell">
    <a href="#composer-input" className="skip-link">Skip to composer</a>
    <aside ref={sidebar} id="chat-sidebar" className={`sidebar${drawer ? ' drawer-open' : ''}`} aria-label="Chat history">
      <div className="sidebar-brand">
        <button className="wordmark" type="button" onClick={() => { openChat(null); if (drawer) requestAnimationFrame(() => mobileMenu.current?.focus()); }} aria-label="Evon Studio home" translate="no"><img src="/evon-icon.svg" alt="" width="38" height="38" /><span>Evon Studio</span></button>
        <button type="button" className="icon-button close-drawer" aria-label="Close history" onClick={closeDrawer}><X size={20} /></button>
      </div>
      <div className="sidebar-controls">
        <button type="button" className="btn filled new-chat" onClick={() => { openChat(null); mascotActivity.introduce(); requestAnimationFrame(() => input.current?.focus()); }}><Plus size={18} /> New chat</button>
        <button type="button" className="find-chat" onClick={() => setDialog({ type: 'search' })}><Search size={16} /><span>Find a chat</span><kbd>Ctrl K</kbd></button>
        <button type="button" className="find-chat" onClick={() => { refreshProviders().catch(() => {}); setDialog({ type: 'evals' }); }}><FlaskConical size={16} /><span>Evals</span></button>
      </div>
      <div className="history-label">CHAT HISTORY</div>
      <nav className="history-list" aria-label="Saved conversations">
        {listError && <div className="empty-history"><p>{listError}</p><button type="button" className="quiet-button" onClick={refreshChats}>Retry</button></div>}
        {!listError && !chats.length && <div className="empty-history"><MessageSquare size={17} strokeWidth={1.55} /><p>No saved chats yet</p></div>}
        {chats.map(entry => <a href={chatUrl(entry.id).href} key={entry.id} className="history-chat" title={entry.emptyReply ? `${entry.title} · Latest prompt had no answer` : entry.title} aria-current={entry.id === id ? 'page' : undefined} onClick={event => selectSavedChat(event, entry.id)}><MessageSquare size={15} /><span className={entry.emptyReply ? 'empty-reply-title' : undefined} dir="auto">{entry.title}</span></a>)}
      </nav>
      <div className="sidebar-foot"><span className="drive-icon"><HardDrive size={17} strokeWidth={1.55} /></span><div><strong>Local history</strong><p>Saved on this device</p></div></div>
    </aside>

    {drawer && <button className="drawer-scrim" type="button" tabIndex={-1} aria-label="Close chat history" onClick={closeDrawer} />}
    <div className="workspace" inert={drawer}>
      <div className="paper-art" aria-hidden="true" data-paused={motionPaused || undefined}>
        <div className="color-wash" />
        <div className="paper-stamp paper-stamp-top" />
        <div className="paper-stamp paper-stamp-bottom" />
      </div>
      <div className="topbar" data-voice={voice.canSpeak || undefined}>
        <div className="topbar-left">
          <button type="button" className="icon-button mobile-menu" ref={mobileMenu} onClick={() => setDrawer(true)} aria-label="Open chat history" aria-controls="chat-sidebar" aria-expanded={drawer}><Menu size={22} /></button>
          <div className="topbar-context">
            {chat && <span className={chat.emptyReply ? 'active-title empty-reply-title' : 'active-title'} title={chat.emptyReply ? 'Latest prompt had no answer' : undefined} dir="auto">{chat.title}</span>}
            <span className="model-name" translate="no">{modelLabel}</span>
          </div>
        </div>
        <div className="topbar-right">
          {voice.canSpeak && <button type="button" className="voice-toggle" aria-label="Read replies aloud" aria-pressed={voice.readAloud}
            data-voice-state={voice.playState} title={voice.readAloud ? 'Turn off read aloud' : 'Read future replies aloud with an AI voice'}
            onClick={voice.toggleReadAloud}><VoiceMeter /><span className="voice-label">{voice.playState === 'playing' ? 'Speaking' : voice.playState === 'loading' ? 'Preparing audio' : 'Read aloud'}</span></button>}
          <button type="button" className="harness-nav" aria-label="Session" aria-haspopup="dialog" title="Session model and workspace" disabled={currentRunning || Boolean(id && !chat)} onClick={() => showSession()}>
            <HardDrive size={17} /><span className="harness-label">Session</span>
          </button>
          <button type="button" className="harness-nav" aria-label="Harness" aria-haspopup="dialog" aria-expanded={dialog?.type === 'harness'} title="Harness" onClick={() => setDialog({ type: 'harness' })}>
            <Puzzle size={17} /><span className="harness-label">Harness</span>{selectedCount > 0 && <span className="harness-count" aria-hidden="true">{selectedCount}</span>}
          </button>
          {chat && <button type="button" className="harness-nav" aria-label="Runs" aria-pressed={runsOpen} title="Requests, context and timing for each reply" onClick={() => setRunsOpen(!runsOpen)}>
            <Activity size={17} /><span className="harness-label">Runs</span>
          </button>}
          <button type="button" className="icon-button motion-button" aria-label="Pause background animation" aria-pressed={motionPaused} title={motionPaused ? 'Resume background animation' : 'Pause background animation'} onClick={toggleMotion}>
            {motionPaused ? <Play size={17} /> : <Pause size={17} />}
          </button>
          <button type="button" className={needsKey ? 'setup-button' : 'icon-button'} aria-label={configuring} title={configuring} onClick={showSettings}>
            {needsKey ? <><KeyRound size={16} /> <span>Set up API</span></> : <SlidersHorizontal size={19} strokeWidth={1.6} />}
          </button>
          {chat && <div className="chat-menu-anchor" ref={menuRef}>
            <button type="button" className="icon-button" aria-label="Chat actions" aria-expanded={menu} onClick={() => setMenu(!menu)}><MoreHorizontal size={21} /></button>
            {menu && <div className="chat-menu">
              <button type="button" onClick={() => { setDialog({ type: 'rename', target: chat }); setMenu(false); }}><Pencil size={16} /> Rename chat</button>
              <ExportChat chat={chat} onDone={() => setMenu(false)} />
              <button type="button" onClick={() => { setDialog({ type: 'diagnostics' }); setMenu(false); }}><Activity size={16} /> Export diagnostics</button>
              {chat.allow?.length > 0 && <button type="button" disabled={currentRunning} onClick={() => {
                setMenu(false);
                requestJSON(`/chats/${encodeURIComponent(chat.id)}/allow`, { method: 'DELETE' }).then(upsertChat).catch(error => setNotice(error.message));
              }}><ShieldOff size={16} /> Clear {chat.allow.length} always-allow {chat.allow.length === 1 ? 'rule' : 'rules'}</button>}
              <button type="button" className="danger-text" disabled={currentRunning} onClick={() => { setDialog({ type: 'delete', target: chat }); setMenu(false); }}><Trash2 size={16} /> Delete chat</button>
            </div>}
          </div>}
        </div>
      </div>

      <div className={`workbench ${id ? 'thread-mode' : 'welcome-mode'}${runsOpen && chat ? ' with-runs' : ''}`}>
      {!id ? <Welcome /> : <div className="thread-scroll" ref={scroll} onScroll={event => {
        const element = event.currentTarget;
        pinToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 110;
        setScrolledUp(!pinToBottom.current);
      }}>
        <div className="workspace-width thread">
          {chat ? <><h1 className="sr-only">{chat.title}</h1>{chat.messages.map((message, index) => <Message key={message.id} message={message}
            last={index === chat.messages.length - 1} busy={running} onEdit={beginEdit} onRetry={options => submit({ regenerate: true, ...options })}
            onContinue={() => submit({ preset: 'Continue the task from where you stopped. Use tools as needed and report what is still unfinished.' })}
            onRevert={revertTool} onFork={forkChat} onDecision={(toolId, approved, remember) => request(`/chats/${encodeURIComponent(id)}/tools/${encodeURIComponent(toolId)}/decision`, { method: 'POST', body: JSON.stringify({ approved, remember }) })} />)}</>
            : <p className="thread-loading">{notice ? 'Chat unavailable' : 'Opening chat…'}</p>}
        </div>
      </div>}

      <div className="composer-dock">
        <div className="workspace-width composer-wrap">
          {notice && <div role="alert" className="composer-notice"><CircleHelp size={16} /><span>{notice}</span><button type="button" className="icon-button" aria-label="Dismiss notification" onClick={() => setNotice('')}><X size={16} /></button></div>}
          <div className="composer-perch">
            <div className="composer-mascot"><GnaniMascot ref={mascotActivity.mascot} state={mascotActivity.state} size={56} travel={0} autoplay={!motionPaused} paused={motionPaused} compact /></div>
            {scrolledUp && <button type="button" className="jump-button icon-button" aria-label="Jump to latest message" onClick={() => { pinToBottom.current = true; scroll.current.scrollTop = scroll.current.scrollHeight; }}><ArrowDown size={18} /></button>}
          </div>
          <form className="composer" data-file-drop={fileDrop.over || undefined} {...fileDrop.handlers}
            onSubmit={event => { event.preventDefault(); submit(); }}>
            {editing && <div className="edit-note"><Pencil size={15} /><span>Editing a prompt replaces the replies that follow it.</span><button type="button" className="quiet-button" onClick={() => { setEditing(null); setPromptSkills(editing.previousSkills); compose(editing.previous); }}>Cancel</button></div>}
            <AttachmentChips files={harness.files} onRemove={fileId => toggleHarness('files', fileId, false)} />
            {promptSkills.length > 0 && <div className="composer-skills" aria-label="Skills for the next prompt">
              {promptSkills.map(skill => <button type="button" key={skill.id} className="skill-chip composer-skill" aria-label={`Remove ${skill.name} from next prompt`}
                onClick={() => removePromptSkills([skill.id])}><span>{skill.name}{skill.variant ? ` · ${skill.variant}` : ''}</span><X size={13} /></button>)}
            </div>}
            <div className="composer-input-row">
            <textarea id="composer-input" name="message" ref={input} aria-label="Message Evon" dir="auto" autoComplete="off" enterKeyHint="send" placeholder="Message Evon…" rows="1" maxLength="100000" value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); submit(); }
            }} />
              {voice.canListen && <button type="button" className="icon-button voice-mic" data-voice-state={voice.micState}
                aria-label={voice.micState === 'recording' ? 'Finish voice input' : voice.micState === 'transcribing' ? 'Transcribing voice input' : 'Start voice input'}
                title={voice.micState === 'recording' ? 'Finish voice input' : 'Dictate into the composer'}
                disabled={running || ['starting', 'transcribing'].includes(voice.micState)}
                onClick={() => { setNotice(''); void voice.toggleMic(); }}>
                {voice.micState === 'idle' ? <Mic size={19} /> : <VoiceMeter />}
              </button>}
              {currentRunning ? <button type="button" className="btn send-button" title="Stop generation" aria-label="Stop generation" disabled={stopping} onClick={stop}><Square size={16} fill="currentColor" /></button>
                : <button type="submit" className="btn send-button" title="Send message" aria-label="Send message" disabled={!draft.trim() || running || fileDrop.uploading || voice.micState !== 'idle' || Boolean(id && !chat)}><ArrowUp size={21} strokeWidth={2} /></button>}
            </div>
            {(fileDrop.over || fileDrop.uploading) && <div className="composer-drop-label" role="status"><Paperclip size={17} aria-hidden="true" />{fileDrop.uploading ? 'Attaching files…' : 'Drop to attach'}</div>}
          </form>
          <div className="composer-meta">
            <div className="composer-meta-start">
              <button type="button" className="quiet-button composer-attachment-picker" aria-label="Choose files for chat" aria-haspopup="dialog" onClick={() => setDialog({ type: 'harness', tab: 'files' })}><Paperclip size={14} /> Files{harness.files.length ? ` (${harness.files.length})` : ''}</button>
              <button type="button" className="quiet-button composer-attachment-picker" aria-label="Choose skills for prompt" aria-haspopup="dialog" onClick={() => setDialog({ type: 'harness' })}><Puzzle size={14} /> Skills{promptSkills.length ? ` (${promptSkills.length})` : ''}</button>
              <p>Prompts go to {selectedProvider?.name || (session.providerId === 'gnani' ? 'Gnani AI' : 'the selected provider')}{session.useFallbacks && session.fallbacks.length ? ' and approved fallbacks when needed' : ''}.</p>
            </div>
            <span className="keyboard-hint"><kbd>Enter</kbd> to send <span>·</span> <kbd>Shift + Enter</kbd> for a new line</span>
          </div>
        </div>
      </div>
      {!id && <SamplePrompts onSample={compose} />}
      </div>
      {runsOpen && chat && <RunsPanel chat={chat} onClose={() => setRunsOpen(false)} onExport={() => setDialog({ type: 'diagnostics' })} />}
    </div>
    </div>
    </div>
    {dialog?.type === 'harness' && <Modal heading="Harness" wide onClose={() => setDialog(null)}>
      <HarnessPanel initialTab={dialog.tab} workspace={session.workspace} prompt={draft} promptSkills={promptSkills} selection={harness} onToggle={toggleHarness}
        onPromptToggle={togglePromptSkill} onRemovePromptSkills={removePromptSkills} onClear={() => { changeHarness(emptyHarness); setPromptSkills([]); }} />
    </Modal>}
    {dialog?.type === 'session' && <Modal heading="Session" wide onClose={() => setDialog(null)}>
      <SessionPanel value={session} providers={providers} onSave={saveSession} onProviders={() => showSession('providers')} />
    </Modal>}
    {dialog?.type === 'providers' && <Modal heading="Providers" wide onClose={() => setDialog(null)}>
      <ProvidersPanel providers={providers} refresh={refreshProviders} onBack={() => showSession()} />
    </Modal>}
    {dialog?.type === 'settings' && <Settings status={selectedProvider ? { configured: selectedProvider.configured, model: modelId } : status} provider={selectedProvider} settings={settings} onProviders={() => showSession('providers')} onClose={() => setDialog(null)} onSave={next => {
      setSettings(next);
      try { localStorage.setItem(preferencesKey, JSON.stringify(next)); }
      catch { setNotice('Settings apply to this session. Browser storage is unavailable.'); }
      setDialog(null);
    }} />}
    {dialog?.type === 'evals' && <Modal heading="Evals" wide onClose={() => setDialog(null)}>
      <EvalsPanel providers={providers} session={session} />
    </Modal>}
    {dialog?.type === 'diagnostics' && chat && <DiagnosticsDialog chat={chat} onClose={() => setDialog(null)} />}
    {dialog?.type === 'search' && <SearchChats chats={chats} onSelect={chatId => { openChat(chatId); if (drawer) requestAnimationFrame(() => mobileMenu.current?.focus()); }} onClose={() => setDialog(null)} />}
    {(dialog?.type === 'rename' || dialog?.type === 'delete') && <Modal heading={dialog.type === 'rename' ? 'Rename chat' : 'Delete chat?'} onClose={() => setDialog(null)}>
      <form className="settings-form" onSubmit={handleChatAction}>
        {dialog.type === 'rename' ? <label>Chat title<input autoFocus required name="title" autoComplete="off" maxLength="120" defaultValue={dialog.target.title} /></label>
          : <p className="delete-description">“{dialog.target.title}” and its messages will be removed from this device.</p>}
        {dialog.error && <p className="reply-notice" role="alert">{dialog.error}</p>}
        <div className="dialog-actions"><button type="button" className="quiet-button" onClick={() => setDialog(null)}>Cancel</button><button className={`btn filled${dialog.type === 'delete' ? ' danger-fill' : ''}`} type="submit">{dialog.type === 'rename' ? 'Save title' : 'Delete chat'}</button></div>
      </form>
    </Modal>}
  </section>;
}

createRoot(document.getElementById('workspace')).render(<App />);
