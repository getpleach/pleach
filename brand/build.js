'use strict';
// Builds every brand asset from the shapes below: node brand/build.js
// No dependencies: SVG is written as text, PNG is rasterised here (round-capped strokes only).

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const OUT = __dirname;
const COLORS = {
  light: { branch: '#1f5d3a', frame: '#9bb8a6', bg: '#f4f8f5' },
  dark: { branch: '#7cc497', frame: '#3d6650', bg: '#10201a' },
  // One ink: the trellis is the same black, made lighter so the branch stays readable.
  mono: { branch: '#000000', frame: '#000000', frameOpacity: 0.3, bg: '#ffffff' },
};

// The mark, on a 32-unit grid: a trellis of three posts and three wires, and a branch that grows up from the
// ground, is trained along the wires into a P and goes on to the left along the middle wire.
// Branch shapes are listed in growing order (the animation uses it).
const BRANCH = 3.5;
const FRAME = 1.5;
const GRID = [6, 16, 26];
const MARK = [
  ...GRID.map((x) => ({ kind: 'frame', line: [x, 3, x, 29] })),
  ...GRID.map((y) => ({ kind: 'frame', line: [3, y, 29, y] })),
  { kind: 'branch', line: [11, 29, 11, 6] },
  { kind: 'branch', line: [11, 6, 18, 6] },
  { kind: 'branch', arc: [18, 11, 5, -90, 90] },
  { kind: 'branch', line: [18, 16, 3, 16] },
];

// The wordmark "pleach": monoline geometric letters drawn with the branch stroke, baseline at y=0.
function wordmark() {
  const r = 7 - BRANCH / 2;
  const s = BRANCH / 2;
  const shapes = [];
  const line = (x1, y1, x2, y2) => shapes.push({ kind: 'branch', line: [x1, y1, x2, y2] });
  const arc = (cx, from, to) => shapes.push({ kind: 'branch', arc: [cx, -7, r, from, to] });
  let x = 0;
  const letters = {
    p: () => { arc(x + 7, 0, 360); line(x + s, -12.25, x + s, 7); return 14; },
    l: () => { line(x + s, -21, x + s, 0); return BRANCH; },
    e: () => { arc(x + 7, 40, 360); line(x + s, -7, x + 14 - s, -7); return 14; },
    a: () => { arc(x + 7, 0, 360); line(x + 14 - s, -12.25, x + 14 - s, 0); return 14; },
    c: () => { arc(x + 7, 40, 320); return 13; },
    h: () => { line(x + s, -21, x + s, 0); arc(x + 7, 180, 360); line(x + 14 - s, -7, x + 14 - s, 0); return 14; },
  };
  for (const ch of 'pleach') x += letters[ch]() + 3.5;
  return { shapes, width: x - 3.5 };
}

const move = (shapes, dx, dy, k = 1) =>
  shapes.map((sh) => ({
    ...sh,
    line: sh.line && sh.line.map((v, i) => (i % 2 ? v * k + dy : v * k + dx)),
    arc: sh.arc && [sh.arc[0] * k + dx, sh.arc[1] * k + dy, sh.arc[2] * k, sh.arc[3], sh.arc[4]],
    k,
  }));

// ---- SVG ----
const pt = (cx, cy, r, deg) => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)].map((v) => +v.toFixed(3));
function svgShape(sh, cls, extra = '') {
  if (sh.line) {
    const [x1, y1, x2, y2] = sh.line;
    return `<path class="${cls}" d="M${x1} ${y1}L${x2} ${y2}"${extra}/>`;
  }
  const [cx, cy, r, from, to] = sh.arc;
  if (to - from >= 360) return `<circle class="${cls}" cx="${cx}" cy="${cy}" r="${r}"${extra}/>`;
  const [ax, ay] = pt(cx, cy, r, from);
  const [bx, by] = pt(cx, cy, r, to);
  return `<path class="${cls}" d="M${ax} ${ay}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${bx} ${by}"${extra}/>`;
}
function svg(shapes, w, h, style, { extra = () => '', title = 'Pleach' } = {}) {
  const body = shapes.map((sh) => svgShape(sh, sh.kind === 'branch' ? 'b' : 'f', extra(sh))).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 4}" height="${h * 4}" role="img" aria-label="${title}"><title>${title}</title><style>${style}</style><g fill="none" stroke-linecap="round">${body}</g></svg>\n`;
}
const colorStyle = (c) =>
  `.b{stroke:${c.branch};stroke-width:${BRANCH}px}.f{stroke:${c.frame};stroke-width:${FRAME}px${c.frameOpacity ? `;stroke-opacity:${c.frameOpacity}` : ''}}`;
