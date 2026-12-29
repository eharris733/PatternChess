/**
 * Renders every piece of the knight's-journey art (src/lib/armoryArt.ts) on
 * one HTML page of crisp inline SVG, for review before it ships:
 *
 *   node --experimental-strip-types scripts/render-armory-sheet.ts <out.html>
 *
 * Never part of `build`.
 */
import { writeFileSync } from 'node:fs';
import {
  ARMORY_SETS,
  ESTATES,
  KNIGHT_GRID,
  PERK_ITEMS,
  RARITY_COLOR,
  itemIconPixels,
  knightPixels,
  rankBadgePixels,
  spritePixels,
  type Loadout,
  type PixelRun,
} from '../src/lib/armoryArt.ts';
import { RANKS } from '../src/lib/ranks.ts';

const out = process.argv[2];
if (!out) throw new Error('usage: render-armory-sheet.ts <out.html>');

const svg = (runs: PixelRun[], size: number, px: number, extra = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size * px}" height="${size * px}" shape-rendering="crispEdges" ${extra}>${runs
    .map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="1" fill="${r.color}"/>`)
    .join('')}</svg>`;

const SLOTS: Array<[keyof Loadout, string]> = [
  ['helm', 'Helm'],
  ['torso', 'Armour'],
  ['weapon', 'Weapon'],
  ['shield', 'Shield'],
  ['cloak', 'Cloak'],
  ['legs', 'Boots'],
];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const sets = ARMORY_SETS.map((s) => {
  const icons = SLOTS.filter(([slot]) => s.loadout[slot])
    .map(([slot, label]) => {
      const icon = itemIconPixels(s.loadout, slot);
      const px = Math.max(2, Math.floor(56 / icon.size));
      return `<figure class="icon" style="--r:${RARITY_COLOR[s.rarity]}">${svg(icon.runs, icon.size, px)}<figcaption>${label}</figcaption></figure>`;
    })
    .join('');
  return `<article class="set">
    <div class="knight" style="--r:${RARITY_COLOR[s.rarity]}">${svg(knightPixels(s.loadout), KNIGHT_GRID, 8)}</div>
    <h3>${esc(s.name)}</h3>
    <p class="meta"><span class="rarity" style="background:${RARITY_COLOR[s.rarity]}">${s.rarity}</span> from rank ${s.rank}, ${esc(RANKS[s.rank - 1].name)}</p>
    <div class="icons">${icons}</div>
  </article>`;
}).join('');

const dressing = (() => {
  // The Order set going on piece by piece: what a player sees over a few rank-ups.
  const full = ARMORY_SETS.find((s) => s.id === 'order')!.loadout;
  const steps: Array<[string, Loadout]> = [
    ['Start', { ...ARMORY_SETS[0].loadout, weapon: null, banner: 'parchment' }],
    ['+ cloak', { ...ARMORY_SETS[0].loadout, weapon: null, cloak: full.cloak, banner: 'parchment' }],
    ['+ armour', { ...ARMORY_SETS[0].loadout, weapon: null, cloak: full.cloak, torso: full.torso, banner: 'parchment' }],
    ['+ sword', { ...ARMORY_SETS[0].loadout, cloak: full.cloak, torso: full.torso, weapon: full.weapon, banner: 'parchment' }],
    ['+ shield', { ...ARMORY_SETS[0].loadout, cloak: full.cloak, torso: full.torso, weapon: full.weapon, shield: full.shield, banner: 'parchment' }],
    ['Full set', full],
  ];
  return steps.map(([label, l]) => `<figure class="step">${svg(knightPixels(l), KNIGHT_GRID, 5)}<figcaption>${label}</figcaption></figure>`).join('');
})();

const ranks = RANKS.map((r, i) => {
  const b = rankBadgePixels(i + 1);
  return `<figure class="rank">${svg(b.runs, b.size, 5)}<figcaption><b>${i + 1}. ${esc(r.name)}</b><span>${r.positions.toLocaleString('en-US')} positions, ${r.activeDays} days</span></figcaption></figure>`;
}).join('');

