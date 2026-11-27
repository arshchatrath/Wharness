import { createElement as h } from 'react';
import { normalizeState, restRadius } from './mascot-core.js';

export const mascotViewBox = '10 -12 145 210';
export const mascotInk = '#151515';
export const mascotPaper = '#FCF7F2';
export const hookPath = (radius = restRadius) => `M 60 ${178 - 2 * radius} H 108 A 19.5 ${radius} 0 0 1 108 178 H 37`;

const dot = (cx, cy, r, fill = mascotInk) => h('circle', { cx, cy, r, fill });
const ring = (stroke = mascotInk) => h('circle', { 'data-part': 'circle', cx: 81, cy: 88.5, r: 31.5, stroke, strokeWidth: 11 });
const hook = (stroke = mascotInk, ref) => h('path', {
  'data-part': 'hook', d: hookPath(), stroke, strokeWidth: 9.5, strokeLinecap: 'round', strokeLinejoin: 'round', ref,
});
const line = (d, width = 4.3) => h('path', { d, stroke: mascotInk, strokeWidth: width, strokeLinecap: 'round', strokeLinejoin: 'round' });
const eyes = (x, y) => [dot(x, y, 4.7), dot(x + 22, y, 4.7)];
const smile = line('M 73 95 Q 81 103 89 95');
const oval = (cx, cy, rx, ry) => h('ellipse', { cx, cy, rx, ry, fill: mascotInk });

function face(state) {
  switch (state) {
    case 'original': return null;
    case 'listening': return h('g', null, ...eyes(70, 80), line('M 76 95 H 86'));
    case 'talking': return h('g', null, ...eyes(70, 83), oval(81, 97, 5.2, 6.5));
    case 'thinking': return h('g', null, ...eyes(74, 79), line('M 83 96 H 92'));
    case 'happy': case 'land': return h('g', null,
      line('M 64 86 L 70 80 L 76 86 M 86 86 L 92 80 L 98 86'), line('M 70 93 Q 81 110 92 93'));
    case 'sleeping': return h('g', null,
      line('M 64 83 Q 70 90 76 83 M 86 83 Q 92 90 98 83'), oval(81, 97, 3.5, 4.2));
    case 'crouch': return h('g', null, line('M 64 85 H 75 M 87 85 H 98 M 76 96 H 87'));
    case 'air': return h('g', null, ...eyes(70, 82), oval(81, 97, 4.8, 5.5));
    default: return h('g', null, ...eyes(70, 83), smile);
  }
}

function expression(state) {
  switch (state) {
    case 'listening': return h('g', null, dot(80, 34, 10),
      h('g', { className: 'gnani-ripple' }, line('M 63 27 Q 56 34 63 41 M 97 27 Q 104 34 97 41', 3)),
      h('g', { className: 'gnani-ripple gnani-ripple-outer' }, line('M 54 22 Q 42 34 54 46 M 106 22 Q 118 34 106 46', 3)));
    case 'talking': return h('g', { fill: mascotInk },
      h('rect', { className: 'gnani-bar gnani-bar-left', x: 65, y: 25, width: 7, height: 18, rx: 3.5 }),
      h('rect', { className: 'gnani-bar gnani-bar-center', x: 76.5, y: 18, width: 7, height: 32, rx: 3.5 }),
      h('rect', { className: 'gnani-bar', x: 88, y: 25, width: 7, height: 18, rx: 3.5 }));
    case 'thinking': return h('g', null, dot(71, 42, 3.3), dot(86, 30, 5.7), dot(106, 14, 10));
    case 'happy': return h('path', { className: 'gnani-spark', d: 'M 80 18 Q 83 30 96 34 Q 83 37 80 49 Q 77 37 64 34 Q 77 30 80 18 Z', fill: mascotInk });
    case 'lit-up': return h('g', { className: 'gnani-flame' },
      h('path', { d: 'M 80 48 C 68 48 65 40 69 31 C 72 24 79 20 80 9 C 89 18 94 29 94 36 C 94 43 88 48 80 48 Z', fill: '#F08A24' }),
      h('path', { d: 'M 80 47 C 74 47 73 42 75 37 C 77 33 80 29 80 25 C 86 33 87 36 87 40 C 87 44 84 47 80 47 Z', fill: '#FFD23F' }));
    case 'sleeping': return h('g', { className: 'gnani-zzz' }, line('M 69 28 H 87 L 70 45 H 87', 3.6), line('M 98 12 H 110 L 99 23 H 110', 2.9));
    default: return dot(80, 34, 10);
  }
}

