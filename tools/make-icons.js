// Rasterize the app icon ("I · Library & ladder" from the icons prototype) to icons/*.png.
// Usage (once): cd tools && npm i --no-save sharp && node make-icons.js
'use strict';
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const OUT = path.join(__dirname, '..', 'icons');
const BG = '#241911';

// Same helpers and values as the prototype (round 2, hand-drawn feel).
const INK = '#2b1d12', GR = 'url(#rough)';
const hl = (x, y, r, s = 1, f = '#5f9466') => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})"><path d="M0 0C-1-1-3-2-4-1C-8 2-5 8 0 11C5 8 8 2 4-1C3-2 1-1 0 0Z" fill="${f}" stroke="${INK}" stroke-width=".7"/><path d="M0 1.5V8.5" stroke="#2f4a37" stroke-width=".5"/></g>`;
const sp = (x, y, w, h, f, t = 0) => `<g transform="rotate(${t} ${x + w / 2} ${y + h})"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.6" fill="${f}" stroke="${INK}" stroke-width="1.1"/><path d="M${x + 1.6} ${y + 3.5}h${w - 3.2}M${x + 1.6} ${y + h - 3.5}h${w - 3.2}" stroke="#d9b066" stroke-width=".9" opacity=".9"/></g>`;
const row = (bottom, list) => list.map(([x, w, h, f, t]) => sp(x, bottom - h, w, h, f, t)).join('');
const grainLayer = `<rect width="108" height="108" filter="url(#grain)" opacity=".22" style="mix-blend-mode:multiply"/>`;

// The rough/grain filter defs, inlined from the prototype's hidden <svg>.
const FILTERS = '<filter id="rough" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.4"/></filter>'
  + '<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter>';

function art(grain) {
  return `<defs>${FILTERS}<radialGradient id="iGlow" cx=".5" cy=".25" r=".7"><stop offset="0" stop-color="#7a5532"/><stop offset="1" stop-color="#1c130d"/></radialGradient></defs>
  <rect width="108" height="108" fill="${BG}"/>
  <g filter="${GR}">
  <path d="M21 108V46a33 33 0 0 1 66 0v62z" fill="#8a5a36" stroke="${INK}" stroke-width="1.4"/>
  <path d="M27.5 108V47a26.5 26.5 0 0 1 53 0v61z" fill="url(#iGlow)" stroke="${INK}" stroke-width="1.1"/>
  ${row(50, [[36, 5, 13, '#8a2f36'], [41.5, 4.5, 15, '#d4a85a'], [46.5, 5.5, 12, '#2f4a37'], [52.5, 4, 14, '#efe2c4'], [57, 5, 11, '#2e3b55', 12]])}
  <path d="M68 47h7l-1 3h-5z" fill="#b5653b" stroke="${INK}" stroke-width=".8"/>${hl(71.5, 47, 170, .5)}${hl(70, 48, 40, .45)}${hl(69, 53, 10, .45)}
  ${row(72, [[30, 5, 15, '#2e3b55'], [35.5, 4.5, 13, '#c9b48a'], [40.5, 6, 16, '#8a2f36'], [47, 4.5, 12, '#4f7d55'], [52, 5, 15, '#d4a85a'], [57.5, 4, 13, '#6a4a8a'], [62, 5.5, 16, '#2f4a37'], [68, 5, 12, '#8a2f36', -14]])}
  ${row(94, [[30, 6, 16, '#d4a85a'], [36.5, 4.5, 13, '#2f4a37'], [41.5, 5, 15, '#efe2c4'], [47, 5, 12, '#8a2f36'], [52.5, 6, 16, '#2e3b55'], [59, 4.5, 14, '#c9b48a'], [64, 5, 13, '#4f7d55'], [69.5, 5, 15, '#8a2f36']])}
  <path d="M27.5 50h53v3h-53zM27.5 72h53v3h-53zM27.5 94h53v3h-53z" fill="#6b4329" stroke="${INK}" stroke-width=".9"/>
  <path d="M62 30L80 106M69 28L87 104" stroke="#c99a4e" stroke-width="2" stroke-linecap="round"/>
  ${[0, 1, 2, 3, 4, 5].map((i) => { const t = .12 + i * .15, x1 = 62 + 18 * t, y1 = 30 + 76 * t, x2 = 69 + 18 * t, y2 = 28 + 76 * t; return `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="#c99a4e" stroke-width="1.6"/>`; }).join('')}
  </g>${grain ? grainLayer : ''}`;
}

// Full-bleed icon (purpose "any").
const fullSvg = (size, grain) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 108 108">${art(grain)}</svg>`;
// Maskable: the art scaled to 80% and centred on the background colour (safe zone).
const maskSvg = (size, grain) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 108 108"><rect width="108" height="108" fill="${BG}"/><g transform="translate(10.8 10.8) scale(.8)">${art(grain)}</g></svg>`;

// Android's small notification picture: only the shape counts, so white on nothing. An open book.
const badgeSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24"><g fill="#fff">'
  + '<path d="M11.3 6.2C9.3 4.7 6.1 4 2.6 4.1c-.6 0-1.1.5-1.1 1.1v12.3c0 .6.5 1.1 1.1 1.1 3.4-.1 6.4.5 8.7 1.9z"/>'
  + '<path d="M12.7 6.2c2-1.5 5.2-2.2 8.7-2.1.6 0 1.1.5 1.1 1.1v12.3c0 .6-.5 1.1-1.1 1.1-3.4-.1-6.4.5-8.7 1.9z"/></g></svg>';

async function main() {
  const grain = !process.argv.includes('--no-grain');
  fs.mkdirSync(OUT, { recursive: true });
  const jobs = [['icon-192.png', fullSvg(192, grain)], ['icon-512.png', fullSvg(512, grain)], ['icon-maskable-512.png', maskSvg(512, grain)], ['badge-96.png', badgeSvg]];
  for (const [name, svg] of jobs) {
    await sharp(Buffer.from(svg), { density: 72 }).png({ compressionLevel: 9 }).toFile(path.join(OUT, name));
    console.log('wrote icons/' + name + (grain ? '' : ' (no grain)'));
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