const autoStyle = `${colorStyle(COLORS.light)}@media (prefers-color-scheme:dark){.b{stroke:${COLORS.dark.branch}}.f{stroke:${COLORS.dark.frame}}}`;

// ---- PNG ----
function distance(sh, x, y) {
  if (sh.line) {
    const [x1, y1, x2, y2] = sh.line;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
  }
  const [cx, cy, r, from, to] = sh.arc;
  const deg = (((Math.atan2(y - cy, x - cx) * 180) / Math.PI - from) % 360 + 360) % 360;
  if (deg <= to - from) return Math.abs(Math.hypot(x - cx, y - cy) - r);
  return Math.min(...[from, to].map((d) => Math.hypot(x - pt(cx, cy, r, d)[0], y - pt(cx, cy, r, d)[1])));
}
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function png(shapes, w, h, c) {
  const px = new Float64Array(w * h * 3);
  const bg = rgb(c.bg);
  for (let i = 0; i < w * h; i++) px.set(bg, i * 3);
  for (const sh of shapes) {
    const half = ((sh.kind === 'branch' ? BRANCH : FRAME) * sh.k) / 2;
    const color = rgb(sh.kind === 'branch' ? c.branch : c.frame);
    const pts = sh.line ? [[sh.line[0], sh.line[1]], [sh.line[2], sh.line[3]]] : [[sh.arc[0] - sh.arc[2], sh.arc[1] - sh.arc[2]], [sh.arc[0] + sh.arc[2], sh.arc[1] + sh.arc[2]]];
    const [x0, x1] = [Math.min(pts[0][0], pts[1][0]) - half - 1, Math.max(pts[0][0], pts[1][0]) + half + 1].map(Math.floor);
    const [y0, y1] = [Math.min(pts[0][1], pts[1][1]) - half - 1, Math.max(pts[0][1], pts[1][1]) + half + 1].map(Math.floor);
    for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++)
      for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) {
        const a = Math.max(0, Math.min(1, half - distance(sh, x + 0.5, y + 0.5) + 0.5));
        if (a) for (let k = 0; k < 3; k++) px[(y * w + x) * 3 + k] += (color[k] - px[(y * w + x) * 3 + k]) * a;
      }
  }
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w * 3; x++) raw[y * (w * 3 + 1) + 1 + x] = Math.round(px[y * w * 3 + x]);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// ---- assets ----
const write = (name, data) => fs.writeFileSync(path.join(OUT, name), data);
const word = wordmark();
// Logo: mark, then the wordmark with its x-height centred on the mark.
const logoW = 32 + 10 + word.width;
const logo = [...MARK, ...move(word.shapes, 42, 23)];

for (const [mode, c] of Object.entries(COLORS)) {
  const suffix = mode === 'light' ? '' : `-${mode}`;
  write(`mark${suffix}.svg`, svg(MARK, 32, 32, colorStyle(c)));
  write(`logo${suffix}.svg`, svg(logo, logoW, 32, colorStyle(c)));
}
write('favicon.svg', svg(MARK, 32, 32, autoStyle));
write('favicon-32.png', png(move(MARK, 0, 0), 32, 32, COLORS.light));
write('avatar.png', png(move(MARK, 64, 64, 12), 512, 512, COLORS.light));
// Social preview, 1280x640: the logo at 8x, centred.
write('social.png', png(move(logo, (1280 - logoW * 8) / 2, (640 - 256) / 2, 8), 1280, 640, COLORS.light));

// Animated mark: the trellis is there and the branch grows along it, one shape after the other, at one speed.
// Still when the reader asks for reduced motion.
const SPEED = 30; // units per second
const length = (sh) => (sh.line ? Math.hypot(sh.line[2] - sh.line[0], sh.line[3] - sh.line[1]) : (sh.arc[2] * Math.PI * (sh.arc[4] - sh.arc[3])) / 180);
let start = 0;
const timing = new Map(MARK.filter((sh) => sh.kind === 'branch').map((sh) => {
  const t = [start, length(sh) / SPEED];
  start += t[1];
  return [sh, t];
}));
const grow = `@media (prefers-reduced-motion:no-preference){.b{stroke-dasharray:1 2;stroke-dashoffset:1;animation:g linear both}@keyframes g{from{stroke-dashoffset:1;stroke-opacity:0}1%{stroke-opacity:1}to{stroke-dashoffset:0}}}`;
write('mark-animated.svg', svg(MARK, 32, 32, autoStyle + grow, {
  extra: (sh) => (timing.has(sh) ? ` pathLength="1" style="animation-delay:${timing.get(sh)[0].toFixed(2)}s;animation-duration:${timing.get(sh)[1].toFixed(2)}s"` : ''),
}));
