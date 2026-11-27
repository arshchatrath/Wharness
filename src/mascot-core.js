export const mascotStates = ['original', 'idle', 'listening', 'talking', 'thinking', 'happy', 'lit-up', 'sleeping'];

export const restRadius = 19.5;
const restTime = 0.8;
const crouchTime = 0.26;
const airTime = 0.7;
const tau = 2 * Math.PI;
const blend = (from, to, p) => from + (to - from) * p;
const easeOut = p => 1 - (1 - p) ** 2;

export function normalizeState(name) {
  const key = name === 'awake' ? 'idle' : String(name).trim().toLowerCase().replace(/\s+/g, '-');
  return mascotStates.includes(key) ? key : 'idle';
}

export function createMascot({ state = 'idle', autoplay = true, reducedMotion = false } = {}) {
  let expression = normalizeState(state);
  let phase = 'rest';
  let elapsed = 0;
  let direction = 1;
  let x = 0;
  let height = 0;
  let angle = 0;
  let radius = restRadius;
  let displacement = 0;
  let velocity = 0;
  let queued = false;
  let paused = false;

  const snapshot = () => ({ expression, phase, x, height, angle, radius, jumping: queued || phase !== 'rest', face: phase === 'rest' ? expression : phase });

  function resetPose() {
    radius = restRadius;
    height = 0;
    angle = 0;
  }

  const controller = {
    autoplay,
    snapshot,
    setState(name) { expression = normalizeState(name); },
    jump() {
      if (reducedMotion || queued || phase !== 'rest') return false;
      queued = true;
      return true;
    },
    triggerJump() { return controller.autoplay && controller.jump(); },
    pause() { paused = true; },
    play() { paused = false; },
    setReducedMotion(reduce) {
      reducedMotion = reduce;
      if (reduce) {
        phase = 'rest';
        elapsed = 0;
        x = 0;
        direction = 1;
        queued = false;
        resetPose();
      }
    },
    step(milliseconds) {
      if (paused || reducedMotion) return snapshot();
      const delta = Math.min(50, Math.max(0, Number(milliseconds) || 0)) / 1000;
      elapsed += delta;

      if (phase === 'rest') {
        radius = controller.autoplay && expression === 'idle' ? restRadius + 0.6 * Math.sin(tau * elapsed / 2.6) : restRadius;
        if (queued && elapsed >= restTime) {
          queued = false;
          phase = 'crouch';
          elapsed = 0;
          radius = restRadius;
        }
      } else if (phase === 'crouch') {
        const progress = easeOut(Math.min(1, elapsed / crouchTime));
        radius = blend(restRadius, 11, progress);
        angle = -3 * direction * progress;
        if (elapsed >= crouchTime) { phase = 'air'; elapsed = 0; }
      } else if (phase === 'air') {
        const p = Math.min(1, elapsed / airTime);
        x = direction > 0 ? p : 1 - p;
        height = 4 * 110 * p * (1 - p);
        radius = p < 0.2 ? blend(11, 23, easeOut(p / 0.2)) : blend(23, restRadius, easeOut((p - 0.2) / 0.8));
        angle = blend(8, -8, p) * direction;
        if (p === 1) {
          phase = 'land';
          elapsed = 0;
          displacement = -8;
          velocity = -40;
          radius = restRadius + displacement;
        }
      } else {
        // Play the spring's simulated time at 1.4× so the landing settles within 0.8 seconds.
        const step = delta * 1.4 / 4;
        for (let i = 0; i < 4; i += 1) {
          velocity += (-420 * displacement - 9 * velocity) * step;
          displacement += velocity * step;
        }
        radius = restRadius + displacement;
        angle = -8 * direction * Math.max(0, 1 - elapsed / 0.18);
        if (Math.abs(displacement) < 0.08 && Math.abs(velocity) < 1) {
          phase = 'rest';
          elapsed = 0;
          direction *= -1;
          resetPose();
        }
      }
      return snapshot();
    },
  };

  return controller;
}
