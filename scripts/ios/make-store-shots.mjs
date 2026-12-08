#!/usr/bin/env node
// App Store screenshots (1320x2868): a headline over an app screen, in the
// site look. Input: the PNGs WalkthroughUITests saves on an iPhone Pro Max
// simulator (ios/README.md, PC_SHOT_DIR). Never use the Games list here: it
// shows real opponents' usernames.
// Run: node scripts/ios/make-store-shots.mjs <shot dir>
import { GlobalFonts, createCanvas, loadImage } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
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
const GOLD = '#C49B2A';

const SCENES = [
  ['03-drill-correct', ['Train your', 'own blunders']],
  ['01-today', ['A daily plan', 'from your games']],
  ['61-review-question', ['Brilliant or blunder?', 'You make the call']],
  ['09-insights-blunders', ['See why', 'you blunder']],
  ['41-endgame-playout', ['Rescue the points', 'you dropped']],
  ['10-insights-openings', ['Find where you', 'leave theory']],
];

for (const [i, [name, lines]] of SCENES.entries()) {
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = GOLD;
  ctx.fillRect(0, 0, W, H);
  // Halftone from the top-left corner, fading out.
  ctx.fillStyle = 'rgba(26,26,26,0.16)';
  for (let row = 0, y = 0; y < 1000; y = ++row * 36) {
    for (let x = row % 2 ? 21 : 0; x < W; x += 42) {
      const fade = 1 - Math.hypot(x, y) / 1000;
      if (fade <= 0) continue;
      ctx.beginPath();
      ctx.arc(x, y, 12 * fade, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.font = '118px StoreInter';
  lines.forEach((line, n) => {
    const width = ctx.measureText(line).width;
    if (width > W - 100) throw new Error(`"${line}" is too wide (${Math.round(width)}px)`);
    ctx.fillText(line, W / 2, 230 + n * 140);
  });
  // The whole screen, ink border, hard shadow.
  const h = H - 480 - 110;
  const w = Math.round((h * W) / H);
  const x = (W - w) / 2;
  const y = 480;
  ctx.fillRect(x + 12, y + 12, w + 20, h + 20);
  ctx.fillRect(x - 10, y - 10, w + 20, h + 20);
  ctx.drawImage(await loadImage(join(shots, `${name}.png`)), x, y, w, h);
  // JPEG: App Store Connect refuses images with an alpha channel.
  writeFileSync(join(out, `${i + 1}-${name.replace(/^\d+-/, '')}.jpg`), c.toBuffer('image/jpeg', 92));
}
console.log('wrote', out);
