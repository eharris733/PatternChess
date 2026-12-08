#!/usr/bin/env node
// App Store screenshots (1320x2868): a headline over an app screen, in the
// brand's colours. Input: the PNGs WalkthroughUITests and GuestOnboardingUITests
// save on an iPhone Pro Max simulator (ios/README.md "Store listing"). Never
// use the Games list here: it shows real opponents' usernames.
// Run: node scripts/ios/make-store-shots.mjs <shot dir>
import { GlobalFonts, createCanvas, loadImage } from '@napi-rs/canvas';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const shots = process.argv[2];
if (!shots) throw new Error('usage: make-store-shots.mjs <shot dir>');
const out = join(root, 'ios/store/screenshots');
mkdirSync(out, { recursive: true });
GlobalFonts.registerFromPath(join(root, 'ios/PatternChess/Resources/Fonts/inter-latin-700-normal.ttf'), 'StoreInter');

const W = 1320;
const H = 2868;
const INK = '#1A1A1A';
const PAPER = '#F4F4F0';
const GOLD = '#C49B2A';

// [shot, headline, background]
const SCENES = [
  ['72-results', ['Find the blunders', 'in your games'], GOLD],
  ['73-guest-solved', ['Fix the moves', 'you got wrong'], INK],
  ['01-today', ['A daily plan from', 'your own games'], GOLD],
  ['61-review-question', ['Brilliant or blunder?', 'You make the call'], INK],
  ['50-play-ladder', ['Play villains who', 'move like people'], GOLD],
  ['09-insights-blunders', ['See why', 'you lose games'], INK],
];

/** Dots fading out from the top-left corner. */
function halftone(ctx, color) {
  ctx.fillStyle = color;
  for (let row = 0, y = 0; y < 1100; y = ++row * 36) {
    for (let x = row % 2 ? 21 : 0; x < W; x += 42) {
      const fade = 1 - Math.hypot(x, y) / 1100;
      if (fade <= 0) continue;
      ctx.beginPath();
      ctx.arc(x, y, 12 * fade, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

for (const old of readdirSync(out)) if (/^\d-.*\.jpg$/.test(old)) rmSync(join(out, old));
for (const [i, [name, lines, bg]] of SCENES.entries()) {
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  const dark = bg === INK;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  halftone(ctx, dark ? 'rgba(196,155,42,0.34)' : 'rgba(26,26,26,0.16)');

  ctx.fillStyle = dark ? PAPER : INK;
  ctx.textAlign = 'center';
  ctx.font = '126px StoreInter';
  lines.forEach((line, n) => {
    const width = ctx.measureText(line).width;
    if (width > W - 90) throw new Error(`"${line}" is too wide (${Math.round(width)}px)`);
    ctx.fillText(line, W / 2, 232 + n * 148);
  });

  // The phone: the whole screen in an ink frame on a hard shadow.
  const frame = 16;
  const y = 490;
  const h = H - y - 92;
  const w = Math.round((h * W) / H);
  const x = Math.round((W - w) / 2);
  const round = (dx, dy, grow, r) => {
    ctx.beginPath();
    ctx.roundRect(x - grow + dx, y - grow + dy, w + 2 * grow, h + 2 * grow, r);
  };
  ctx.fillStyle = dark ? GOLD : INK;
  round(26, 26, frame, 122);
  ctx.fill();
  ctx.fillStyle = dark ? PAPER : INK;
  round(0, 0, frame, 122);
  ctx.fill();
  ctx.save();
  round(0, 0, 0, 108);
  ctx.clip();
  ctx.drawImage(await loadImage(join(shots, `${name}.png`)), x, y, w, h);
  ctx.restore();
  if (dark) {
    // An ink line between the pale frame and the pale screen.
    ctx.strokeStyle = INK;
    ctx.lineWidth = 8;
    round(0, 0, 2, 110);
    ctx.stroke();
  }
  // JPEG: App Store Connect refuses images with an alpha channel.
  writeFileSync(join(out, `${i + 1}-${name.replace(/^\d+-(guest-)?/, '')}.jpg`), c.toBuffer('image/jpeg', 92));
}
console.log('wrote', out);
