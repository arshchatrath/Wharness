import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createLibrary, readSkillFile } from '../server/harness.js';

test('discovers and applies bundled skills, with local precedence for slash commands', async t => {
  const root = await mkdtemp(join(tmpdir(), 'w-harness-skills-'));
  const env = { EVON_USER_SKILLS_DIR: join(root, 'user'), EVON_HARNESS_DIR: join(root, 'library') };
  const previous = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]));
  Object.assign(process.env, env);
  t.after(async () => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(root, { recursive: true, force: true });
  });

  async function writeSkill(folder, body, description = 'Review a sample file.') {
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'SKILL.md'), `---\nname: sample\ndescription: ${description}\n---\n${body}\n`);
  }

  const bundledFolder = join(root, 'skills', 'collection', 'sample');
  await writeSkill(bundledFolder, 'Bundled instructions');
  await writeFile(join(bundledFolder, 'notes.md'), 'Bundled reference');
  const library = createLibrary(root);
  const [bundled] = library.overview().skills;
  assert.equal(bundled.source, 'Bundled');
  assert.equal(bundled.command, '/sample');
  const [selected] = library.selected(undefined, undefined, 'sample').skills;
  assert.match(selected.body, /Bundled instructions/);
  assert.equal(readSkillFile(selected, 'notes.md'), 'Bundled reference');

  // Scans reuse cached summaries, so an edited SKILL.md must still show its new description.
  await writeSkill(bundledFolder, 'Bundled instructions', 'Review a sample file, then list follow-ups.');
  assert.equal(library.overview().skills[0].description, 'Review a sample file, then list follow-ups.');

  await writeSkill(join(env.EVON_USER_SKILLS_DIR, 'sample'), 'Personal instructions');
  assert.match(library.selected(undefined, undefined, 'sample').skills[0].body, /Personal instructions/);
  assert.match(library.selected({ skills: [bundled.id] }).skills[0].body, /Bundled instructions/);
});
