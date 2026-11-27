import { mkdir, writeFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mascotStates } from '../src/mascot-core.js';
import { GnaniIcon, GnaniMark } from '../src/mascot-art.js';

const destination = new URL('../public/mascot/', import.meta.url);
await mkdir(destination, { recursive: true });
await Promise.all([
  writeFile(new URL('../evon-icon.svg', destination), `${renderToStaticMarkup(createElement(GnaniIcon))}\n`, 'utf8'),
  ...mascotStates.map(state => writeFile(new URL(`gnani-${state}.svg`, destination),
    `${renderToStaticMarkup(createElement(GnaniMark, { state, standalone: true }))}\n`, 'utf8')),
]);