const perks = PERK_ITEMS.map((p) => {
  const icon =
    p.slot === 'aura'
      ? { runs: knightPixels({ ...ARMORY_SETS[0].loadout, aura: 'embers', banner: null }), size: KNIGHT_GRID }
      : p.slot === 'helm'
        ? { runs: knightPixels({ ...ARMORY_SETS[0].loadout, ...(p.art as Partial<Loadout>), banner: null }), size: KNIGHT_GRID }
      : itemIconPixels(p.art as Partial<Loadout>, p.slot);
  const px = Math.max(2, Math.floor(64 / icon.size));
  return `<figure class="perk" style="--r:${RARITY_COLOR[p.rarity]}">${svg(icon.runs, icon.size, px)}<figcaption><b>${esc(p.name)}</b><span class="rarity" style="background:${RARITY_COLOR[p.rarity]}">${p.rarity}</span><span>${esc(p.perk)}</span></figcaption></figure>`;
}).join('');

const estates = ESTATES.map((e) => {
  const s = spritePixels(e.sprite, e.palette);
  return `<figure class="estate">${svg(s.runs, s.size, 5)}<figcaption><b>${e.name}</b><span>${e.rent} gold a day</span></figcaption></figure>`;
}).join('');

// A 5×5 Hamlet: the knight on b1, the squares a knight's move away lit.
const map = (() => {
  const prizes: Record<string, string> = {
    c3: 'mill',
    a2: 'helm',
    d2: 'freeze',
    c5: 'crown',
    e4: 'farm',
    b4: 'cloak',
    d4: 'book',
    e1: 'shield',
  };
  const knightAt = [1, 0];
  const reach = new Set(
    [
      [1, 2],
      [2, 1],
      [-1, 2],
      [-2, 1],
      [1, -2],
      [2, -1],
      [-1, -2],
      [-2, -1],
    ]
      .map(([dx, dy]) => [knightAt[0] + dx, knightAt[1] + dy])
      .filter(([x, y]) => x >= 0 && x < 5 && y >= 0 && y < 5)
      .map(([x, y]) => `${x},${y}`),
  );
  const token = svg(knightPixels({ ...ARMORY_SETS[3].loadout, banner: null }), KNIGHT_GRID, 2);
  const mill = spritePixels(ESTATES[0].sprite, ESTATES[0].palette);
  const farm = spritePixels(ESTATES[1].sprite, ESTATES[1].palette);
  const crown = rankBadgePixels(12);
  const helm = itemIconPixels(ARMORY_SETS[1].loadout, 'helm');
  const cloak = itemIconPixels(ARMORY_SETS[2].loadout, 'cloak');
  const shield = itemIconPixels(ARMORY_SETS[3].loadout, 'shield');
  const icon: Record<string, string> = {
    mill: svg(mill.runs, mill.size, 3),
    farm: svg(farm.runs, farm.size, 3),
    crown: svg(crown.runs, crown.size, 3),
    helm: svg(helm.runs, helm.size, 3),
    cloak: svg(cloak.runs, cloak.size, 2),
    shield: svg(shield.runs, shield.size, 3),
    freeze: '<span class="txt">Freeze</span>',
    book: '<span class="txt">Article</span>',
  };
  let cells = '';
  for (let y = 4; y >= 0; y--)
    for (let x = 0; x < 5; x++) {
      const sq = `${'abcde'[x]}${y + 1}`;
      const dark = (x + y) % 2 === 0;
      const lit = reach.has(`${x},${y}`);
      const p = prizes[sq];
      const here = x === knightAt[0] && y === knightAt[1];
      cells += `<div class="sq ${dark ? 'dark' : 'light'} ${lit ? 'lit' : ''} ${p === 'crown' ? 'crownsq' : ''}">${here ? token : p ? icon[p] : ''}${lit ? '<span class="cost">40</span>' : ''}<span class="name">${sq}</span></div>`;
    }
  return `<div class="board">${cells}</div>`;
})();

