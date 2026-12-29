/**
 * Builds the knight's-journey review page: a playable Hamlet with its
 * tutorial, previews of the bigger maps, and every item, rank badge and
 * estate, all drawn from the same data the app uses:
 *
 *   node_modules/.bin/jiti scripts/armory-sheet/render.ts <out.html>
 *
 * The page's behaviour lives in client.js and its look in style.css, both
 * inlined here. Never part of `build`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BARE_LOADOUT,
  ESTATES,
  KNIGHT_GRID,
  LAYER_ORDER,
  PRIZE_ICONS,
  RARITY_COLOR,
  itemIconPixels,
  layerPixels,
  rankBadgePixels,
  spritePixels,
  type Loadout,
  type PixelRun,
} from '../../src/lib/armoryArt';
import { ITEMS, PERK_SCALE, SLOT_ART, SLOT_LABEL, SLOTS, loadoutFor, perkLabel } from '../../src/lib/equipment';
import { JOURNEY_MAPS, type Prize } from '../../src/lib/journey';
import { RANKS } from '../../src/lib/ranks';
import { rankPurse } from '../../src/lib/gold';

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2];
if (!out) throw new Error('usage: render.ts <out.html>');

const svg = ({ runs, size }: { runs: PixelRun[]; size: number }) =>
  `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true">${runs.map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="1" fill="${r.color}"/>`).join('')}</svg>`;
const pack = (runs: PixelRun[]) => runs.map((r) => [r.x, r.y, r.w, r.color]);

const SLOT_LAYERS: Record<string, string[]> = {
  helm: ['helm'],
  armour: ['torso'],
  boots: ['legs'],
  weapon: ['weapon'],
  shield: ['shield'],
  cloak: ['cloak'],
  aura: ['auraBack', 'auraFront'],
  banner: ['banner'],
};

const items = ITEMS.map((i) => {
  const l = loadoutFor([i]);
  const layers = Object.fromEntries(SLOT_LAYERS[i.slot].map((layer) => [layer, pack(layerPixels(l, layer as never))]));
  return {
    id: i.id,
    name: i.name,
    slot: i.slot,
    rarity: i.rarity,
    baron: !!i.baron,
    perk: perkLabel(i.perk, i.rarity),
    perkKind: i.perk,
    icon: svg(itemIconPixels(i.art, SLOT_ART[i.slot])),
    layers,
  };
});
const itemsById = new Map(items.map((i) => [i.id, i]));

const bare: Loadout = { ...BARE_LOADOUT, banner: null };
const base = { head: pack(layerPixels(bare, 'head')), torso: pack(layerPixels(bare, 'torso')), legs: pack(layerPixels(bare, 'legs')) };

const estateIcon = Object.fromEntries(ESTATES.map((e) => [e.id, svg(spritePixels(e.sprite, e.palette))]));
const prizeIcon = Object.fromEntries(Object.entries(PRIZE_ICONS).map(([k, v]) => [k, svg(spritePixels(v.sprite, v.palette))]));

const MAP_LOOK: Record<string, { light: string; dark: string; ground: string }> = {
  hamlet: { light: '#D6E4A8', dark: '#A8C474', ground: '#EEF2DA' },
  village: { light: '#EFDDB4', dark: '#CFA866', ground: '#F6EBD2' },
  city: { light: '#DCDFE3', dark: '#A7AEB7', ground: '#ECEEF0' },
  kingdom: { light: '#E9DFC3', dark: '#8A9BC8', ground: '#EEF0F7' },
};

const icons: Record<string, string> = {};
const iconKey = (key: string, markup: string) => {
  icons[key] = markup;
  return key;
};

function prizeView(p: Prize, mapIndex: number) {
  switch (p.type) {
    case 'item': {
      const it = itemsById.get(p.id)!;
      return { type: 'item', itemId: it.id, label: it.name, sub: it.perk, rarity: it.rarity, icon: iconKey('item:' + it.id, it.icon) };
    }
    case 'estate': {
      const e = ESTATES.find((x) => x.id === p.id)!;
      return { type: 'estate', label: e.name, sub: `Pays ${e.rent} gold a day you train`, rent: e.rent, icon: iconKey('estate:' + e.id, estateIcon[e.id]) };
    }
    case 'gold':
      return { type: 'gold', label: `${p.amount} gold`, sub: 'A purse of gold', amount: p.amount, icon: iconKey('gold', prizeIcon.gold) };
    case 'freeze':
      return { type: 'freeze', label: 'Streak freeze', sub: 'Keeps your streak through a missed day', icon: iconKey('freeze', prizeIcon.freeze) };
    case 'hammer':
      return { type: 'hammer', label: "Blacksmith's hammer", sub: 'One free item upgrade', icon: iconKey('hammer', prizeIcon.hammer) };
    case 'book':
      return { type: 'book', label: 'A chapter', sub: 'An article from the library', icon: iconKey('book', prizeIcon.book) };
    case 'gate':
      return { type: 'gate', label: `Gate to the ${JOURNEY_MAPS[mapIndex + 1]?.name ?? 'end'}`, sub: 'Opens the next map', icon: iconKey('gate', prizeIcon.gate) };
  }
}

const maps = JOURNEY_MAPS.map((m, i) => ({
  id: m.id,
  name: m.name,
  size: m.size,
  start: m.start,
  gate: m.gate,
  look: MAP_LOOK[m.id],
  squares: Object.fromEntries(
    Object.values(m.squares).map((s) => [s.sq, { cost: s.cost, crown: s.crown, dist: s.dist, prize: s.sq === m.start ? null : prizeView(s.prize, i) }]),
  ),
}));

const ranks = RANKS.map((r, i) => ({ name: r.name, positions: r.positions, days: r.activeDays, purse: rankPurse(i + 1), badge: svg(rankBadgePixels(i + 1)) }));
const estates = ESTATES.map((e) => ({ name: e.name, rent: e.rent, icon: estateIcon[e.id] }));

const DATA = {
  grid: KNIGHT_GRID,
  order: LAYER_ORDER,
  rarityColor: RARITY_COLOR,
  slots: SLOTS.map((s) => ({ id: s, label: SLOT_LABEL[s] })),
  perkScale: PERK_SCALE,
  items: items.map(({ icon, ...rest }) => ({ ...rest, icon: iconKey('item:' + rest.id, icon) })),
  base,
  maps,
  icons,
  ranks,
  estates,
};

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Knight's journey: playable prototype</title>
<meta name="claude:search" content="A playable prototype of a medieval reward map for a chess training app. A pixel-art knight jumps around a 5x5 board in L-shaped moves, claiming squares that hold armour, weapons, estates and gold, with a guided tutorial that lights up the first jumps. Below it, a catalogue of interchangeable equipment where every item has a perk that grows with rarity, plus rank badges and estates.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=JetBrains+Mono:wght@500;700&display=swap" rel="stylesheet">
<style>${readFileSync(join(here, 'style.css'), 'utf8')}</style></head>
<body>
<header class="top"><div class="wrap">
  <h1>Knight's journey</h1>
  <p>Play the first map as a new player would: the tutorial starts by itself. Every item fits any knight, every item has a perk, and rarer items have bigger perks. Ranks unlock only their title, badge and gold purse.</p>
</div></header>
<main class="wrap">
  <section id="play" aria-label="Playable map">
    <div class="tabs" id="tabs" role="tablist"></div>
    <div class="game">
      <div class="boardwrap" id="boardwrap"><div class="board" id="board"></div><svg class="paths" id="paths" aria-hidden="true"></svg><div class="token" id="token"></div></div>
      <aside class="panel" id="panel">
        <div class="me">
          <div class="portrait" id="portrait"></div>
          <div>
            <div class="gold" id="gold"><span class="coin"></span><b id="goldN">0</b> gold</div>
            <div class="perks" id="perks"></div>
          </div>
        </div>
        <h2 class="label">Your next jumps</h2>
        <ol class="jumps" id="jumps"></ol>
        <div class="sim">
          <button id="train" class="btn">Finish a training session</button>
          <label class="toggle"><input type="checkbox" id="baron"> I'm a Baron</label>
          <button id="restart" class="btn ghost">Start over</button>
        </div>
        <p class="note">For this preview, a training session pays a Regular day's gold (110, or 220 as a Baron).</p>
      </aside>
    </div>
  </section>

  <section>
    <h2>Equipment</h2>
    <p class="lede">One row per slot, common on the left, legendary on the right. Cloaks raise estate rent, boots make jumps cheaper, and the rest raise the gold you earn. Items marked Baron come only from crown squares.</p>
    <div id="catalogue"></div>
  </section>

  <section>
    <h2>Perks grow with rarity</h2>
    <div class="scale" id="scale"></div>
  </section>

  <section>
    <h2>Twelve ranks</h2>
    <p class="lede">A rank unlocks its title and badge and pays a purse of gold. Gear comes from the map, the blacksmith and achievements.</p>
    <div class="ranks" id="ranks"></div>
  </section>

  <section>
    <h2>Estates</h2>
    <p class="lede">Estates pay rent on every day you train, held for up to 7 days.</p>
    <div class="estates" id="estates"></div>
  </section>
</main>
<div class="dialog" id="dialog" hidden><div class="card" role="dialog" aria-modal="true" aria-labelledby="dlgTitle" id="dlgCard"></div></div>
<div class="tour" id="tour" hidden><div class="spot" id="spot"></div><div class="bubble" id="bubble" role="status"></div></div>
<script>const DATA = ${JSON.stringify(DATA)};</script>
<script>${readFileSync(join(here, 'client.js'), 'utf8')}</script>
</body></html>`;

writeFileSync(out, html);
console.log(`wrote ${out} (${Math.round(html.length / 1024)} KB)`);
