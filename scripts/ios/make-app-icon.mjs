#!/usr/bin/env node
// Renders the iOS app icon (light, dark and tinted 1024px PNGs) from the
// brand mark in src/components/BrandLogo.tsx, in the site's comic look: the
// gold squares outlined in ink with a hard offset shadow, the knight's
// dashed trajectory, a halftone corner. Run: node scripts/ios/make-app-icon.mjs
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '../../ios/PatternChess/Resources/Assets.xcassets/AppIcon.appiconset');
mkdirSync(out, { recursive: true });

const SIZE = 1024;
const GOLD_LIGHT = '#C49B2A';
const GOLD_DARK = '#8B6914';
const PAPER = '#F4F4F0';
const INK = '#1A1A1A';

/** An RGB PNG: the App Store refuses an icon with an alpha channel, and canvas always writes one. */
function opaquePng(ctx) {
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  const raw = Buffer.alloc(SIZE * (1 + SIZE * 3));
  for (let y = 0, o = 0; y < SIZE; y++) {
    raw[o++] = 0; // no filter
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      raw[o++] = data[i];
      raw[o++] = data[i + 1];
      raw[o++] = data[i + 2];
    }
  }
  const chunk = (type, body) => {
    const typed = Buffer.concat([Buffer.from(type), body]);
    const head = Buffer.alloc(4);
    head.writeUInt32BE(body.length);
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc32(typed));
    return Buffer.concat([head, typed, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** @param {'light' | 'dark' | 'tinted'} variant */
function render(variant) {
  const c = createCanvas(SIZE, SIZE);
  const ctx = c.getContext('2d');
  const tinted = variant === 'tinted';
  const bg = variant === 'dark' ? INK : PAPER;
  const ink = variant === 'dark' ? PAPER : INK;
  const goldA = tinted ? '#FFFFFF' : GOLD_LIGHT;
  const goldB = tinted ? '#9A9A9A' : GOLD_DARK;

  // Background (the tinted variant is transparent: iOS supplies the tint).
  if (!tinted) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, SIZE, SIZE);
    // Halftone in the top-left corner, fading out.
    ctx.fillStyle = variant === 'dark' ? 'rgba(196,155,42,0.30)' : 'rgba(26,26,26,0.12)';
    const step = 30;
    for (let y = 0; y < SIZE * 0.6; y += step * 0.866) {
      const row = Math.round(y / (step * 0.866));
      for (let x = row % 2 ? step / 2 : 0; x < SIZE * 0.6; x += step) {
        const fade = 1 - Math.hypot(x, y) / (SIZE * 0.6);
        if (fade <= 0) continue;
        ctx.beginPath();
        ctx.arc(x, y, 9 * fade, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // The mark: 120-unit SVG space, centred, ~62% of the icon.
  const unit = (SIZE * 0.62) / 120;
  const ox = (SIZE - 80 * unit) / 2 - 8 * unit; // the mark's squares span x 0..80 (after its translate)
  const oy = (SIZE - 120 * unit) / 2;
  const sq = (x, y) => [ox + x * unit, oy + y * unit, 40 * unit, 40 * unit];
  const squares = [
    [40, 0, goldA],
    [40, 40, goldB],
    [40, 80, goldA],
    [0, 80, goldB],
  ];
  const lw = 3.2 * unit;
  const shadow = 6 * unit;

  // Hard offset shadow under the whole mark.
  if (!tinted) {
    ctx.fillStyle = ink;
    for (const [x, y] of squares) {
      const [rx, ry, w, h] = sq(x, y);
      ctx.fillRect(rx + shadow, ry + shadow, w, h);
    }
  }
  for (const [x, y, fill] of squares) {
    const [rx, ry, w, h] = sq(x, y);
    ctx.fillStyle = fill;
    ctx.fillRect(rx, ry, w, h);
  }
  if (!tinted) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'miter';
    for (const [x, y] of squares) {
      const [rx, ry, w, h] = sq(x, y);
      ctx.strokeRect(rx, ry, w, h);
    }
  }

  // The knight's trajectory: dot, dashed arc, dot.
  const p = (x, y) => [ox + x * unit, oy + y * unit];
  ctx.strokeStyle = tinted ? '#FFFFFF' : ink;
  ctx.fillStyle = tinted ? '#FFFFFF' : ink;
  ctx.lineWidth = 3.4 * unit;
  ctx.setLineDash([5 * unit, 5 * unit]);
  ctx.beginPath();
  ctx.moveTo(...p(20, 100));
  ctx.quadraticCurveTo(...p(20, 50), ...p(60, 20));
  ctx.stroke();
  ctx.setLineDash([]);
  for (const [x, y] of [[20, 100], [60, 20]]) {
    ctx.beginPath();
    ctx.arc(...p(x, y), 6 * unit, 0, Math.PI * 2);
    ctx.fill();
  }
  return tinted ? c.toBuffer('image/png') : opaquePng(ctx);
}

for (const v of ['light', 'dark', 'tinted']) {
  writeFileSync(join(out, `icon-1024-${v}.png`), render(v));
}
writeFileSync(
  join(out, 'Contents.json'),
  JSON.stringify(
    {
      images: [
        { filename: 'icon-1024-light.png', idiom: 'universal', platform: 'ios', size: '1024x1024' },
        {
          appearances: [{ appearance: 'luminosity', value: 'dark' }],
          filename: 'icon-1024-dark.png',
          idiom: 'universal',
          platform: 'ios',
          size: '1024x1024',
        },
        {
          appearances: [{ appearance: 'luminosity', value: 'tinted' }],
          filename: 'icon-1024-tinted.png',
          idiom: 'universal',
          platform: 'ios',
          size: '1024x1024',
        },
      ],
      info: { author: 'xcode', version: 1 },
    },
    null,
    2,
  ) + '\n',
);
console.log('wrote', out);
