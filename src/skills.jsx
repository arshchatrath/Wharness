import { useState } from 'react';
import { Pencil } from 'lucide-react';

const commonWords = new Set('about add build change could create from good have help into just look make need please show some take than that their them then there these this those use using want when where which will with would your'.split(' '));

function words(text) {
  return new Set((text.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? [])
    .filter(word => !commonWords.has(word))
    .map(word => word.length > 4 ? word.replace(/(?:ing|ed|s)$/, '') : word));
}

function genreScore(skill, promptWords) {
  const matches = text => [...words(text)].filter(word => promptWords.has(word)).length;
  return matches(skill.name) * 5 + matches(skill.description) + matches(skill.categories.join(' ')) * 0.5;
}

function SkillDescription({ skill, label }) {
  const [expanded, setExpanded] = useState(false);
  const description = skill.description;
  if (!description) return null;
  const hasMore = description.length > 110;
  const preview = description.slice(0, 110);
  const wordEnd = preview.lastIndexOf(' ');
  const excerpt = wordEnd > 75 ? preview.slice(0, wordEnd) : preview;
  const id = `skill-description-${skill.id}`;
  return <>
    <small id={id} className="skill-description">{expanded || !hasMore ? description : `${excerpt.trimEnd()}…`}</small>
    {hasMore && <button type="button" className="skill-description-toggle" aria-expanded={expanded} aria-controls={id}
      aria-label={`Read ${expanded ? 'less' : 'more'} about ${label}`} onClick={() => setExpanded(value => !value)}>
      {expanded ? 'Read less' : 'Read more'}
    </button>}
  </>;
}

