import { createHash, randomUUID } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parseDocument } from 'yaml';
import { homedir } from 'node:os';
import { privateName, selectionLimits } from '../shared/harness-policy.js';
import { categoriesFor } from './skill-categories.js';
import { canAttach, documentType, fileImportLimit, maxImportBytes, maxTextBytes } from '../shared/document-formats.js';

export const maxSkillBytes = 128 * 1024;
export const maxAttachmentCharacters = 80_000;
const decoder = new TextDecoder('utf-8', { fatal: true });
const keyForPath = path => createHash('sha256').update(path).digest('hex').slice(0, 32);
const skillKey = name => name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '');
const skillFrontmatter = /^---[\t ]*\r?\n([\s\S]*?)\r?\n---[\t ]*(?:\r?\n|$)/;

export class HarnessError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function within(root, candidate) {
  const path = relative(root, candidate);
  return path === '' || (!isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`));
}

export function pathParts(path) {
  const parts = typeof path === 'string' && path.length <= 600 ? path.replaceAll('\\', '/').split('/') : [];
  if (!parts.length || parts.length > 18 || parts.some(part => !part || part === '.' || part === '..' ||
    /[\u0000-\u001f<>:"|?*]|[. ]$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part) || privateName(part))) {
    throw new HarnessError('Use a relative file path without private or reserved names.');
  }
  return parts;
}

export function realFolder(path) {
  const clean = typeof path === 'string' ? path.trim().replace(/^"(.*)"$/, '$1') : '';
  if (!isAbsolute(clean) || /^[/\\]{2}/.test(clean)) {
    throw new HarnessError('Enter an absolute folder path on this computer.');
  }
  try {
    const folder = realpathSync(clean);
    if (lstatSync(folder).isDirectory()) return folder;
  } catch { /* Give the user the same actionable message for missing and inaccessible paths. */ }
  throw new HarnessError('This folder could not be opened. Check the path and your access to it.');
}

function readText(path, maxBytes = maxTextBytes) {
  try {
    const stat = lstatSync(path);
    if (stat.isFile() && stat.size <= maxBytes) {
      const body = decoder.decode(readFileSync(path));
      if (!body.includes('\0')) return body;
    }
  } catch { /* This file is not available as UTF-8 text. */ }
  throw new HarnessError(`${basename(path)} could not be read as UTF-8 text under ${maxBytes / 1024} KB.`);
}

function skillInfo(path, markdown, source) {
  const frontmatter = skillFrontmatter.exec(markdown);
  const document = frontmatter && parseDocument(frontmatter[1]);
  const value = key => document && !document.errors.length ? document.get(key) : null;
  const clean = (key, length) => {
    const field = value(key);
    return typeof field === 'string' ? field.trim().slice(0, length) : '';
  };
  return {
    id: keyForPath(path), name: clean('name', 100) || basename(dirname(path)),
    description: clean('description'), source, path, body: frontmatter ? markdown.slice(frontmatter[0].length) : markdown,
  };
}

// Every scan reads hundreds of SKILL.md files. Reuse a summary until the file's size or mtime changes.
const summaries = new Map();
function readSkillSummary(path, source) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > maxSkillBytes) return null;
  const stamp = `${source}\0${stat.size}\0${stat.mtimeMs}`;
  const cached = summaries.get(path);
  if (cached?.stamp === stamp) return { ...cached.info };
  const info = parseSkillSummary(path, source, stat);
  summaries.set(path, { stamp, info });
  return { ...info };
}

function parseSkillSummary(path, source, stat) {
  const handle = openSync(path, 'r');
  try {
    const preview = Buffer.alloc(8192);
    const bytesRead = readSync(handle, preview);
    let markdown = preview.toString('utf8', 0, bytesRead).replace(/^\uFEFF/, '');
    if (bytesRead < stat.size && /^---[\t ]*\r?\n/.test(markdown) && !skillFrontmatter.test(markdown)) {
      markdown = readText(path, maxSkillBytes);
    }
    const { body: _body, ...info } = skillInfo(path, markdown, source);
    return info;
  } finally { closeSync(handle); }
}

function entries(path) {
  try { return readdirSync(path, { withFileTypes: true }).filter(entry => !privateName(entry.name)); }
  catch { return []; }
}

function scanSkills(root, source) {
  const skills = [];
  const queue = [[root, 0]];
  for (let i = 0; i < queue.length && i < 1200 && skills.length < 350; i += 1) {
    const [folder, depth] = queue[i];
    const contents = entries(folder);
    const skill = contents.find(entry => entry.isFile() && entry.name.toLowerCase() === 'skill.md');
    if (skill) {
      const path = join(folder, skill.name);
      try {
        const summary = readSkillSummary(path, source);
        if (summary) skills.push(summary);
      } catch { /* Keep the rest of the library available. */ }
    } else if (depth < 8) {
      for (const entry of contents) {
        if (entry.isDirectory() && queue.length < 1200) queue.push([join(folder, entry.name), depth + 1]);
      }
    }
  }
  return skills;
}

function scanFiles(root) {
  const files = [];
  const queue = [[root, 0]];
  for (let i = 0; i < queue.length && i < 1200 && files.length < 450; i += 1) {
    const [folder, depth] = queue[i];
    for (const entry of entries(folder)) {
      if (files.length >= 450) break;
      const path = join(folder, entry.name);
      if (entry.isDirectory() && depth < 18 && queue.length < 1200) queue.push([path, depth + 1]);
      if (entry.isFile()) {
        const size = lstatSync(path, { throwIfNoEntry: false })?.size;
        if (size != null) files.push({ id: keyForPath(path), name: entry.name, path, size, document: documentType(entry.name), attachable: canAttach(entry.name, size) });
      }
    }
  }
  return files;
}

function projectSkills(workspace, relativePath) {
  try {
    const folder = realpathSync(join(workspace, relativePath));
    if (within(workspace, folder)) return scanSkills(folder, `Project · ${relativePath}`);
  } catch { /* The workspace may have no skill folder. */ }
  return [];
}

export function createLibrary(projectRoot) {
  const folder = resolve(process.env.EVON_HARNESS_DIR || join(projectRoot, '.evon-harness'));
  const imports = join(folder, 'imports');
  const copies = join(projectRoot, '.evon-harness', 'skill-library');
  const bundled = join(projectRoot, 'skills');
  const configPath = join(folder, 'config.json');
  const importBatches = () => entries(imports).filter(entry => entry.isDirectory());
  const listFiles = (batches = importBatches()) => batches.flatMap(entry => scanFiles(join(imports, entry.name, 'files')));

  function config() {
    try { return JSON.parse(readFileSync(configPath, 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return { sources: [], connectors: [] };
      throw new HarnessError('The Harness configuration could not be read. Check config.json in the library folder.', 500);
    }
  }

  function change(mutator) {
    const settings = config();
    const result = mutator(settings);
    mkdirSync(folder, { recursive: true });
    const draft = `${configPath}.${randomUUID()}.tmp`;
    try {
      writeFileSync(draft, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
      renameSync(draft, configPath);
    } finally { rmSync(draft, { force: true }); }
    return result;
  }

  function collect(settings, workspace) {
    const batches = importBatches();
    const copied = scanSkills(copies, 'Copied');
    let catalog = [];
    try {
      const saved = JSON.parse(readFileSync(join(copies, 'catalog.json'), 'utf8')).skills;
      if (Array.isArray(saved)) catalog = saved;
    }
    catch { /* Individual copied skill folders can still be discovered. */ }
    const metadata = new Map(catalog.map(skill => [skill.directory, skill]));
    const skills = [
      ...(workspace ? [
        ...projectSkills(workspace, '.agents/skills'),
        ...projectSkills(workspace, 'skills'),
      ] : []),
      ...batches.flatMap(entry => scanSkills(join(imports, entry.name, 'skills'), 'Imported')),
      ...settings.sources.flatMap(source => scanSkills(source.path, source.path)),
      ...copied.map(skill => {
        const entry = metadata.get(basename(dirname(skill.path)));
        return { ...skill, origin: entry?.source, variant: entry?.variant };
      }),
      ...scanSkills(process.env.EVON_USER_SKILLS_DIR || join(homedir(), '.agents', 'skills'), 'User · .agents/skills'),
    ];
    const files = listFiles(batches);
    const byId = new Map(skills.map(skill => [skill.id, skill]));
    for (const skill of scanSkills(bundled, 'Bundled')) {
      if (!byId.has(skill.id)) byId.set(skill.id, skill);
    }
    return { skills: [...byId.values()], files };
  }

  return {
    folder,
    config,
    change,
    files: () => listFiles().map(({ id, name }) => ({ id, name })),
    overview(workspace) {
      const settings = config();
      const { skills, files } = collect(settings, workspace);
      const commands = new Set();
      const entries = skills.map(skill => {
        const key = skillKey(skill.name);
        const command = key && !commands.has(key) ? `/${key}` : '';
        commands.add(key);
        return { ...skill, command, categories: settings.skillCategories?.[skill.id] ?? categoriesFor(skill) };
      });
      return {
        folder, sources: settings.sources, connectors: settings.connectors,
        copies: entries.some(skill => skill.source === 'Copied') ? copies : null,
        skills: entries.sort((a, b) => a.name.localeCompare(b.name)), files,
      };
    },
    categorize(id, values, workspace) {
      if (!/^[0-9a-f]{32}$/.test(id) || !collect(config(), workspace).skills.some(skill => skill.id === id)) {
        throw new HarnessError('This skill is no longer available.', 404);
      }
      if (values !== null && (!Array.isArray(values) || !values.length || values.length > 8 ||
          values.some(category => typeof category !== 'string' || !category.trim() || category.trim().length > 50 || /[\u0000-\u001f,]/.test(category)))) {
        throw new HarnessError('Enter 1 to 8 category names of up to 50 characters each.');
      }
      change(settings => {
        settings.skillCategories ??= {};
        if (values === null) delete settings.skillCategories[id];
        else settings.skillCategories[id] = [...new Map(values.map(label => [label.trim().toLowerCase(), label.trim()])).values()];
      });
    },
    link(path) {
      const directory = realFolder(path);
      if (within(folder, directory)) throw new HarnessError('Choose a separate folder that contains your SKILL.md files.');
      if (!scanSkills(directory, directory).length) throw new HarnessError('No readable SKILL.md was found in this folder.');
      return change(settings => {
        if (settings.sources.some(source => source.path === directory)) throw new HarnessError('This folder is already linked.', 409);
        settings.sources.push({ id: randomUUID(), path: directory });
      });
    },
    upload(payload) {
      if (!Array.isArray(payload) || !payload.length || payload.length > 100) throw new HarnessError('Add between 1 and 100 files at a time.');
      const seen = new Set();
      let bytes = 0;
      const records = payload.map(item => {
        const parts = pathParts(item?.path);
        const key = parts.join('/').toLowerCase();
        if (seen.has(key)) throw new HarnessError('Two files have the same path. Import those files separately.');
        seen.add(key);
        if (typeof item.data !== 'string' || !/^[a-z0-9+/]*={0,2}$/i.test(item.data) || item.data.length % 4) throw new HarnessError('One of the files could not be decoded.');
        const content = Buffer.from(item.data, 'base64');
        bytes += content.length;
        if (content.length > fileImportLimit(parts.at(-1)) || bytes > maxImportBytes) {
          throw new HarnessError('Import up to 24 MB at a time, with up to 12 MB per PDF or Word document and 2 MB per other file.', 413);
        }
        return { parts, content };
      });
      const groups = records.filter(item => item.parts.at(-1).toLowerCase() === 'skill.md').map((item, index) => {
        try {
          if (item.content.length > maxSkillBytes || !decoder.decode(item.content).trim()) throw new Error();
        } catch { throw new HarnessError('Each SKILL.md must contain UTF-8 instructions under 128 KB.'); }
        return { parts: item.parts.slice(0, -1), index };
      }).sort((a, b) => b.parts.length - a.parts.length);
      mkdirSync(imports, { recursive: true });
      const draft = mkdtempSync(join(folder, '.import-'));
      const destination = join(imports, randomUUID());
      const attachmentIds = [];
      try {
        for (const { parts, content } of records) {
          const group = groups.find(entry => entry.parts.every((part, i) => parts[i] === part));
          const name = group ? `${group.index + 1}-${group.parts.at(-1) || 'skill'}` : null;
          const target = group ? join(draft, 'skills', name, ...parts.slice(group.parts.length)) : join(draft, 'files', ...parts);
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, content, { flag: 'wx' });
          // Direct file choices can attach to the chat. Folder imports stay in the library.
          if (!group && parts.length === 1 && canAttach(parts[0], content.length)) attachmentIds.push(keyForPath(join(destination, 'files', parts[0])));
        }
        renameSync(draft, destination);
      } finally { if (within(folder, draft) && basename(draft).startsWith('.import-')) rmSync(draft, { recursive: true, force: true }); }
      return { skills: groups.length, files: records.length, attachmentIds };
    },
    selected(selection, workspace, command) {
      const ids = {};
      for (const [kind, limit] of Object.entries(selectionLimits)) {
        const values = selection?.[kind] ?? [];
        if (!Array.isArray(values) || values.length > limit || values.some(value => typeof value !== 'string' || value.length > 50)) {
          throw new HarnessError(`Choose up to ${limit} ${kind} per chat.`);
        }
        ids[kind] = [...new Set(values)];
      }
      if (!command && !Object.values(ids).some(values => values.length)) return { skills: [], files: [], connectors: [] };
      const settings = config();
      const library = command || ids.skills.length || ids.files.length ? collect(settings, workspace) : { skills: [], files: [] };
      if (command) {
        const skill = library.skills.find(entry => skillKey(entry.name) === command.toLowerCase());
        if (!skill) throw new HarnessError(`Skill /${command} could not be found. Open Harness to view available skills.`);
        ids.skills = [skill.id, ...ids.skills.filter(id => id !== skill.id)];
        if (ids.skills.length > selectionLimits.skills) throw new HarnessError(`Choose up to ${selectionLimits.skills} skills per chat.`);
      }
      const selected = {};
      for (const [kind, catalog] of Object.entries({ ...library, connectors: settings.connectors })) {
        selected[kind] = ids[kind].map(id => {
          const item = catalog.find(entry => entry.id === id);
          if (!item) throw new HarnessError('A selected item is missing. Open Harness and update the chat selection.', 409);
          if (kind === 'skills') return { ...item, ...skillInfo(item.path, readText(item.path, maxSkillBytes), item.source) };
          if (kind === 'connectors') return item;
          if (!item.attachable) throw new HarnessError(`${item.name} is saved locally. Attach a PDF or Word document under 12 MB, or UTF-8 text under 64 KB.`);
          if (item.document) return { name: item.name, path: item.path };
          return { name: item.name, content: readText(item.path) };
        }).filter(item => kind !== 'connectors' || item.enabled !== false);
      }
      if ([...selected.skills.map(skill => skill.body), ...selected.files.map(file => file.content ?? '')].reduce((total, text) => total + text.length, 0) > maxAttachmentCharacters) {
        throw new HarnessError('Select fewer skills or files. Their combined text exceeds 80,000 characters.');
      }
      return selected;
    },
  };
}

export function readSkillFile(skill, path) {
  const root = realFolder(dirname(skill.path));
  const candidate = join(root, ...pathParts(path));
  let canonical;
  try { canonical = realpathSync(candidate); }
  catch { throw new HarnessError('This file does not exist in the selected skill.'); }
  if (!within(root, canonical)) throw new HarnessError('Choose a file inside the selected skill.');
  pathParts(relative(root, canonical));
  return readText(canonical);
}
