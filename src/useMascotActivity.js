import { useEffect, useRef, useState } from 'react';

const idleMs = 180_000;
const typingMs = 1500;

export function useMascotActivity({ draft, running, latest }) {
  const mascot = useRef(null);
  const idleTimer = useRef(null);
  const momentTimer = useRef(null);
  const [asleep, setAsleep] = useState(false);
  const [typing, setTyping] = useState(false);
  const [moment, setMoment] = useState(null);

  function wake() {
    clearTimeout(idleTimer.current);
    setAsleep(false);
    idleTimer.current = setTimeout(() => setAsleep(true), idleMs);
  }

  function flash(state, duration, jump = false) {
    clearTimeout(momentTimer.current);
    setMoment(state);
    wake();
    if (jump) mascot.current?.triggerJump();
    momentTimer.current = setTimeout(() => setMoment(null), duration);
  }

  useEffect(() => {
    flash('lit-up', 1900, true);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return () => {
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
      clearTimeout(idleTimer.current);
      clearTimeout(momentTimer.current);
    };
  }, []);

  useEffect(() => {
    setTyping(Boolean(draft));
    if (!draft) return undefined;
    wake();
    const timer = setTimeout(() => setTyping(false), typingMs);
    return () => clearTimeout(timer);
  }, [draft]);

  const toolRunning = latest?.tools?.some(tool => tool.status === 'running');
  const waitingApproval = latest?.tools?.some(tool => tool.status === 'awaiting approval');
  let state = 'idle';
  if (running) {
    if (toolRunning) state = 'thinking';
    else if (waitingApproval) state = 'listening';
    else state = latest?.status === 'streaming' && latest.text ? 'talking' : 'thinking';
  } else if (typing) state = 'listening';
  else if (asleep) state = 'sleeping';

  return {
    mascot,
    state: moment ?? state,
    introduce() { flash('lit-up', 1900, true); },
    celebrate() { flash('happy', 1350, true); },
    failure() { flash('idle', 700); },
  };
}
