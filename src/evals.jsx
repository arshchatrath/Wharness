import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, Plus, Square, Trash2 } from 'lucide-react';
import { requestJSON, streamEvents } from './api';
import { ModelPicker } from './session';
import './evals.css';

const outcomeLabels = { correct: 'Correct', wrong: 'Wrong', blank: 'Blank', format: 'Format mismatch', error: 'Error' };
const reportUrl = name => `/api/evals/reports/${encodeURIComponent(name)}`;

function Summary({ rows }) {
  return <table className="eval-summary">
    <thead><tr><th scope="col">Target</th>{Object.values(outcomeLabels).map(label => <th scope="col" key={label}>{label}</th>)}<th scope="col">By variant</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.target}>
      <th scope="row">{row.target}</th>
      {Object.keys(outcomeLabels).map(outcome => <td key={outcome} data-outcome={row[outcome] ? outcome : undefined}>{row[outcome]}</td>)}
      <td>{Object.entries(row.variants).map(([variant, { correct, total }]) => `${variant} ${correct}/${total}`).join(' · ')}</td>
    </tr>)}</tbody>
  </table>;
}

function Grid({ cases, targets, results }) {
  const cell = (caseId, label) => results.find(result => result.case === caseId && result.target === label);
  return <div className="eval-grid-wrap"><table className="eval-grid">
    <thead><tr><th scope="col">Case</th>{targets.map(target => <th scope="col" key={target.label}>{target.label}</th>)}</tr></thead>
    <tbody>{cases.map(item => <tr key={item.id}>
      <th scope="row"><span>{item.id}</span>{item.variant && <small>{item.variant}</small>}<p dir="auto">{item.prompt}</p></th>
      {targets.map(target => {
        const result = cell(item.id, target.label);
        if (!result) return <td key={target.label} className="eval-pending">Waiting</td>;
        return <td key={target.label} data-outcome={result.outcome}>
          <details>
            <summary><span className="eval-badge">{outcomeLabels[result.outcome]}</span><span className="eval-reply" dir="auto">{result.text || '(no text)'}</span></summary>
            {result.reasons.length > 0 && <p>{result.reasons.join(' ')}</p>}
            {result.text && <pre dir="auto">{result.text}</pre>}
            <p className="eval-meta">{(result.ms / 1000).toFixed(1)} s{result.finishReason ? ` · ${result.finishReason}` : ''}{result.usage?.output != null ? ` · ${result.usage.output} output tokens` : ''}</p>
            {result.requestIds.map(id => <code key={id}>{id}</code>)}
          </details>
        </td>;
      })}
    </tr>)}</tbody>
  </table></div>;
}

