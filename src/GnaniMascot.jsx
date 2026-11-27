import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { createMascot, normalizeState } from './mascot-core';
import { GnaniMark, hookPath, mascotAnimationStyles } from './mascot-art';
import './mascot.css';

export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = event => setReduced(event.matches);
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);
  return reduced;
}

export const GnaniMascot = forwardRef(function GnaniMascot({ state = 'idle', size = 120, travel = 90, autoplay = false, paused = false, compact = false }, ref) {
  const reduced = useReducedMotion();
  const [manualPause, setManualPause] = useState(false);
  const [localState, setLocalState] = useState(null);
  const name = normalizeState(localState ?? state);
  const stopped = paused || manualPause || reduced;
  const [phaseFace, setPhaseFace] = useState(null);
  const core = useRef(null);
  const stage = useRef(null);
  const rig = useRef(null);
  const head = useRef(null);
  const hook = useRef(null);
  const ground = useRef(null);
  const start = useRef(() => {});
  if (!core.current) core.current = createMascot({ state: name, autoplay, reducedMotion: reduced });

  useImperativeHandle(ref, () => ({
    setState: setLocalState,
    jump() { if (core.current.jump()) start.current(); },
    triggerJump() { if (core.current.triggerJump()) start.current(); },
    pause() { setManualPause(true); },
    play() { setManualPause(false); },
  }), []);

  useLayoutEffect(() => {
    const controller = core.current;
    const element = stage.current;
    controller.setState(name);
    controller.setReducedMotion(reduced);
    controller.autoplay = autoplay;
    if (stopped) controller.pause();
    else controller.play();
    let width = element.clientWidth;
    let raf = 0;
    let last = null;
    let displayedFace = null;
    const scale = size / 210;

    function paint(pose) {
      const left = pose.x * Math.max(0, width - size * 145 / 210);
      const top = -pose.height * scale;
      const clearance = Math.min(1, pose.height / 110);
      rig.current.style.transform = `translate3d(${left}px, ${top}px, 0) rotate(${pose.angle}deg)`;
      head.current.setAttribute('transform', `translate(0 ${39 - 2 * pose.radius})`);
      hook.current.setAttribute('d', hookPath(pose.radius));
      ground.current.style.transform = `translateX(${left}px) scaleX(${1 - clearance * 0.5})`;
      ground.current.style.opacity = String(0.12 - clearance * 0.095);
      element.dataset.phase = pose.phase;
      const face = pose.phase === 'rest' ? null : pose.face;
      if (face !== displayedFace) {
        displayedFace = face;
        setPhaseFace(face);
      }
    }

    function tick(timestamp) {
      raf = 0;
      const pose = controller.step(last == null ? 0 : timestamp - last);
      last = timestamp;
      paint(pose);
      if (pose.jumping || (autoplay && name === 'idle')) raf = requestAnimationFrame(tick);
    }

    start.current = () => {
      if (raf || stopped) return;
      last = null;
      raf = requestAnimationFrame(tick);
    };
    const observer = new ResizeObserver(() => { width = element.clientWidth; paint(controller.snapshot()); });
    observer.observe(element);
    const initial = controller.snapshot();
    paint(initial);
    setPhaseFace(initial.phase === 'rest' ? null : initial.face);
    if (initial.jumping || (autoplay && name === 'idle')) start.current();

    return () => {
      if (raf) cancelAnimationFrame(raf);
      observer.disconnect();
      start.current = () => {};
    };
  }, [name, size, autoplay, reduced, stopped]);

  const width = size * 145 / 210;
  return <div className={`gnani-stage${stopped ? ' gnani-is-paused' : ''}`} ref={stage} data-state={name}
    role="img" aria-label={`Gnani mascot, ${name.replace('-', ' ')}`}
    style={{ '--gnani-mark-height': `${size}px`, '--gnani-mark-width': `${width}px`, '--gnani-stage-width': `${width + travel}px`, '--gnani-stage-height': `${compact ? size : size * (1 + 110 / 210) + 6}px` }}>
    <style>{mascotAnimationStyles}</style>
    <span className="gnani-ground" ref={ground} aria-hidden="true" />
    <div className="gnani-rig" ref={rig}>
      <GnaniMark state={name} faceState={phaseFace} headRef={head} hookRef={hook} />
    </div>
  </div>;
});
