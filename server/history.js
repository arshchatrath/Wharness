import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function defaultFolder() {
  if (platform() === 'win32') return join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'EvonStudio');
  if (platform() === 'darwin') return join(homedir(), 'Library', 'Application Support', 'EvonStudio');
  return join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'evon-studio');
}

export function openHistory() {
  const path = resolve(process.env.EVON_DB_PATH || join(defaultFolder(), 'history.sqlite'));
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS chats (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      sequence INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL,
      chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      text TEXT NOT NULL, reasoning TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'complete',
      error TEXT, created INTEGER NOT NULL, model TEXT, metrics TEXT, tools TEXT
    );
    CREATE INDEX IF NOT EXISTS messages_by_chat ON messages(chat_id, sequence);
    CREATE TABLE IF NOT EXISTS edits (
      tool_id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, workspace TEXT NOT NULL, path TEXT NOT NULL,
      before TEXT, after TEXT NOT NULL, created INTEGER NOT NULL, reverted INTEGER
    );
  `);
  const messageColumns = db.prepare('PRAGMA table_info(messages)').all().map(column => column.name);
  if (!messageColumns.includes('tools')) db.exec('ALTER TABLE messages ADD COLUMN tools TEXT');
  if (!messageColumns.includes('skills')) db.exec('ALTER TABLE messages ADD COLUMN skills TEXT');
  if (!messageColumns.includes('run')) db.exec('ALTER TABLE messages ADD COLUMN run TEXT');
  const chatColumns = db.prepare('PRAGMA table_info(chats)').all().map(column => column.name);
  if (!chatColumns.includes('session')) db.exec('ALTER TABLE chats ADD COLUMN session TEXT');
  if (!chatColumns.includes('checkpoint')) db.exec('ALTER TABLE chats ADD COLUMN checkpoint TEXT');
  if (!chatColumns.includes('title_state')) db.exec("ALTER TABLE chats ADD COLUMN title_state TEXT NOT NULL DEFAULT 'saved'");
  if (!chatColumns.includes('allow')) db.exec('ALTER TABLE chats ADD COLUMN allow TEXT');
  db.prepare("UPDATE messages SET status = 'stopped' WHERE status = 'streaming'").run();

  const byId = db.prepare('SELECT * FROM chats WHERE id = ?');
  const turns = db.prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY sequence');
  const insertChat = db.prepare("INSERT INTO chats (id, title, created, updated, title_state) VALUES (?, 'New chat', ?, ?, 'pending')");
  const insertMessage = db.prepare('INSERT INTO messages (id, chat_id, role, text, status, created, model, skills) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const cut = db.prepare('DELETE FROM messages WHERE chat_id = ? AND sequence >= ?');
  const touch = db.prepare('UPDATE chats SET updated = ? WHERE id = ?');
  const save = db.prepare('UPDATE messages SET text = ?, reasoning = ?, status = ?, error = ?, metrics = ?, tools = ?, model = COALESCE(?, model), run = COALESCE(?, run) WHERE id = ?');
  const setSession = db.prepare('UPDATE chats SET session = ? WHERE id = ?');
  const setCheckpoint = db.prepare('UPDATE chats SET checkpoint = ? WHERE id = ?');
  const rename = db.prepare("UPDATE chats SET title = ?, title_state = 'saved' WHERE id = ?");
  const generateTitle = db.prepare("UPDATE chats SET title = ?, title_state = 'saved' WHERE id = ? AND title_state = 'pending'");
  const remove = db.prepare('DELETE FROM chats WHERE id = ?');
  const copyChat = db.prepare("INSERT INTO chats (id, title, created, updated, title_state, session, checkpoint, allow) VALUES (?, ?, ?, ?, 'saved', ?, ?, ?)");
  const copyMessage = db.prepare('INSERT INTO messages (id, chat_id, role, text, reasoning, status, error, created, model, metrics, tools, skills, run) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const setTools = db.prepare('UPDATE messages SET tools = ? WHERE id = ?');
  const setAllow = db.prepare('UPDATE chats SET allow = ? WHERE id = ?');
  const insertEdit = db.prepare('INSERT OR REPLACE INTO edits (tool_id, chat_id, workspace, path, before, after, created) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const findEdit = db.prepare('SELECT * FROM edits WHERE tool_id = ?');
  const revertEdit = db.prepare('UPDATE edits SET reverted = ? WHERE tool_id = ?');
  const recent = db.prepare(`
    SELECT id, title, title_state, created, updated, COALESCE((
      SELECT role = 'assistant' AND status <> 'streaming' AND trim(text, char(9,10,13,32)) = ''
      FROM messages WHERE chat_id = chats.id ORDER BY sequence DESC LIMIT 1
    ), 0) AS emptyReply
    FROM chats ORDER BY updated DESC, id
  `);

  function checkpoint(id) {
    const value = byId.get(id)?.checkpoint;
    return value ? JSON.parse(value) : null;
  }

  function chat(id) {
    const metadata = byId.get(id);
    if (!metadata) return null;
    const messages = turns.all(id).map(({ sequence, chat_id, metrics, tools, skills, run, ...message }) => ({
      ...message,
      metrics: metrics && JSON.parse(metrics),
      run: run && JSON.parse(run),
      skills: skills && JSON.parse(skills),
      tools: tools ? JSON.parse(tools).map(item => message.status !== 'streaming' && ['awaiting approval', 'running'].includes(item.status) ? { ...item, status: 'cancelled' } : item) : [],
    }));
    const { session, checkpoint: _checkpoint, allow, ...info } = metadata;
    const latest = messages.at(-1);
    const emptyReply = latest?.role === 'assistant' && latest.status !== 'streaming' && !latest.text.trim();
    return { ...info, session: session ? JSON.parse(session) : null, allow: allow ? JSON.parse(allow) : [], emptyReply, messages };
  }

  function startTurn({ chatId, prompt, editId, regenerate, model, session, skills = [] }) {
    const now = Date.now();
    const id = chatId || randomUUID();
    const assistantId = randomUUID();
    db.exec('BEGIN IMMEDIATE');
    try {
      const existing = chatId ? turns.all(id) : [];
      const last = existing.at(-1);
      const edited = editId && existing.find(message => message.id === editId && message.role === 'user');
      if ((editId && !edited) || (regenerate && !existing.some(message => message.role === 'user'))) {
        db.exec('ROLLBACK');
        return null;
      }
      if (!chatId) insertChat.run(id, now, now);
      if (edited || (regenerate && last?.role === 'assistant')) {
        cut.run(id, edited?.sequence ?? last.sequence);
        setCheckpoint.run(null, id);
      }
      if (!regenerate) insertMessage.run(randomUUID(), id, 'user', prompt, 'complete', now, null, JSON.stringify(skills));
      insertMessage.run(assistantId, id, 'assistant', '', 'streaming', now, model, null);
      touch.run(now, id);
      if (session) setSession.run(JSON.stringify(session), id);
      db.exec('COMMIT');
      return { id, assistantId };
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }

  // Copy a chat up to and including one finished reply. Message IDs are new; tool IDs stay so edits can still be reverted.
  function fork(id, throughId) {
    const source = byId.get(id);
    const rows = turns.all(id);
    const end = rows.findIndex(row => row.id === throughId);
    if (!source || end < 0 || rows[end].role !== 'assistant' || rows[end].status === 'streaming') return null;
    const copy = randomUUID();
    const ids = new Map(rows.slice(0, end + 1).map(row => [row.id, randomUUID()]));
    const prior = source.checkpoint && JSON.parse(source.checkpoint);
    const checkpoint = prior && ids.has(prior.through) ? JSON.stringify({ ...prior, through: ids.get(prior.through) }) : null;
    const now = Date.now();
    db.exec('BEGIN IMMEDIATE');
    try {
      copyChat.run(copy, [...`Fork of ${source.title}`].slice(0, 120).join(''), now, now, source.session, checkpoint, source.allow);
      for (const row of rows.slice(0, end + 1)) {
        copyMessage.run(ids.get(row.id), copy, row.role, row.text, row.reasoning, row.status, row.error, row.created, row.model, row.metrics, row.tools, row.skills, row.run);
      }
      db.exec('COMMIT');
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
    return chat(copy);
  }

  function patchTool(chatId, toolId, patch) {
    for (const row of turns.all(chatId)) {
      const tools = row.tools ? JSON.parse(row.tools) : [];
      const index = tools.findIndex(item => item.id === toolId);
      if (index === -1) continue;
      tools[index] = { ...tools[index], ...patch };
      setTools.run(JSON.stringify(tools), row.id);
      return true;
    }
    return false;
  }

  return {
    path,
    chat,
    fork,
    patchTool,
    allow(id, key) {
      const current = chat(id)?.allow ?? [];
      if (!current.includes(key)) setAllow.run(JSON.stringify([...current, key].slice(-50)), id);
    },
    clearAllow: id => setAllow.run(null, id).changes > 0,
    saveEdit: ({ toolId, chatId, workspace, path: file, before, after }) => insertEdit.run(toolId, chatId, workspace, file, before ?? null, after, Date.now()),
    edit: toolId => findEdit.get(toolId) ?? null,
    markReverted: toolId => revertEdit.run(Date.now(), toolId),
    list: () => recent.all().map(chat => ({ ...chat, emptyReply: Boolean(chat.emptyReply) })),
    rename: (id, title) => rename.run(title, id).changes > 0,
    generateTitle: (id, title) => generateTitle.run(title, id).changes > 0,
    remove: id => remove.run(id).changes > 0,
    startTurn,
    checkpoint,
    storeCheckpoint: (id, value) => setCheckpoint.run(JSON.stringify(value), id),
    setSession: (id, value) => setSession.run(JSON.stringify(value), id).changes > 0,
    save: (id, { text, reasoning, status, error, metrics, tools, model, run }) => save.run(text, reasoning, status, error ?? null, metrics ? JSON.stringify(metrics) : null, tools?.length ? JSON.stringify(tools) : null, model ?? null, run ? JSON.stringify(run) : null, id),
    close: () => db.close(),
  };
}