export function EvalsPanel({ providers, session }) {
  const [catalog, setCatalog] = useState(null);
  const [suite, setSuite] = useState('');
  const [targets, setTargets] = useState([{ providerId: session.providerId, model: session.model }]);
  const [run, setRun] = useState(null);
  const [problem, setProblem] = useState('');
  const controller = useRef(null);

  const load = () => requestJSON('/evals').then(data => {
    setCatalog(data);
    setSuite(current => current || data.suites[0]?.file || '');
  }).catch(error => setProblem(error.message));
  useEffect(() => {
    load();
    return () => controller.current?.abort();
  }, []);

  const resolved = targets.map(target => ({ ...target, model: target.model || providers.find(item => item.id === target.providerId)?.model || '' }));
  const chosen = catalog?.suites.find(item => item.file === suite);
  const requests = (chosen?.cases ?? 0) * targets.length;
  const usesGnani = resolved.some(target => target.providerId === 'gnani');
  const running = run?.state === 'running';

  async function start(event) {
    event.preventDefault();
    setProblem('');
    controller.current = new AbortController();
    setRun({ state: 'running', cases: [], targets: [], results: [], summary: null, saved: '' });
    try {
      await streamEvents('/evals/run', { suite, targets: resolved }, controller.current, data => {
        if (data.type === 'start') setRun(current => ({ ...current, cases: data.cases, targets: data.targets }));
        if (data.type === 'case') setRun(current => ({ ...current, results: [...current.results, data.result] }));
        if (data.type === 'done') setRun(current => ({ ...current, summary: data.summary }));
        if (data.type === 'saved') setRun(current => ({ ...current, saved: data.name }));
        if (data.type === 'error') setProblem(data.message);
      });
      setRun(current => ({ ...current, state: 'done' }));
      load();
    } catch (error) {
      setRun(current => current && { ...current, state: 'stopped' });
      if (!controller.current.signal.aborted) setProblem(error.message);
    }
  }

  if (!catalog) return <p className="session-feedback">{problem || 'Loading suites…'}</p>;
  return <div className="evals-panel">
    <form className="settings-form" onSubmit={start}>
      <p className="dialog-note">Run the same prompts against up to four models with the same settings. Each reply is marked correct, wrong, blank, format mismatch, or error. Add suites as JSON files in the project’s <code>evals</code> folder, or use <code>npm run eval</code> from a terminal.</p>
      <label>Suite<select value={suite} disabled={running} onChange={event => setSuite(event.target.value)}>
        {catalog.suites.map(item => <option key={item.file} value={item.file}>{item.name} ({item.cases} cases)</option>)}
      </select></label>
      {chosen?.description && <p className="session-feedback">{chosen.description}</p>}
      <fieldset className="eval-targets" disabled={running}>
        <legend>Targets</legend>
        {targets.map((target, index) => <div className="eval-target" key={index}>
          <ModelPicker value={target} providers={providers} idLabel={`Target ${index + 1}`} onChange={next => setTargets(current => current.map((item, position) => position === index ? { ...item, ...next } : item))} />
          {targets.length > 1 && <button type="button" className="icon-button" aria-label={`Remove target ${index + 1}`} onClick={() => setTargets(current => current.filter((_, position) => position !== index))}><Trash2 size={16} /></button>}
        </div>)}
        {targets.length < 4 && <button type="button" className="quiet-button" onClick={() => setTargets(current => [...current, { providerId: session.providerId }])}><Plus size={15} /> Add target</button>}
      </fieldset>
      <p className="eval-cost" role="status">This sends {requests} {requests === 1 ? 'request' : 'requests'}, one at a time.{usesGnani ? ' Gnani requests use your key’s quota.' : ''}</p>
      {problem && <p className="reply-notice" role="alert">{problem}</p>}
      <div className="dialog-actions">
        {running ? <button type="button" className="quiet-button" onClick={() => controller.current.abort()}><Square size={14} /> Stop</button>
          : <button className="btn filled" type="submit" disabled={!suite || !resolved.every(target => target.providerId && target.model)}>Run {requests} {requests === 1 ? 'request' : 'requests'}</button>}
      </div>
    </form>
    {run && <section className="eval-results" aria-live="polite">
      <div className="eval-results-head">
        <h3>{running ? `Running ${run.results.length} of ${run.cases.length * run.targets.length}` : run.state === 'stopped' ? 'Stopped' : 'Results'}</h3>
        {run.saved && <a className="quiet-button" href={reportUrl(run.saved)} download><ArrowDownToLine size={15} /> Export results</a>}
      </div>
      {run.summary && <Summary rows={run.summary} />}
      <Grid cases={run.cases} targets={run.targets} results={run.results} />
    </section>}
    {!run && catalog.reports.length > 0 && <section className="eval-history">
      <h3>Recent runs</h3>
      <ul>{catalog.reports.map(report => <li key={report.name}>
        <span>{new Date(report.started).toLocaleString()} · {report.suite} · {report.summary.map(row => `${row.target}: ${row.correct}/${row.total}`).join(', ')}</span>
        <a href={reportUrl(report.name)} download>Export</a>
      </li>)}</ul>
    </section>}
  </div>;
}
