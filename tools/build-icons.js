// build-icons.js - menyalin ikon Lucide lokal ke sprite inline di index.html.
// Tidak ada CDN. Jalankan dari root: npm run ui:icons
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const ICON_DIR = path.join(ROOT, 'node_modules', 'lucide-static', 'icons');
const INDEX = path.join(ROOT, 'firmware-esp32s3', 'data', 'index.html');
const START = '<!-- ICON_SPRITE_START -->';
const END = '<!-- ICON_SPRITE_END -->';

const ICONS = [
  'cpu',
  'settings',
  'mic',
  'send',
  'bot',
  'layout-grid',
  'mouse-pointer-2',
  'chevrons-up',
  'chevrons-down',
  'x',
  'lock',
  'play',
  'volume-x',
  'volume-2',
  'volume-1',
  'terminal',
  'arrow-right',
  'arrow-left',
  'monitor',
  'triangle-alert',
  'corner-down-left',
  'delete',
  'arrow-up',
  'arrow-down',
  'copy',
  'clipboard-paste',
  'undo-2',
  'save',
  'square-plus',
  'app-window',
  'camera',
  'activity',
];

function innerSvg(name) {
  const file = path.join(ICON_DIR, `${name}.svg`);
  const raw = fs.readFileSync(file, 'utf8');
  const match = raw.match(/<svg\b[^>]*>([\s\S]*?)<\/svg>/i);
  if (!match) {
    throw new Error(`SVG tidak valid: ${file}`);
  }
  return match[1].trim();
}

const symbols = ICONS.map((name) => {
  const body = innerSvg(name);
  return [
    `  <symbol id="i-${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor"`,
    '    stroke-width="2" stroke-linecap="round" stroke-linejoin="round">',
    body.split('\n').map((line) => `    ${line.trim()}`).join('\n'),
    '  </symbol>',
  ].join('\n');
}).join('\n');

const sprite = [
  '<!-- Ikon Lucide (ISC), disalin lokal dari lucide-static. -->',
  `<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">`,
  symbols,
  '</svg>',
].join('\n');

let html = fs.readFileSync(INDEX, 'utf8');
const start = html.indexOf(START);
const end = html.indexOf(END);
if (start === -1 || end === -1 || end < start) {
  throw new Error('Marker ICON_SPRITE_START/END tidak ditemukan di index.html');
}

html = `${html.slice(0, start + START.length)}\n${sprite}\n${html.slice(end)}`;
fs.writeFileSync(INDEX, html, 'utf8');
console.log(`[icons] ${ICONS.length} ikon ditulis ke index.html`);
