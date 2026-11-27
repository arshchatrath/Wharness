import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { GnaniMascot, useReducedMotion } from './GnaniMascot';
import { mascotStates } from './mascot-core';
import './mascot-preview.css';

const labels = { 'lit-up': 'lit up' };
const uses = {
  original: 'Static brand use',
  idle: 'Waiting for a message',
  listening: 'Typing or waiting for tool approval',
  talking: 'Streaming a reply',
  thinking: 'Generating or running a tool',
  happy: 'A reply or tool call succeeded',
  'lit-up': 'Starting the app or a new chat',
  sleeping: 'Three minutes of inactivity',
};

function Preview() {
  const mascot = useRef(null);
  const [paused, setPaused] = useState(false);
  const [state, setState] = useState('idle');
  const reduced = useReducedMotion();

  return <div className="preview-shell">
    <header className="preview-header">
      <div><h1>Gnani mascot</h1><p>Eight expressions for Evon Studio.</p></div>
      <a href="/">Back to chat</a>
    </header>
    <section aria-label="Mascot expressions" className="mascot-gallery">
      {mascotStates.map(name => <figure className="mascot-card" key={name}>
        <img src={`/mascot/gnani-${name}.svg`} width="106" height="153" alt={`Gnani mascot, ${labels[name] || name}`} />
        <figcaption>{labels[name] || name}</figcaption>
      </figure>)}
    </section>
    <section className="jump-preview" aria-labelledby="jump-title">
      <div className="jump-head">
        <h2 id="jump-title">Jump demo</h2>
        <div className="jump-controls">
          <label>Expression <select value={state} onChange={event => setState(event.target.value)}>
            {mascotStates.map(name => <option key={name} value={name}>{labels[name] || name}</option>)}
          </select></label>
          <button type="button" disabled={reduced} onClick={() => setPaused(!paused)}>{paused ? 'Play' : 'Pause'}</button>
          <button type="button" disabled={reduced} onClick={() => { setPaused(false); mascot.current?.jump(); }}>Jump once</button>
        </div>
      </div>
      {reduced && <p className="motion-note">Your system’s reduced-motion setting is on.</p>}
      <div className="jump-track"><GnaniMascot ref={mascot} state={state} size={138} travel={540} autoplay paused={paused} /></div>
    </section>
    <section className="mascot-legend" aria-labelledby="legend-title">
      <h2 id="legend-title">Chat events</h2>
      <dl>{mascotStates.map(name => <div key={name}><dt>{labels[name] || name}</dt><dd>{uses[name]}</dd></div>)}</dl>
    </section>
    <footer className="preview-foot"><a href="/mascot/gnani-official-wordmark.svg">Official wordmark</a><a href="/mascot/gnani-official-icon.png">Official icon</a></footer>
  </div>;
}

createRoot(document.getElementById('mascot-preview')).render(<Preview />);
