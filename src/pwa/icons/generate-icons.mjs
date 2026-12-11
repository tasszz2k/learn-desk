// Renders the ScrollLearn logo (public/logo.svg, the mark in Main.dc.html)
// to the PNG app icons in public/icons/. No dependencies: the mark is three
// bars, one quadratic curve and a dot, so it is drawn with 4x4 supersampling
// and written with node:zlib.
//
// Run from the repo root: node src/pwa/icons/generate-icons.mjs

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const INK = [0x1f, 0x1b, 0x16];
const CLAY = [0xc9, 0x64, 0x42];
// Card color: the header logo tile and the manifest theme color.
const BACKGROUND = [0xfb, 0xf8, 0xf2];

// Logo geometry in its 64x64 viewBox.
const BARS = [
  { x: 14, y: 16, w: 36, h: 3 },
  { x: 14, y: 26, w: 28, h: 3 },
  { x: 14, y: 36, w: 32, h: 3 },
];
const CURVE = { p0: [50, 12], p1: [60, 32], p2: [50, 52], halfWidth: 1.5 };
const DOT = { cx: 50, cy: 46, r: 3 };
// Bounding box of the drawn mark (curve bulge and round caps included), used
// to center it in the icon.
const MARK_BOX = { x0: 14, y0: 10.5, x1: 56.5, y1: 53.5 };

const CURVE_POINTS = (() => {
  const pts = [];
  const N = 96;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = (1 - t) * (1 - t);
    const b = 2 * t * (1 - t);
    const c = t * t;
    pts.push([
      a * CURVE.p0[0] + b * CURVE.p1[0] + c * CURVE.p2[0],
      a * CURVE.p0[1] + b * CURVE.p1[1] + c * CURVE.p2[1],
    ]);
  }
  return pts;
})();

function distToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const qx = ax + t * dx - px;
  const qy = ay + t * dy - py;
  return Math.sqrt(qx * qx + qy * qy);
}

function onCurve(x, y) {
  if (x < 48 || x > 57 || y < 10 || y > 54) return false;
  for (let i = 0; i < CURVE_POINTS.length - 1; i++) {
    if (distToSegment(x, y, CURVE_POINTS[i], CURVE_POINTS[i + 1]) <= CURVE.halfWidth) return true;
  }
  return false;
}

// Color of one point in logo space, painted in SVG order.
function sample(x, y) {
  let color = BACKGROUND;
  for (const b of BARS) {
    if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) color = INK;
  }
  if (onCurve(x, y)) color = CLAY;
  const dx = x - DOT.cx;
  const dy = y - DOT.cy;
  if (dx * dx + dy * dy <= DOT.r * DOT.r) color = CLAY;
  return color;
}

// markFraction: share of the icon edge the mark's box spans. Maskable icons
// use a smaller mark so it stays inside the 80% safe circle.
function render(size, markFraction) {
  const markSize = Math.max(MARK_BOX.x1 - MARK_BOX.x0, MARK_BOX.y1 - MARK_BOX.y0);
  const scale = (size * markFraction) / markSize;
  const cx = (MARK_BOX.x0 + MARK_BOX.x1) / 2;
  const cy = (MARK_BOX.y0 + MARK_BOX.y1) / 2;
  const SS = 4;
  const pixels = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const ix = px + (sx + 0.5) / SS;
          const iy = py + (sy + 0.5) / SS;
          const c = sample(cx + (ix - size / 2) / scale, cy + (iy - size / 2) / scale);
          r += c[0];
          g += c[1];
          b += c[2];
        }
      }
      const n = SS * SS;
      const o = (py * size + px) * 4;
      pixels[o] = Math.round(r / n);
      pixels[o + 1] = Math.round(g / n);
      pixels[o + 2] = Math.round(b / n);
      pixels[o + 3] = 255;
    }
  }
  return pixels;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = resolve(process.cwd(), 'public/icons');
mkdirSync(outDir, { recursive: true });

const ICONS = [
  { file: 'icon-192.png', size: 192, mark: 0.66 },
  { file: 'icon-512.png', size: 512, mark: 0.66 },
  { file: 'icon-maskable-192.png', size: 192, mark: 0.5 },
  { file: 'icon-maskable-512.png', size: 512, mark: 0.5 },
  { file: 'apple-touch-icon.png', size: 180, mark: 0.62 },
];

for (const icon of ICONS) {
  writeFileSync(resolve(outDir, icon.file), encodePng(icon.size, render(icon.size, icon.mark)));
  console.log(`wrote public/icons/${icon.file}`);
}