export function SkillTable({ items, prompt, promptSkills, chatSkills, onPromptToggle, onChatToggle, onCategorize, busy, limit }) {
  const [scope, setScope] = useState('prompt');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [suggestedOnly, setSuggestedOnly] = useState(false);
  const [editing, setEditing] = useState(null);
  const [editValue, setEditValue] = useState('');
  const promptIds = promptSkills.map(skill => skill.id);
  const allSelected = new Set([...promptIds, ...chatSkills]);
  const selected = scope === 'prompt' ? promptIds : chatSkills;
  const other = scope === 'prompt' ? chatSkills : promptIds;
  const categories = [...new Set(items.flatMap(skill => skill.categories))].sort((a, b) => a.localeCompare(b));
  const search = query.trim().toLowerCase();
  const promptWords = words(prompt);
  const suggestions = items.map(skill => ({ id: skill.id, score: genreScore(skill, promptWords) }))
    .filter(item => item.score > 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
  const rank = new Map(suggestions.map(({ id }, index) => [id, index]));
  const results = items.filter(skill => (!category || skill.categories.includes(category)) &&
    (!search || [skill.name, skill.command, skill.description, skill.origin, ...skill.categories]
      .some(value => value?.toLowerCase().includes(search))) &&
    (!suggestedOnly || rank.has(skill.id)));
  if (suggestedOnly) results.sort((a, b) => rank.get(a.id) - rank.get(b.id));

  async function saveCategories(skill, reset = false) {
    const values = reset ? null : editValue.split(',').map(category => category.trim()).filter(Boolean);
    if (await onCategorize(skill, values)) setEditing(null);
  }

  return <section className="skill-library" aria-label="Skill library">
    <div className="skill-toolbar">
      <fieldset className="skill-scope">
        <legend className="sr-only">Apply selected skills to</legend>
        <label><input type="radio" name="skill-scope" value="prompt" checked={scope === 'prompt'} onChange={() => setScope('prompt')} /> Next prompt <span>{promptIds.length}</span></label>
        <label><input type="radio" name="skill-scope" value="chat" checked={scope === 'chat'} onChange={() => setScope('chat')} /> This chat <span>{chatSkills.length}</span></label>
      </fieldset>
      <span className="skill-count" aria-live="polite">{results.length === items.length ? `${items.length} skills` : `${results.length} of ${items.length} skills`}</span>
    </div>
    <div className="skill-filters">
      <input type="search" aria-label="Search skills" placeholder="Search skills…" value={query} onChange={event => setQuery(event.target.value)} />
      <select aria-label="Filter by category" value={category} onChange={event => setCategory(event.target.value)}>
        <option value="">All categories</option>
        {categories.map(label => <option key={label}>{label}</option>)}
      </select>
      {prompt.trim() && <button type="button" className="quiet-button skill-suggest" aria-pressed={suggestedOnly} onClick={() => setSuggestedOnly(!suggestedOnly)}>Suggested for prompt{suggestions.length ? ` (${suggestions.length})` : ''}</button>}
    </div>
    <p className="skill-scope-note">{scope === 'prompt' ? 'Checked skills apply to the next prompt you send.' : 'Checked skills apply to future prompts in this chat.'}</p>
    <div className="skill-table-wrap" tabIndex={0} role="region" aria-label="Skills and categories">
      <table className="skill-table">
        <caption className="sr-only">Skill selection, categories, and sources</caption>
        <thead><tr><th scope="col">Use</th><th scope="col">Skill</th><th scope="col">Categories</th><th scope="col" className="skill-table-origin">Source</th></tr></thead>
        <tbody>
          {results.map(skill => {
            const checked = selected.includes(skill.id);
            const label = skill.variant ? `${skill.name} · ${skill.variant}` : skill.name;
            const namedSource = ['Imported', 'Copied', 'Bundled'].includes(skill.source) || skill.source.includes(' · ');
            const source = skill.origin || (namedSource ? skill.source : 'Linked folder');
            return <tr key={skill.id} data-selected={checked || undefined}>
              <td><input aria-label={`Use ${label}`} type="checkbox" checked={checked}
                disabled={busy || (!checked && !allSelected.has(skill.id) && allSelected.size >= limit)}
                onChange={event => scope === 'prompt' ? onPromptToggle(skill, event.target.checked) : onChatToggle(skill.id, event.target.checked)} /></td>
              <th scope="row">
                <strong dir="auto">{label}</strong>
                {skill.command && <code>{skill.command}</code>}
                <SkillDescription skill={skill} label={label} />
                <small className="skill-origin-mobile">{source}</small>
                {other.includes(skill.id) && <small className="skill-other-scope">{scope === 'prompt' ? 'Already enabled for this chat' : 'Selected for the next prompt'}</small>}
              </th>
              <td>
                {editing === skill.id
                  ? <form className="skill-category-edit" onSubmit={event => { event.preventDefault(); saveCategories(skill); }}>
                    <label className="sr-only" htmlFor={`categories-${skill.id}`}>Categories for {label}, separated by commas</label>
                    <input id={`categories-${skill.id}`} autoFocus required value={editValue} onChange={event => setEditValue(event.target.value)} placeholder="Separate categories with commas" />
                    <div><button className="quiet-button" type="submit" disabled={busy}>Save</button>
                      <button className="quiet-button" type="button" onClick={() => setEditing(null)}>Cancel</button>
                      <button className="quiet-button" type="button" disabled={busy} onClick={() => saveCategories(skill, true)}>Reset</button></div>
                  </form>
                  : <div className="skill-categories">
                    {skill.categories.map(label => <button className="skill-chip" key={label} title={`Filter by ${label}`} type="button" onClick={() => setCategory(category === label ? '' : label)}>{label}</button>)}
                    <button className="icon-button skill-category-pencil" type="button" aria-label={`Edit categories for ${label}`} title="Edit categories"
                      onClick={() => { setEditing(skill.id); setEditValue(skill.categories.join(', ')); }}><Pencil size={14} /></button>
                  </div>}
              </td>
              <td className="skill-table-origin" title={skill.path}>{source}</td>
            </tr>;
          })}
          {!results.length && <tr><td colSpan={4} className="skill-empty">{items.length ? 'No skills match these filters.' : 'Import or link a skill to add it here.'}</td></tr>}
        </tbody>
      </table>
    </div>
  </section>;
}
