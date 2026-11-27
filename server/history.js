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
  `);
  const messageColumns = db.prepare('PRAGMA table_info(messages)').all().map(column => column.name);
  if (!messageColumns.includes('tools')) db.exec('ALTER TABLE messages ADD COLUMN tools TEXT');
  if (!messageColumns.includes('skills')) db.exec('ALTER TABLE messages ADD COLUMN skills TEXT');
  const chatColumns = db.prepare('PRAGMA table_info(chats)').all().map(column => column.name);
  if (!chatColumns.includes('session')) db.exec('ALTER TABLE chats ADD COLUMN session TEXT');
  if (!chatColumns.includes('checkpoint')) db.exec('ALTER TABLE chats ADD COLUMN checkpoint TEXT');
  if (!chatColumns.includes('title_state')) db.exec("ALTER TABLE chats ADD COLUMN title_state TEXT NOT NULL DEFAULT 'saved'");
  db.prepare("UPDATE messages SET status = 'stopped' WHERE status = 'streaming'").run();

  const byId = db.prepare('SELECT * FROM chats WHERE id = ?');
  const turns = db.prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY sequence');
  const insertChat = db.prepare("INSERT INTO chats (id, title, created, updated, title_state) VALUES (?, 'New chat', ?, ?, 'pending')");
  const insertMessage = db.prepare('INSERT INTO messages (id, chat_id, role, text, status, created, model, skills) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const cut = db.prepare('DELETE FROM messages WHERE chat_id = ? AND sequence >= ?');
  const touch = db.prepare('UPDATE chats SET updated = ? WHERE id = ?');
  const save = db.prepare('UPDATE messages SET text = ?, reasoning = ?, status = ?, error = ?, metrics = ?, tools = ?, model = COALESCE(?, model) WHERE id = ?');
  const setSession = db.prepare('UPDATE chats SET session = ? WHERE id = ?');
  const setCheckpoint = db.prepare('UPDATE chats SET checkpoint = ? WHERE id = ?');
  const rename = db.prepare("UPDATE chats SET title = ?, title_state = 'saved' WHERE id = ?");
  const generateTitle = db.prepare("UPDATE chats SET title = ?, title_state = 'saved' WHERE id = ? AND title_state = 'pending'");
  const remove = db.prepare('DELETE FROM chats WHERE id = ?');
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
    const messages = turns.all(id).map(({ sequence, chat_id, metrics, tools, skills, ...message }) => ({
      ...message,
      metrics: metrics && JSON.parse(metrics),
      skills: skills && JSON.parse(skills),
      tools: tools ? JSON.parse(tools).map(item => message.status !== 'streaming' && ['awaiting approval', 'running'].includes(item.status) ? { ...item, status: 'cancelled' } : item) : [],
    }));
    const { session, checkpoint: _checkpoint, ...info } = metadata;
    const latest = messages.at(-1);
    const emptyReply = latest?.role === 'assistant' && latest.status !== 'streaming' && !latest.text.trim();
    return { ...info, session: session ? JSON.parse(session) : null, emptyReply, messages };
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

  return {
    path,
    chat,
    list: () => recent.all().map(chat => ({ ...chat, emptyReply: Boolean(chat.emptyReply) })),
    rename: (id, title) => rename.run(title, id).changes > 0,
    generateTitle: (id, title) => generateTitle.run(title, id).changes > 0,
    remove: id => remove.run(id).changes > 0,
    startTurn,
    checkpoint,
    storeCheckpoint: (id, value) => setCheckpoint.run(JSON.stringify(value), id),
    setSession: (id, value) => setSession.run(JSON.stringify(value), id).changes > 0,
    save: (id, { text, reasoning, status, error, metrics, tools, model }) => save.run(text, reasoning, status, error ?? null, metrics ? JSON.stringify(metrics) : null, tools?.length ? JSON.stringify(tools) : null, model ?? null, id),
    close: () => db.close(),
  };
}