const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Knight's journey: art review</title>
<meta name="claude:search" content="A review sheet of pixel art for a chess training app's medieval reward system. It shows six full-body 32-pixel knight armour sets with item icons, twelve rank badges, perk items, four estate buildings and a sample 5x5 map where a knight token jumps between squares. Flat paper background with ink-bordered cards, like a game sprite sheet.">
<style>
:root{--ink:#1C1612;--paper:#F4F0E6;--card:#FFFDF8;--gold:#8B6914}
*{box-sizing:border-box}
body{color-scheme:light;margin:0;font:15px/1.45 Inter,system-ui,sans-serif;color:var(--ink);background:var(--paper)}
main{max-width:1180px;margin:0 auto;padding:32px 16px 64px}
.board{max-width:100%;overflow-x:auto}
h1{font-size:28px;margin:0 0 4px}h2{font-size:20px;margin:40px 0 12px}h3{margin:10px 0 2px;font-size:16px}
.lede{margin:0 0 8px}
.grid{display:grid;gap:16px}
.sets{grid-template-columns:repeat(auto-fill,minmax(340px,1fr))}
.set{background:var(--card);border:2px solid var(--ink);box-shadow:4px 4px 0 var(--ink);padding:16px}
.knight{display:flex;justify-content:center;background:#fff;border:2px solid var(--r);padding:8px}
.meta{margin:0 0 10px;font-size:13px}
.rarity{display:inline-block;color:#fff;font:600 11px/1 ui-monospace,monospace;text-transform:uppercase;padding:3px 6px;margin-right:6px}
.icons{display:flex;flex-wrap:wrap;gap:8px}
.icon{margin:0;display:flex;flex-direction:column;align-items:center;gap:4px;width:72px;padding:6px 4px;border:2px solid var(--r);background:#fff}
.icon svg{max-width:64px;max-height:64px}
.icon figcaption{font-size:11px}
.steps{display:flex;flex-wrap:wrap;gap:12px}
.step{margin:0;text-align:center;background:var(--card);border:2px solid var(--ink);padding:8px}
.step figcaption{font-size:12px;margin-top:4px}
.ranks{grid-template-columns:repeat(auto-fill,minmax(170px,1fr))}
.rank,.estate,.perk{margin:0;display:flex;gap:10px;align-items:center;background:var(--card);border:2px solid var(--ink);padding:10px}
.rank figcaption,.estate figcaption,.perk figcaption{display:flex;flex-direction:column;font-size:13px;gap:2px}
.perk{border-color:var(--r)}
.perk .rarity{align-self:flex-start}
.estates{grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}
.perks{grid-template-columns:repeat(auto-fill,minmax(260px,1fr))}
.board{display:grid;grid-template-columns:repeat(5,92px);border:3px solid var(--ink);width:max-content;box-shadow:4px 4px 0 var(--ink)}
.sq{width:92px;height:92px;position:relative;display:flex;align-items:center;justify-content:center}
.sq.light{background:#EAD9B5}.sq.dark{background:#B88A5A}
.sq.lit{outline:3px solid #E4B842;outline-offset:-3px}
.sq.crownsq::after{content:"Baron";position:absolute;top:4px;left:4px;font:700 10px/1 ui-monospace,monospace;background:#E4B842;padding:2px 3px}
.sq .name{position:absolute;bottom:3px;left:5px;font:11px ui-monospace,monospace;opacity:.6}
.sq .cost{position:absolute;top:4px;right:5px;font:700 11px ui-monospace,monospace;background:#FFFDF8;border:1px solid var(--ink);padding:1px 3px}
.sq .txt{font:600 11px ui-monospace,monospace;background:#FFFDF8;border:1px solid var(--ink);padding:3px 4px}
.note{font-size:13px;max-width:720px}
</style></head><body><main>
<h1>Knight's journey: art review</h1>
<p class="lede">Everything here is drawn from <code>src/lib/armoryArt.ts</code>, the same data the app will draw from. Knights are 32×32 pixels and badges, estates and icons 16×16, all scaled up without smoothing.</p>
<h2>Six armour sets</h2>
<p class="note">Each set belongs to a tier of ranks. A rank-up hands you one piece, and the rest come from map squares and the blacksmith. The frame colour shows the rarity.</p>
<div class="grid sets">${sets}</div>
<h2>Getting dressed</h2>
<p class="note">The same knight over a few weeks, putting on the Order of the Board piece by piece.</p>
<div class="steps">${dressing}</div>
<h2>Twelve rank badges</h2>
<p class="note">Bronze for the first three, then iron, steel, gold, obsidian and finally flame-gold. Nobody holds ranks 9 to 12 today.</p>
<div class="grid ranks">${ranks}</div>
<h2>Items with perks</h2>
<div class="grid perks">${perks}</div>
<h2>Estates (rent on days you train)</h2>
<div class="grid estates">${estates}</div>
<h2>The Hamlet map</h2>
<p class="note">Your knight sits on b1. Lit squares are one knight's move away and cost gold to jump to. The crown square on c5 opens for Barons.</p>
${map}
</main></body></html>`;

writeFileSync(out, html);
console.log(`wrote ${out}`);
