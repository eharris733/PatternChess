#!/usr/bin/env node
// Renders the iOS app icon (light, dark and tinted 1024px PNGs) and the launch
// screen's mark from the brand mark in src/components/BrandLogo.tsx. The mark is
// the brand kit's: flat gold, no outline, no shadow. Only the knight's path is
// drawn heavier, so it survives at home-screen size.
// Run: node scripts/ios/make-app-icon.mjs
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

/** Length of the knight's path in mark units. */
function arcLength() {
  const at = (t) => [20 * (1 - t) ** 2 + 40 * (1 - t) * t + 60 * t * t, 100 * (1 - t) ** 2 + 100 * (1 - t) * t + 20 * t * t];
  let sum = 0;
  for (let i = 0; i < 500; i++) {
    const [a, b] = [at(i / 500), at((i + 1) / 500)];
    sum += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return sum;
}

/** @param {'light' | 'dark' | 'tinted'} variant */
function render(variant) {
  const ctx = createCanvas(SIZE, SIZE).getContext('2d');
  const tinted = variant === 'tinted';
  // Tinted: greyscale on black, iOS colours the bright parts.
  const bg = tinted ? '#000000' : variant === 'dark' ? INK : PAPER;
  const ink = variant === 'dark' ? PAPER : INK;
  const goldA = tinted ? '#FFFFFF' : GOLD_LIGHT;
  const goldB = tinted ? '#A6A6A6' : GOLD_DARK;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, SIZE, SIZE);

  // The mark is 80 x 120 units; whole pixels per square keep the seams sharp.
  const sq = 256;
  const unit = sq / 40;
  const ox = (SIZE - 2 * sq) / 2;
  const oy = (SIZE - 3 * sq) / 2;
  const squares = [[1, 0, goldA], [1, 1, goldB], [1, 2, goldA], [0, 2, goldB]];
  for (const [x, y, fill] of squares) {
    ctx.fillStyle = fill;
    ctx.fillRect(ox + x * sq, oy + y * sq, sq, sq);
  }
  const p = (x, y) => [ox + x * unit, oy + y * unit];
  // Seams between squares.
  ctx.strokeStyle = tinted ? '#000000' : ink;
  ctx.lineWidth = 2.2 * unit;
  ctx.beginPath();
  for (const [from, to] of [[[40, 40], [80, 40]], [[40, 80], [80, 80]], [[40, 80], [40, 120]]]) {
    ctx.moveTo(...p(...from));
    ctx.lineTo(...p(...to));
  }
  ctx.stroke();

  // The knight's path: dot, dashed arc, dot.
  const path = (color) => {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 4.4 * unit;
    // Six dashes, spaced so the arc clears both dots by the same amount.
    const clear = 10.5;
    const gap = (arcLength() - 2 * clear - 6 * 7) / 5;
    ctx.setLineDash([0, clear * unit, ...Array.from({ length: 6 }, () => [7 * unit, gap * unit]).flat(), 0, 999 * unit]);
    ctx.beginPath();
    ctx.moveTo(...p(20, 100));
    ctx.quadraticCurveTo(...p(20, 50), ...p(60, 20));
    ctx.stroke();
    ctx.setLineDash([]);
    for (const dot of [[20, 100], [60, 20]]) {
      ctx.beginPath();
      ctx.arc(...p(...dot), 7 * unit, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  path(tinted ? '#FFFFFF' : ink);
  if (tinted) {
    // White on the page, black where it crosses a square.
    ctx.save();
    ctx.beginPath();
    for (const [x, y] of squares) ctx.rect(ox + x * sq, oy + y * sq, sq, sq);
    ctx.clip();
    for (const [x, y, fill] of squares) {
      ctx.fillStyle = fill;
      ctx.fillRect(ox + x * sq + 8, oy + y * sq + 8, sq - 16, sq - 16);
    }
    path('#000000');
    ctx.restore();
  }
  return opaquePng(ctx);
}

/** The mark before its path is drawn: SplashView starts from exactly this and adds the rest. */
const launchSvg = (ink) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120"><g transform="translate(20,0)">` +
  `<rect x="40" y="0" width="40" height="40" fill="${GOLD_LIGHT}"/><rect x="40" y="40" width="40" height="40" fill="${GOLD_DARK}"/>` +
  `<rect x="40" y="80" width="40" height="40" fill="${GOLD_LIGHT}"/><rect x="0" y="80" width="40" height="40" fill="${GOLD_DARK}"/>` +
  `<path d="M 0 80 L 80 80 M 40 0 L 40 120 M 40 40 L 80 40" stroke="${ink}" stroke-width="1.5" fill="none"/>` +
  `<circle cx="20" cy="100" r="4" fill="${ink}"/></g></svg>`;

const launch = join(out, '../LaunchMark.imageset');
mkdirSync(launch, { recursive: true });
writeFileSync(join(launch, 'light.svg'), launchSvg(INK));
writeFileSync(join(launch, 'dark.svg'), launchSvg(PAPER));
writeFileSync(
  join(launch, 'Contents.json'),
  JSON.stringify(
    {
      images: [
        { filename: 'light.svg', idiom: 'universal' },
        { appearances: [{ appearance: 'luminosity', value: 'dark' }], filename: 'dark.svg', idiom: 'universal' },
      ],
      info: { author: 'xcode', version: 1 },
    },
    null,
    2,
  ) + '\n',
);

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