export const mascotAnimationStyles = `
  .gnani-ripple { animation: gnani-ripple 1.4s ease-in-out infinite; }
  .gnani-ripple-outer { animation-delay: .35s; }
  .gnani-bar { transform-box: fill-box; transform-origin: center; animation: gnani-bar .7s ease-in-out infinite alternate; }
  .gnani-bar-center { animation-delay: -.4s; }
  .gnani-bar-left { animation-delay: -.2s; }
  .gnani-spark { transform-box: fill-box; transform-origin: center; animation: gnani-spark 1.6s ease-in-out infinite alternate; }
  .gnani-flame { transform-box: fill-box; transform-origin: center bottom; animation: gnani-flame .9s ease-in-out infinite alternate; }
  .gnani-zzz { animation: gnani-zzz 2s ease-in-out infinite; }
  @keyframes gnani-ripple { 0%, 100% { opacity: .15; } 50% { opacity: 1; } }
  @keyframes gnani-bar { from { transform: scaleY(.35); } to { transform: scaleY(1); } }
  @keyframes gnani-spark { from { transform: scale(.9); } to { transform: scale(1); } }
  @keyframes gnani-flame { from { transform: rotate(-3deg) scale(.92); } to { transform: rotate(3deg) scale(1.08); } }
  @keyframes gnani-zzz { 0%, 100% { transform: translateY(0); } 25% { transform: translateY(-3px); } 75% { transform: translateY(3px); } }
  .gnani-is-paused :is(.gnani-ripple, .gnani-bar, .gnani-spark, .gnani-flame, .gnani-zzz) { animation-play-state: paused; }
  @media (prefers-reduced-motion: reduce) {
    .gnani-ripple, .gnani-bar, .gnani-spark, .gnani-flame, .gnani-zzz { animation: none; }
  }
`;

const standaloneSpring = `
  @media (prefers-reduced-motion: no-preference) {
    @supports (d: path("${hookPath()}")) {
      .gnani-standalone-idle [data-part="hook"] { animation: gnani-standalone-hook 2.6s ease-in-out infinite; }
      .gnani-standalone-idle [data-part="head"] { animation: gnani-standalone-head 2.6s ease-in-out infinite; }
      @keyframes gnani-standalone-hook {
        25% { d: path("${hookPath(20.1)}"); } 75% { d: path("${hookPath(18.9)}"); }
      }
      @keyframes gnani-standalone-head {
        25% { transform: translateY(-1.2px); } 75% { transform: translateY(1.2px); }
      }
    }
  }
`;

export function GnaniIcon() {
  const cream = '#fff4e6';
  return h('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 40 40', fill: 'none' },
    h('title', null, 'Evon Studio'),
    h('rect', { width: 40, height: 40, rx: 7, fill: '#99462d' }),
    h('g', { transform: 'translate(4.5 .7) scale(.192)' },
      ring(cream), dot(80, 34, 10, cream), hook(cream)));
}

export function GnaniMark({ state, faceState, headRef, hookRef, markRef, label, standalone = false }) {
  const name = normalizeState(state);
  return h('svg', {
    xmlns: 'http://www.w3.org/2000/svg', viewBox: mascotViewBox, fill: 'none',
    className: standalone && name === 'idle' ? 'gnani-standalone-idle' : undefined,
    ...(standalone ? { width: 145, height: 210 } : { 'aria-hidden': true, focusable: false }),
    ref: markRef,
  },
  standalone && h('title', null, label || `Gnani mascot, ${name.replace('-', ' ')}`),
  standalone && name !== 'original' && h('style', null, mascotAnimationStyles + (name === 'idle' ? standaloneSpring : '')),
  h('g', { 'data-part': 'head', ref: headRef },
    ring(),
    h('g', { 'data-part': 'face' }, face(faceState || name)),
    h('g', { 'data-part': 'expression' }, expression(name))),
  hook(mascotInk, hookRef));
}
