import 'dotenv/config';
import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { parseDocument } from 'yaml';
import { categoriesFor } from '../server/skill-categories.js';
import { maxSkillBytes } from '../server/harness.js';

const project = resolve(import.meta.dirname, '..');
const library = join(project, '.evon-harness', 'skill-library');
const home = homedir();
const roots = [
  [join(home, '.agents', 'skills'), 'Agent skills'],
  [join(home, '.claude', 'skills'), 'Claude skills'],
  [join(home, '.codex', 'skills'), 'Codex skills'],
  [join(home, '.codex', 'plugins', 'cache'), 'Codex plugins'],
  ...(process.env.EVON_USER_SKILLS_DIR ? [[resolve(process.env.EVON_USER_SKILLS_DIR), 'Configured user skills']] : []),
];
const excluded = /^(?:\.git|\.evon-harness|\.env(?:\..*)?|\.npmrc|\.netrc|\.ssh|\.venv|node_modules|__pycache__|\.DS_Store|Thumbs\.db|credentials(?:\..*)?|secrets(?:\..*)?|.*\.(?:pyc|pem|key|pfx|p12|sqlite(?:[-.].*)?))$/i;
const sharedLabel = 'Codex plugins';
const discovered = new Map();
const visited = new Set();
const inaccessible = [];
let skippedLinks = 0;

function discover(folder, sourceRoot, label, depth = 0) {
  if (depth > 14 || !existsSync(folder)) return;
  let canonical, contents;
  try {
    canonical = realpathSync(folder);
    if (visited.has(canonical)) return;
    visited.add(canonical);
    contents = readdirSync(canonical, { withFileTypes: true });
  } catch { inaccessible.push(folder); return; }
  const skill = contents.find(entry => entry.isFile() && /^skill\.md$/i.test(entry.name));
  if (skill) {
    const parts = relative(sourceRoot, folder).split(/[\\/]/);
    const source = label === sharedLabel && parts.length >= 4 ? parts[1] + ' ' + parts[2] : label;
    const variant = basename(folder) === 'upstream' ? 'Upstream' : '';
    discovered.set(canonical, { source, variant, entry: skill.name });
  }
  for (const item of contents) {
    if (excluded.test(item.name)) continue;
    const next = join(canonical, item.name);
    if (item.isDirectory()) discover(next, sourceRoot, label, depth + 1);
    else if (item.isSymbolicLink() && depth === 0) {
      try { if (lstatSync(realpathSync(next)).isDirectory()) discover(next, sourceRoot, label, depth + 1); }
      catch { inaccessible.push(next); }
    }
  }
}

function supportFiles(folder, current = folder) {
  const files = [];
  for (const item of readdirSync(current, { withFileTypes: true })) {
    if (excluded.test(item.name)) continue;
    const full = join(current, item.name);
    if (item.isDirectory()) files.push(...supportFiles(folder, full));
    else if (item.isFile()) files.push(relative(folder, full).replaceAll('\\', '/'));
    else if (item.isSymbolicLink()) skippedLinks++;
  }
  return files;
}

function describe(markdown, source) {
  const header = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(markdown.replace(/^\uFEFF/, ''));
  const data = header && parseDocument(header[1]);
  const read = field => data && !data.errors.length && typeof data.get(field) === 'string' ? data.get(field).trim() : '';
  return { name: read('name') || basename(source), description: read('description').slice(0, 420) };
}

for (const [root, label] of roots) discover(root, root, label);
mkdirSync(library, { recursive: true });
const indexPath = join(library, 'catalog.json');
const skills = existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, 'utf8')).skills : [];
const byDigest = new Map(skills.map(skill => [skill.digest, skill]));
const encountered = new Set();
const decoder = new TextDecoder('utf-8', { fatal: true });
let copied = 0;
let unchanged = 0;
let duplicates = 0;
for (const [source, info] of discovered) {
  try {
    const files = supportFiles(source).sort();
    const markdown = decoder.decode(readFileSync(join(source, info.entry)));
    if (!markdown.trim() || markdown.includes('\0') || Buffer.byteLength(markdown) > maxSkillBytes) {
      inaccessible.push(join(source, info.entry));
      continue;
    }
    const hash = createHash('sha256');
    for (const file of files) {
      const body = readFileSync(join(source, file));
      hash.update(file).update('\0').update(createHash('sha256').update(body).digest());
    }
    const digest = hash.digest('hex');
    if (encountered.has(digest)) { duplicates++; continue; }
    const existing = byDigest.get(digest);
    if (existing && existsSync(join(library, existing.directory, existing.entry))) {
      encountered.add(digest);
      unchanged++;
      continue;
    }
    const details = describe(markdown, source);
    const slug = details.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 52) || 'skill';
    const base = slug + '-' + digest.slice(0, 12);
    const directory = existsSync(join(library, base)) ? base + '-' + randomUUID().slice(0, 8) : base;
    const destination = join(library, directory);
    const draft = mkdtempSync(join(library, '.copy-'));
    try {
      for (const file of files) {
        const path = join(draft, file);
        mkdirSync(dirname(path), { recursive: true });
        copyFileSync(join(source, file), path);
      }
      renameSync(draft, destination);
    } finally {
      if (existsSync(draft) && dirname(resolve(draft)) === library && basename(draft).startsWith('.copy-')) rmSync(draft, { recursive: true, force: true });
    }
    const saved = { directory, ...details, ...info, digest, categories: categoriesFor(details) };
    if (existing) skills.splice(skills.indexOf(existing), 1, saved);
    else skills.push(saved);
    byDigest.set(digest, saved);
    encountered.add(digest);
    copied++;
  } catch { inaccessible.push(join(source, info.entry)); }
}
const pending = join(library, 'catalog-' + randomUUID() + '.tmp');
try {
  writeFileSync(pending, JSON.stringify({ skills: skills.sort((a, b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source)) }, null, 2) + '\n');
  renameSync(pending, indexPath);
} finally { rmSync(pending, { force: true }); }

console.log(JSON.stringify({ discovered: discovered.size, copied, unchanged, duplicates, total: skills.length, skippedLinks, inaccessible, library }, null, 2));
if (inaccessible.length) process.exitCode = 1;
