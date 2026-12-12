// Renders the Checkham City rage shorts (videos.ts) to 1080×1920 MP4s with
// @napi-rs/canvas + ffmpeg: loud meme edits (zoom cuts, impact frames, shakes,
// comic bubbles, sound-effect words) over the villain portraits from
// src/components/bots/BotPortrait.tsx.
//
//   node scripts/social/rage/portraits.mjs marketing/social/out/rage/portraits
//   node scripts/social/rage/render.ts [--only 1-free-pawn] [--sheet]
//
// With no --only it renders the current batch (week2.ts); --only matches any
// video by id prefix, the first eight included.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Canvas, GlobalFonts, loadImage, type Image, type SKRSContext2D } from '@napi-rs/canvas';
import { Chess, type Square } from 'chess.js';
import { renderSoundtrack, type BeatSection, type SfxCue, type SfxKind } from './sfx.ts';
import { VIDEOS, type At, type Ev, type Expr, type Video, type Who } from './videos.ts';
import { WEEK2 } from './week2.ts';

const ROOT = join(import.meta.dirname, '../../..');
const OUT = join(ROOT, 'marketing/social/out/rage');
const W = 1080;
const H = 1920;
const FPS = 30;
const INK = '#141414';
const PAPER = '#F4F4F0';
const GOLD = '#F2C230';
const RED = '#E0241B';
const HERO_BLUE = '#1E3A8A';
const LIGHT = '#f0d9b5';
const DARK = '#b58863';
const GREEN = '#2FBF4A';
/** Seconds a piece takes to cross the board in a week-2 video (week 1: 0.16). */
const MOVE_SLIDE = 0.42;

// --- assets --------------------------------------------------------------------

function registerFonts(): void {
  const fs = (pkg: string) => join(ROOT, 'node_modules/@fontsource', pkg, 'files');
  for (const w of [400, 600, 700, 800]) GlobalFonts.registerFromPath(join(fs('inter'), `inter-latin-${w}-normal.woff`), 'Inter');
  GlobalFonts.registerFromPath(join(fs('jetbrains-mono'), 'jetbrains-mono-latin-700-normal.woff'), 'Mono');
  GlobalFonts.registerFromPath(join(import.meta.dirname, 'fonts/bangers-latin-400-normal.woff'), 'Bangers');
  GlobalFonts.registerFromPath(join(import.meta.dirname, 'fonts/anton-latin-400-normal.woff'), 'Anton');
}

const ROLE: Record<string, string> = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };
async function loadPieces(): Promise<Record<string, Image>> {
  const css = readFileSync(join(ROOT, 'node_modules/chessground/assets/chessground.cburnett.css'), 'utf8');
  const re = /piece\.(\w+)\.(white|black)\s*\{\s*background-image:\s*url\('data:image\/svg\+xml;base64,([^']+)'\)/g;
  const out: Record<string, Image> = {};
  for (const m of css.matchAll(re)) out[`${m[2] === 'white' ? 'w' : 'b'}${ROLE[m[1]]}`] = await loadImage(Buffer.from(m[3], 'base64'));
  return out;
}

async function loadPortraits(ids: string[]): Promise<Record<string, Image>> {
  const out: Record<string, Image> = {};
  for (const id of ids) for (const e of ['neutral', 'smug', 'shocked']) {
    out[`${id}-${e}`] = await loadImage(readFileSync(join(OUT, 'portraits', `${id}-${e}.svg`)));
  }
  return out;
}

// --- easing / helpers ----------------------------------------------------------

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const easeOut = (k: number) => 1 - (1 - k) ** 3;
function backOut(k: number): number {
  const c1 = 2.2, c3 = c1 + 1;
  return 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2;
}
/** Pop-in scale: overshoots then settles. */
const pop = (age: number, dur = 0.18) => (age < 0 ? 0 : age >= dur ? 1 : backOut(age / dur));
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

// --- game state ----------------------------------------------------------------

interface Ply { t: number; from: string; to: string; fenBefore: string; fenAfter: string; capture: boolean; check: boolean; set?: boolean }

function buildPlies(v: Video): Ply[] {
  const c = v.startFen ? new Chess(v.startFen) : new Chess();
  const out: Ply[] = [];
  for (const e of v.events.filter((e) => e.k === 'move' || e.k === 'set').sort((a, b) => a.t - b.t)) {
    if (e.k === 'set') {
      c.load(e.fen);
      out.push({ t: e.t, from: '', to: '', fenBefore: e.fen, fenAfter: e.fen, capture: false, check: c.inCheck(), set: true });
      continue;
    }
    const before = c.fen();
    const m = c.move((e as Extract<Ev, { k: 'move' }>).san);
    out.push({ t: e.t, from: m.from, to: m.to, fenBefore: before, fenAfter: c.fen(), capture: !!m.captured, check: c.inCheck() });
  }
  return out;
}

// --- layout --------------------------------------------------------------------

interface Layout { bx: number; by: number; bs: number }
const BOARD_LAYOUT: Layout = { bx: 140, by: 485, bs: 800 };
const CHAT_LAYOUT: Layout = { bx: 230, by: 300, bs: 620 };

function squareRect(sq: string, L: Layout, white: boolean): [number, number, number] {
  const u = L.bs / 8;
  const f = sq.charCodeAt(0) - 97;
  const r = Number(sq[1]) - 1;
  return [L.bx + (white ? f : 7 - f) * u, L.by + (white ? 7 - r : r) * u, u];
}

function atXY(at: At, L: Layout, white: boolean): [number, number] {
  if (Array.isArray(at)) return at;
  const [x, y, u] = squareRect(at, L, white);
  return [x + u / 2, y + u / 2];
}

// --- text ----------------------------------------------------------------------

/** Wraps words (keeping *highlight* marks) to `maxW`. */
function wrap(ctx: SKRSContext2D, text: string, maxW: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const probe = line ? `${line} ${w}` : w;
    if (ctx.measureText(probe.replaceAll('*', '')).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = probe;
  }
  if (line) lines.push(line);
  return lines;
}

/** Centered meme caption: white fill, thick ink stroke, *words* in gold. */
function memeText(ctx: SKRSContext2D, text: string, cx: number, cy: number, size: number, maxW: number, opts: { font?: string; fill?: string; hi?: string; lw?: number } = {}): void {
  const font = opts.font ?? 'Anton';
  ctx.font = `${size}px ${font}`;
  const lines = wrap(ctx, text, maxW);
  const lh = size * 1.08;
  let y = cy - ((lines.length - 1) * lh) / 2;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  let hiOpen = false;
  for (const line of lines) {
    const segs: { s: string; hi: boolean }[] = [];
    for (const tok of line.split(/(\*)/)) {
      if (tok === '*') hiOpen = !hiOpen;
      else if (tok) segs.push({ s: tok, hi: hiOpen });
    }
    const total = segs.reduce((a, s) => a + ctx.measureText(s.s).width, 0);
    let x = cx - total / 2;
    for (const s of segs) {
      ctx.lineWidth = opts.lw ?? size * 0.16;
      ctx.strokeStyle = INK;
      ctx.strokeText(s.s, x, y);
      ctx.fillStyle = s.hi ? (opts.hi ?? GOLD) : (opts.fill ?? '#FFFFFF');
      ctx.fillText(s.s, x, y);
      x += ctx.measureText(s.s).width;
    }
    y += lh;
  }
}

function roundRect(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// --- backgrounds ---------------------------------------------------------------

function sunburst(ctx: SKRSContext2D, cx: number, cy: number, a: string, b: string, spin: number, rays = 18): void {
  ctx.fillStyle = a;
  ctx.fillRect(-200, -200, W + 400, H + 400);
  ctx.fillStyle = b;
  const R = 2600;
  for (let i = 0; i < rays; i++) {
    const a0 = spin + (i / rays) * Math.PI * 2;
    const a1 = a0 + Math.PI / rays;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R);
    ctx.lineTo(cx + Math.cos(a1) * R, cy + Math.sin(a1) * R);
    ctx.closePath();
    ctx.fill();
  }
}

let dotsCache: Canvas | null = null;
function halftone(ctx: SKRSContext2D, alpha = 0.12): void {
  if (!dotsCache) {
    dotsCache = new Canvas(W + 400, H + 400);
    const d = dotsCache.getContext('2d');
    d.fillStyle = '#000';
    for (let y = 0; y < H + 400; y += 22) for (let x = (y / 22) % 2 ? 11 : 0; x < W + 400; x += 22) {
      d.beginPath();
      d.arc(x, y, 4, 0, Math.PI * 2);
      d.fill();
    }
  }
  ctx.globalAlpha = alpha;
  ctx.drawImage(dotsCache, -200, -200);
  ctx.globalAlpha = 1;
}

function speedLines(ctx: SKRSContext2D, cx: number, cy: number, seed: number, color = INK, n = 60, inner = 260): void {
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + hash(seed + i) * 0.08;
    const w = 0.012 + hash(seed * 3 + i) * 0.02;
    const r0 = inner + hash(seed * 7 + i) * 180;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a - w) * 2400, cy + Math.sin(a - w) * 2400);
    ctx.lineTo(cx + Math.cos(a + w) * 2400, cy + Math.sin(a + w) * 2400);
    ctx.closePath();
    ctx.fill();
  }
}

/** Jagged comic starburst. */
function starburst(ctx: SKRSContext2D, cx: number, cy: number, r: number, fill: string, spikes = 14): void {
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2;
    const rr = i % 2 ? r * 0.68 : r * (0.95 + 0.1 * hash(i));
    ctx.lineTo(cx + Math.cos(a) * rr * 1.25, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fillStyle = INK;
  ctx.save();
  ctx.translate(10, 10);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

function portrait(ctx: SKRSContext2D, img: Image, cx: number, cy: number, size: number, bg: string, rot = 0): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.fillStyle = INK;
  ctx.fillRect(-size / 2 + 12, -size / 2 + 12, size, size);
  ctx.fillStyle = bg;
  ctx.fillRect(-size / 2, -size / 2, size, size);
  ctx.drawImage(img, -size / 2, -size / 2, size, size);
  ctx.lineWidth = Math.max(6, size / 40);
  ctx.strokeStyle = INK;
  ctx.strokeRect(-size / 2, -size / 2, size, size);
  ctx.restore();
}

// --- the renderer ----------------------------------------------------------------

interface Assets { pieces: Record<string, Image>; portraits: Record<string, Image>; wordmark: Image }

class Renderer {
  readonly v: Video;
  readonly a: Assets;
  readonly plies: Ply[];
  readonly L: Layout;
  white: boolean;
  readonly evs: Ev[];
  readonly canvas = new Canvas(W, H);
  readonly ctx: SKRSContext2D;

  constructor(v: Video, a: Assets) {
    this.v = v;
    this.a = a;
    this.plies = buildPlies(v);
    this.L = v.layout === 'chat' ? CHAT_LAYOUT : BOARD_LAYOUT;
    this.white = v.orientation === 'white';
    this.evs = [...v.events].sort((x, y) => x.t - y.t);
    this.ctx = this.canvas.getContext('2d');
  }

  of<K extends Ev['k']>(k: K): Extract<Ev, { k: K }>[] {
    return this.evs.filter((e) => e.k === k) as Extract<Ev, { k: K }>[];
  }

  active<K extends Ev['k']>(k: K, t: number): Extract<Ev, { k: K }>[] {
    return this.of(k).filter((e) => t >= e.t && t < e.t + ('dur' in e ? (e as { dur: number }).dur : 0.3));
  }

  portraitImg(who: Who, expr: Expr): Image {
    return this.a.portraits[`${who === 'hero' ? 'bishopman' : who === 'villain' ? this.v.villain : who}-${expr}`];
  }

  /** When the scene (board, list or tier list) takes over from the intro. */
  get start(): number {
    return this.v.coldOpen ? 0 : 3.4;
  }

  // ---- camera
  camera(t: number): { s: number; fx: number; fy: number; dx: number; dy: number; rot: number } {
    let s = 1, fx = W / 2, fy = H / 2;
    for (const z of this.of('zoom')) {
      if (t < z.t || t > z.t + z.dur + 0.15) continue;
      const age = t - z.t;
      let k: number;
      if (z.cut) k = age <= z.dur ? 1 : 0;
      else k = age < z.dur ? easeOut(clamp(age / z.dur)) : clamp(1 - (age - z.dur) / 0.12);
      const [px, py] = atXY(z.at, this.L, this.white);
      s = lerp(1, z.scale, k);
      fx = lerp(W / 2, px, k);
      fy = lerp(H / 2, py, k);
    }
    // zoom punches: on explicit punches, stamps, reacts, captures
    let punch = 0;
    const punches = [
      ...this.of('punch').map((p) => [p.t, p.amt ?? 0.08] as const),
      ...this.of('stamp').map((p) => [p.t, 0.07] as const),
      ...this.of('caption').map((p) => [p.t, 0.035] as const),
      ...this.plies.filter((p) => p.capture).map((p) => [p.t, 0.04] as const),
    ];
    for (const [pt, amt] of punches) if (t >= pt && t < pt + 0.4) punch += amt * Math.exp(-(t - pt) * 10);
    s *= 1 + punch;
    let dx = 0, dy = 0, rot = 0;
    for (const sh of this.of('shake')) {
      if (t < sh.t || t > sh.t + sh.dur) continue;
      const k = 1 - (t - sh.t) / sh.dur;
      const f = Math.floor(t * 60);
      dx += (hash(f) - 0.5) * 2 * sh.amp * k;
      dy += (hash(f + 99) - 0.5) * 2 * sh.amp * k;
      rot += (hash(f + 7) - 0.5) * 0.02 * k;
    }
    for (const im of this.of('impact')) if (t >= im.t && t < im.t + 0.25) rot += (hash(Math.floor(t * 30)) - 0.5) * 0.05;
    return { s, fx, fy, dx, dy, rot };
  }

  // ---- frame
  paint(t: number): void {
    const ctx = this.ctx;
    // a `set` with `orient` turns the board for everything after it
    const turned = this.of('set').filter((e) => e.orient && e.t <= t).at(-1);
    this.white = (turned?.orient ?? this.v.orientation) === 'white';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, W, H);
    const cam = this.camera(t);
    ctx.save();
    ctx.translate(W / 2 + cam.dx, H / 2 + cam.dy);
    ctx.rotate(cam.rot);
    ctx.scale(cam.s, cam.s);
    ctx.translate(-cam.fx, -cam.fy);
    if (t >= this.v.endAt) this.endCard(t);
    else if (t >= this.start) this.scene(t);
    else if (t < 2.2) this.intro(t);
    else this.versus(t);
    ctx.restore();
    if (t >= this.start && t < this.v.endAt) this.overlays(t);
    this.post(t);
  }

  intro(t: number): void {
    const ctx = this.ctx;
    const frozen = t >= 1.55;
    sunburst(ctx, W / 2, 960, HERO_BLUE, '#2B4FB0', frozen ? 1.55 * 0.6 : t * 0.6);
    halftone(ctx, 0.15);
    const k = pop(t, 0.28);
    const sc = lerp(2.6, 1, k);
    ctx.save();
    ctx.translate(W / 2, 1000);
    ctx.scale(sc, sc);
    portrait(ctx, this.portraitImg('hero', t < 1.55 ? 'neutral' : 'smug'), 0, 0, 600, GOLD, -0.03);
    ctx.restore();
    const words: [number, string, number][] = [[0.12, 'BISHOPMAN', 300], [0.6, 'IS HERE TO SAVE', 420], [1.05, 'CHECKHAM CITY', 530]];
    for (const [t0, w, y] of words) {
      if (t < t0) continue;
      const s = pop(t - t0, 0.16);
      ctx.save();
      ctx.translate(W / 2, y);
      ctx.scale(s, s);
      memeText(ctx, w, 0, 0, w === 'BISHOPMAN' ? 150 : 100, 1000, { font: 'Bangers', fill: w === 'BISHOPMAN' ? GOLD : '#FFFFFF', lw: 16 });
      ctx.restore();
    }
    if (frozen) {
      const s = pop(t - 1.55, 0.14);
      ctx.save();
      ctx.translate(W / 2, 1390);
      ctx.rotate(-0.08);
      ctx.scale(s, s);
      ctx.font = '78px Bangers';
      const w = ctx.measureText(this.v.introTwist).width + 60;
      ctx.fillStyle = INK;
      ctx.fillRect(-w / 2 + 10, -60 + 10, w, 120);
      ctx.fillStyle = RED;
      ctx.fillRect(-w / 2, -60, w, 120);
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.strokeRect(-w / 2, -60, w, 120);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.v.introTwist, 0, 4);
      ctx.textAlign = 'left';
      ctx.restore();
    }
  }

  versus(t: number): void {
    const ctx = this.ctx;
    const age = t - 2.2;
    // diagonal split
    ctx.fillStyle = HERO_BLUE;
    ctx.fillRect(-200, -200, W + 400, H + 400);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-200, 1250);
    ctx.lineTo(W + 200, 650);
    ctx.lineTo(W + 200, H + 200);
    ctx.lineTo(-200, H + 200);
    ctx.closePath();
    ctx.clip();
    sunburst(ctx, W / 2, 1300, this.v.color, shade(this.v.color, 0.25), t * 1.5);
    ctx.restore();
    halftone(ctx, 0.14);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(-200, 1250);
    ctx.lineTo(W + 200, 650);
    ctx.stroke();
    const slideH = easeOut(clamp(age / 0.22));
    const slideV = easeOut(clamp((age - 0.08) / 0.22));
    portrait(ctx, this.portraitImg('hero', 'smug'), lerp(-400, 330, slideH), 560, 460, GOLD, -0.05);
    portrait(ctx, this.portraitImg('villain', 'smug'), lerp(W + 400, 750, slideV), 1260, 480, PAPER, 0.05);
    memeText(ctx, 'BISHOPMAN', 330, 280, 80, 600, { font: 'Bangers', fill: GOLD, lw: 12 });
    memeText(ctx, this.v.villainName, 680, 1560, 70, 760, { font: 'Bangers', fill: '#FFFFFF', lw: 12 });
    if (age > 0.2) {
      const s = lerp(3, 1, pop(age - 0.2, 0.15));
      ctx.save();
      ctx.translate(W / 2, 930);
      ctx.rotate(-0.12);
      ctx.scale(s, s);
      memeText(ctx, 'VS', 0, 0, 300, 900, { font: 'Bangers', fill: RED, lw: 28 });
      ctx.restore();
    }
  }

  scene(t: number): void {
    if (this.v.layout === 'list') this.list(t);
    else if (this.v.layout === 'tier') this.tier(t);
    else this.game(t);
  }

  game(t: number): void {
    const ctx = this.ctx;
    const g = this.isGrey(t);
    sunburst(ctx, W / 2, this.L.by + this.L.bs / 2, this.v.color, shade(this.v.color, g ? 0 : 0.18), t * 0.35, 20);
    halftone(ctx, 0.13);
    this.board(t);
  }

  isGrey(t: number): boolean {
    return this.active('grey', t).length > 0;
  }

  board(t: number): void {
    const ctx = this.ctx;
    const { bx, by, bs } = this.L;
    const u = bs / 8;
    // frame + hard shadow
    ctx.fillStyle = INK;
    ctx.fillRect(bx - 10 + 22, by - 10 + 22, bs + 20, bs + 20);
    ctx.fillRect(bx - 10, by - 10, bs + 20, bs + 20);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      ctx.fillStyle = (r + c) % 2 ? DARK : LIGHT;
      ctx.fillRect(bx + c * u, by + r * u, u, u);
    }
    // current ply
    let idx = -1;
    for (let i = 0; i < this.plies.length; i++) if (this.plies[i].t <= t) idx = i;
    const ply = idx >= 0 ? this.plies[idx] : null;
    const anim = ply && !ply.set ? clamp((t - ply.t) / (this.v.coldOpen ? MOVE_SLIDE : 0.16)) : 1;
    if (ply && !ply.set) {
      ctx.fillStyle = 'rgba(255, 214, 0, 0.45)';
      for (const sq of [ply.from, ply.to]) {
        const [x, y] = squareRect(sq, this.L, this.white);
        ctx.fillRect(x, y, u, u);
      }
    }
    for (const gl of this.active('glow', t)) {
      const pulse = 0.35 + 0.3 * Math.abs(Math.sin((t - gl.t) * 9));
      ctx.fillStyle = hexA(gl.color, pulse);
      for (const sq of gl.squares) {
        const [x, y] = squareRect(sq, this.L, this.white);
        ctx.fillRect(x, y, u, u);
      }
    }
    const fen = ply ? (anim < 1 ? ply.fenBefore : ply.fenAfter) : (this.v.startFen ?? new Chess().fen());
    const pos = new Chess(fen);
    // king in check: red radial
    if (ply && anim >= 1 && ply.check) {
      const kingSq = findKing(pos, pos.turn());
      if (kingSq) {
        const [x, y] = squareRect(kingSq, this.L, this.white);
        const grd = ctx.createRadialGradient(x + u / 2, y + u / 2, 4, x + u / 2, y + u / 2, u * 0.7);
        grd.addColorStop(0, 'rgba(255,0,0,0.95)');
        grd.addColorStop(1, 'rgba(255,0,0,0)');
        ctx.fillStyle = grd;
        ctx.fillRect(x - u / 2, y - u / 2, u * 2, u * 2);
      }
    }
    for (const row of pos.board()) for (const p of row) {
      if (!p) continue;
      if (ply && anim < 1 && p.square === ply.from) continue;
      const [x, y] = squareRect(p.square, this.L, this.white);
      ctx.drawImage(this.a.pieces[`${p.color}${p.type}`], x, y, u, u);
    }
    if (ply && anim < 1) {
      const p = new Chess(ply.fenBefore).get(ply.from as Square)!;
      const [x0, y0] = squareRect(ply.from, this.L, this.white);
      const [x1, y1] = squareRect(ply.to, this.L, this.white);
      const k = easeOut(anim);
      const lift = Math.sin(k * Math.PI) * u * 0.25;
      const sc = 1 + Math.sin(k * Math.PI) * 0.25;
      const x = lerp(x0, x1, k), y = lerp(y0, y1, k) - lift;
      ctx.drawImage(this.a.pieces[`${p.color}${p.type}`], x - (u * (sc - 1)) / 2, y - (u * (sc - 1)) / 2, u * sc, u * sc);
    }
    for (const ar of this.active('arrow', t)) this.arrow(ar.from, ar.to, ar.color ?? RED, clamp((t - ar.t) / 0.15));
    ctx.lineWidth = 6;
    ctx.strokeStyle = INK;
    ctx.strokeRect(bx, by, bs, bs);
    if (this.isGrey(t)) {
      ctx.save();
      ctx.globalCompositeOperation = 'saturation';
      ctx.fillStyle = '#808080';
      ctx.fillRect(bx - 20, by - 20, bs + 60, bs + 60);
      ctx.restore();
    }
  }

  arrow(from: string, to: string, color: string, k: number): void {
    const ctx = this.ctx;
    const [x0, y0] = atXY(from, this.L, this.white);
    const [x1t, y1t] = atXY(to, this.L, this.white);
    const x1 = lerp(x0, x1t, k), y1 = lerp(y0, y1t, k);
    const a = Math.atan2(y1 - y0, x1 - x0);
    const u = this.L.bs / 8;
    ctx.save();
    ctx.strokeStyle = INK;
    ctx.lineCap = 'round';
    ctx.lineWidth = u * 0.24;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1 - Math.cos(a) * u * 0.3, y1 - Math.sin(a) * u * 0.3);
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = u * 0.15;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - Math.cos(a - 0.5) * u * 0.5, y1 - Math.sin(a - 0.5) * u * 0.5);
    ctx.lineTo(x1 - Math.cos(a + 0.5) * u * 0.5, y1 - Math.sin(a + 0.5) * u * 0.5);
    ctx.closePath();
    ctx.lineWidth = 5;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  chat(t: number): void {
    const ctx = this.ctx;
    const msgs = this.of('chat').filter((m) => m.t <= t);
    const typing = this.active('typing', t)[0];
    const top = 990, bottom = 1440, left = 60, right = 1000;
    // phone panel
    ctx.fillStyle = INK;
    roundRect(ctx, left + 14, top + 14, right - left, bottom - top + 40, 34);
    ctx.fill();
    ctx.fillStyle = '#F7F7F7';
    roundRect(ctx, left, top, right - left, bottom - top + 40, 34);
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = INK;
    ctx.stroke();
    // header
    ctx.drawImage(this.portraitImg('villain', 'smug'), left + 24, top + 14, 70, 70);
    ctx.fillStyle = INK;
    ctx.font = '700 36px Inter';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.v.villainName === 'SMOTHERED MATE' ? 'Smothered Mate' : this.v.villainName, left + 110, top + 40);
    ctx.font = '600 26px Inter';
    ctx.fillStyle = '#2FBF4A';
    ctx.fillText(typing ? 'typing...' : 'online', left + 110, top + 74);
    ctx.fillStyle = '#DDDDDD';
    ctx.fillRect(left + 6, top + 98, right - left - 12, 3);
    // messages, newest at the bottom
    const items: { who: Who; text: string; note?: string; t: number; typing?: boolean }[] = msgs.map((m) => ({ who: m.who, text: m.text, note: m.note, t: m.t }));
    if (typing) items.push({ who: 'villain', text: '', t: typing.t, typing: true });
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top + 104, right - left, bottom - top - 64);
    ctx.clip();
    let y = bottom - 10;
    ctx.font = '700 38px Inter';
    for (let i = items.length - 1; i >= 0; i--) {
      const m = items[i];
      const maxW = 600;
      const lines = m.typing ? [''] : wrap(ctx, m.text, maxW - 50);
      const bw = m.typing ? 150 : Math.max(...lines.map((l) => ctx.measureText(l).width)) + 50;
      const bh = lines.length * 48 + 30 + (m.note ? 0 : 0);
      y -= bh + (m.note ? 34 : 0);
      const s = pop(t - m.t, 0.16);
      const x = m.who === 'villain' ? left + 100 : right - 30 - bw;
      ctx.save();
      ctx.translate(m.who === 'villain' ? x : x + bw, y + bh);
      ctx.scale(s, s);
      ctx.translate(m.who === 'villain' ? -x : -(x + bw), -(y + bh));
      if (m.who === 'villain') ctx.drawImage(this.portraitImg('villain', 'smug'), left + 24, y + bh - 64, 64, 64);
      ctx.fillStyle = m.who === 'villain' ? '#E6E6EA' : '#2F6BFF';
      roundRect(ctx, x, y, bw, bh, 28);
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = INK;
      ctx.stroke();
      if (m.typing) {
        for (let d = 0; d < 3; d++) {
          const b = Math.sin((t - m.t) * 10 - d * 0.9) * 8;
          ctx.fillStyle = '#666';
          ctx.beginPath();
          ctx.arc(x + 45 + d * 30, y + bh / 2 + b, 10, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.fillStyle = m.who === 'villain' ? INK : '#FFFFFF';
        lines.forEach((l, j) => ctx.fillText(l, x + 25, y + 15 + 24 + j * 48));
      }
      if (m.note && t > m.t + 0.6) {
        ctx.font = '600 26px Inter';
        ctx.fillStyle = '#777';
        ctx.textAlign = 'right';
        ctx.fillText(m.note, x + bw, y + bh + 22);
        ctx.textAlign = 'left';
        ctx.font = '700 38px Inter';
      }
      ctx.restore();
      y -= 18;
      if (y < top + 100) break;
    }
    ctx.restore();
  }

  /** Screen-space layers: captions, meter, bubbles, pows, stamps, reacts. */
  overlays(t: number): void {
    const ctx = this.ctx;
    const cam = this.camera(t);
    const toScreen = (x: number, y: number): [number, number] => [W / 2 + cam.dx + (x - cam.fx) * cam.s, H / 2 + cam.dy + (y - cam.fy) * cam.s];
    if (this.v.layout === 'chat') this.chat(t);
    // meter
    if (this.v.meter) this.meter(t);
    if (this.v.counterLabel) this.counter(t);
    const badge = this.active('badge', t).at(-1);
    if (badge) this.badge(t, badge);
    const choice = this.active('choice', t).at(-1);
    if (choice) this.choice(t, choice);
    const note = this.active('note', t).at(-1);
    if (note && !choice && !this.active('bubble', t).length) {
      // a paper plate with dark type: outlined mono text was hard to read at phone size
      ctx.save();
      ctx.globalAlpha = clamp((t - note.t) / 0.2);
      ctx.font = '800 50px Inter';
      const lines = wrap(ctx, note.text, 860).slice(0, 2);
      const lh = 62;
      const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 64;
      const h = lines.length * lh + 34;
      const cy = 1366;
      ctx.fillStyle = INK;
      ctx.fillRect(W / 2 - w / 2 + 8, cy - h / 2 + 8, w, h);
      ctx.fillStyle = PAPER;
      ctx.fillRect(W / 2 - w / 2, cy - h / 2, w, h);
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.strokeRect(W / 2 - w / 2, cy - h / 2, w, h);
      ctx.fillStyle = INK;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      lines.forEach((l, i) => ctx.fillText(l, W / 2, cy - ((lines.length - 1) * lh) / 2 + i * lh + 2));
      ctx.textAlign = 'left';
      ctx.restore();
    }
    // caption
    const cap = this.v.layout === 'tier' ? undefined : this.active('caption', t).at(-1);
    if (cap) {
      const s = cap.t === 0 && this.v.coldOpen ? 1 : pop(t - cap.t, 0.14);
      const wob = Math.sin((t - cap.t) * 20) * 0.015 * Math.exp(-(t - cap.t) * 4);
      let size = 96, lift = 0;
      if (this.v.coldOpen) {
        // One line at 96 or 80 px; else two lines at 76 px, lifted just enough to clear the
        // badge and stay under the apps' top bar; 68 px on one line only as a last resort.
        const lines = (px: number) => {
          ctx.font = `${px}px Anton`;
          return wrap(ctx, cap.text, 980).length;
        };
        const one = [96, 80].find((px) => lines(px) === 1);
        if (one) size = one;
        else if (lines(76) <= 2) {
          size = 76;
          lift = 26;
        } else size = 68;
      }
      ctx.save();
      ctx.translate(W / 2, (this.v.layout === 'chat' ? 1000 - 60 : 300) - lift);
      ctx.rotate(wob);
      ctx.scale(s, s);
      memeText(ctx, cap.text, 0, 0, size, 980);
      ctx.restore();
    }
    // pows
    for (const p of this.active('pow', t)) {
      const [x, y] = toScreen(...atXY(p.at, this.L, this.white));
      const s = pop(t - p.t, 0.15);
      ctx.save();
      ctx.translate(clamp(x, 220, 860), clamp(y - 60, 300, 1350));
      ctx.rotate(-0.15 + hash(p.t) * 0.3);
      ctx.scale(s, s);
      starburst(ctx, 0, 0, 120, p.color ?? GOLD);
      memeText(ctx, p.text, 0, 4, p.text.length > 6 ? 54 : 80, 280, { font: 'Bangers', fill: RED, lw: 10 });
      ctx.restore();
    }
    // speech bubble slot
    const b = this.active('bubble', t).at(-1);
    if (b) this.bubble(t, b);
    // stamps
    for (const st of this.active('stamp', t)) {
      const age = t - st.t;
      const s = lerp(3.2, 1, pop(age, 0.16));
      const y = st.y ?? this.L.by + this.L.bs / 2;
      ctx.save();
      ctx.translate(W / 2, y);
      ctx.rotate(-0.1);
      ctx.scale(s, s);
      memeText(ctx, st.text, 0, 0, st.size ?? 170, 1000, { font: 'Bangers', fill: st.color ?? RED, lw: (st.size ?? 170) * 0.13 });
      ctx.restore();
    }
    // reacts
    for (const c of this.active('coin', t)) this.coin(t, c);
    for (const r of this.active('react', t)) this.react(t, r);
    // confetti
    for (const c of this.of('confetti')) if (t >= c.t) this.confetti(t - c.t);
  }

  /** The pill above the board: a rating, a score, a spinning Elo. */
  badge(t: number, b: Extract<Ev, { k: 'badge' }>): void {
    const ctx = this.ctx;
    const frame = Math.floor(t * 12);
    let i = 0;
    const txt = b.text.replace(/#+/g, () => String(300 + Math.floor(hash(frame + i++ * 31) * 1900)));
    ctx.save();
    ctx.translate(W / 2, 426);
    ctx.font = '62px Anton';
    const pw = b.who ? 86 : 0;
    const w = ctx.measureText(txt).width + 56 + pw;
    const s = Math.min(b.t === 0 ? 1 : 1 + 0.45 * Math.exp(-(t - b.t) * 9), 1000 / w);
    ctx.scale(s, s);
    const h = 84;
    ctx.fillStyle = INK;
    ctx.fillRect(-w / 2 + 8, -h / 2 + 8, w, h);
    ctx.fillStyle = b.color ?? '#FFFFFF';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.lineWidth = 6;
    ctx.strokeStyle = INK;
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    if (b.who) {
      ctx.drawImage(this.portraitImg(b.who, 'neutral'), -w / 2 + 6, -h / 2 + 6, h - 12, h - 12);
      ctx.lineWidth = 4;
      ctx.strokeRect(-w / 2 + 6, -h / 2 + 6, h - 12, h - 12);
    }
    const dark = !b.color || b.color === '#FFFFFF' || b.color === GOLD || b.color === PAPER;
    ctx.fillStyle = dark ? INK : '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, pw / 2, 3);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  /** Two answers under the board and a bar that drains while the viewer decides. */
  choice(t: number, c: Extract<Ev, { k: 'choice' }>): void {
    const ctx = this.ctx;
    const age = t - c.t;
    const left = clamp(1 - age / c.count);
    const done = age >= c.count;
    // countdown bar
    const bx = 140, by = 1304, bw = 800, bh = 18;
    ctx.fillStyle = INK;
    ctx.fillRect(bx - 4, by - 4, bw + 8, bh + 8);
    ctx.fillStyle = left > 0.34 ? GOLD : RED;
    ctx.fillRect(bx, by, bw * left, bh);
    const btn = (label: string, x: number, color: string, on: boolean, dim: boolean) => {
      const s = pop(age, 0.16) * (on ? 1.08 + 0.04 * Math.sin(age * 16) : 1);
      const w = 380, h = 104;
      ctx.save();
      ctx.translate(x + w / 2, 1386);
      ctx.scale(s, s);
      ctx.globalAlpha = dim ? 0.35 : 1;
      ctx.fillStyle = INK;
      ctx.fillRect(-w / 2 + 9, -h / 2 + 9, w, h);
      ctx.fillStyle = color;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.lineWidth = on ? 10 : 6;
      ctx.strokeStyle = on ? '#FFFFFF' : INK;
      ctx.strokeRect(-w / 2, -h / 2, w, h);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = dim ? 0.35 : 1;
      memeText(ctx, label, x + w / 2, 1390, label.length > 9 ? 54 : 74, w - 30, { font: 'Anton', lw: 10 });
      ctx.restore();
    };
    btn(c.a, 140, GREEN, done && c.reveal === 'a', done && c.reveal === 'b');
    btn(c.b, 560, RED, done && c.reveal === 'b', done && c.reveal === 'a');
    if (!done) {
      const n = Math.ceil(c.count - age);
      const k = 1 - (c.count - age - (n - 1));
      ctx.save();
      ctx.globalAlpha = 0.85 * (1 - k * 0.6);
      ctx.translate(W / 2, this.L.by + this.L.bs / 2);
      ctx.scale(1 + k * 0.5, 1 + k * 0.5);
      memeText(ctx, String(n), 0, 0, 380, 600, { font: 'Bangers', fill: '#FFFFFF', lw: 30 });
      ctx.restore();
    }
  }

  /** List video: a standing headline, then one numbered card per entry. */
  list(t: number): void {
    const ctx = this.ctx;
    sunburst(ctx, W / 2, 900, this.v.color, shade(this.v.color, 0.16), t * 0.25, 20);
    halftone(ctx, 0.13);
    if (this.v.listTitle) memeText(ctx, this.v.listTitle, W / 2, 310, 84, 940, { font: 'Bangers', lw: 14 });
    const items = this.of('item');
    const it = items.filter((e) => t >= e.t && t < e.t + e.dur).at(-1);
    if (!it && items.length && t < items[0].t) {
      // the hook: the headline, who is talking, and nothing else
      portrait(ctx, this.portraitImg('hero', 'smug'), W / 2, 880, 520, GOLD, -0.04);
      if (this.v.listSub) memeText(ctx, this.v.listSub, W / 2, 1290, 84, 940, { font: 'Anton' });
    }
    if (!it) return;
    const age = t - it.t;
    const out = clamp((age - (it.dur - 0.14)) / 0.14);
    const k = easeOut(clamp(age / 0.22));
    const x0 = 70, y0 = 500, cw = 870, chh = 860;
    ctx.save();
    ctx.translate(lerp(W, 0, k) - out * W, 0);
    ctx.rotate(lerp(0.05, 0, k));
    // card
    ctx.fillStyle = INK;
    ctx.fillRect(x0 + 16, y0 + 16, cw, chh);
    ctx.fillStyle = PAPER;
    ctx.fillRect(x0, y0, cw, chh);
    ctx.lineWidth = 8;
    ctx.strokeStyle = INK;
    ctx.strokeRect(x0, y0, cw, chh);
    // number, hanging off the card's corner
    const ns = 1 + 0.6 * Math.exp(-age * 9);
    ctx.save();
    ctx.translate(x0 + 120, y0 + 40);
    ctx.rotate(-0.1);
    ctx.scale(ns, ns);
    starburst(ctx, 0, 0, 130, RED, 12);
    memeText(ctx, String(it.n), 0, 6, it.n >= 10 ? 150 : 190, 300, { font: 'Bangers', fill: GOLD, lw: 20 });
    ctx.restore();
    // title
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK;
    const tsz = it.title.length > 26 ? 78 : 92;
    ctx.font = `${tsz}px Anton`;
    const tl = wrap(ctx, it.title, cw - 110);
    let y = y0 + 240;
    for (const l of tl) {
      ctx.fillText(l, x0 + 55, y);
      y += tsz * 1.12;
    }
    y += 18;
    ctx.fillStyle = RED;
    ctx.fillRect(x0 + 55, y - 30, 150, 12);
    y += 40;
    if (it.stat) {
      ctx.fillStyle = INK;
      ctx.font = '96px Anton';
      ctx.fillText(it.stat, x0 + 55, y + 30);
      y += 110;
      if (it.bar != null) {
        const bw = cw - 110;
        ctx.fillStyle = INK;
        ctx.fillRect(x0 + 55, y, bw, 50);
        ctx.fillStyle = GOLD;
        ctx.fillRect(x0 + 61, y + 6, (bw - 12) * clamp(it.bar) * easeOut(clamp((age - 0.15) / 0.5)), 38);
        y += 96;
      }
    }
    if (it.body) {
      ctx.fillStyle = INK;
      ctx.font = '700 62px Inter';
      // the title stands alone for a second, then the body types in
      const shown = Math.floor(clamp((age - 1.1) / 1.1) * it.body.length);
      let left = shown;
      for (const l of wrap(ctx, it.body, cw - 110)) {
        ctx.fillText(l.slice(0, Math.max(0, left)), x0 + 55, y);
        left -= l.length + 1;
        y += 78;
      }
    }
    // Bishopman reacts from the card's corner
    portrait(ctx, this.portraitImg('hero', it.expr ?? 'neutral'), x0 + cw - 110, y0 + chh + 30, 190, GOLD, 0.05);
    ctx.restore();
    // progress pips
    const total = this.v.listCount ?? items.length;
    const done = items.filter((e) => e.t <= t).length;
    const gap = Math.min(70, 480 / total);
    for (let i = 0; i < total; i++) {
      const px = 430 - ((total - 1) * gap) / 2 + i * gap;
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(px + 3, 1418, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = i < done ? GOLD : '#FFFFFF';
      ctx.beginPath();
      ctx.arc(px, 1415, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
  }

  /** Tier list: rows S to D; each chip is shown big, then drops into its row. */
  tier(t: number): void {
    const ctx = this.ctx;
    sunburst(ctx, W / 2, 900, this.v.color, shade(this.v.color, 0.14), t * 0.2, 20);
    halftone(ctx, 0.13);
    // A plate keeps the list in the top half: the bottom half is for the person talking
    // (recorded over it with the apps' green-screen effect).
    const plate = !!this.v.plate;
    const cap = this.active('caption', t).at(-1);
    const title = cap?.text ?? this.v.listTitle;
    if (title) memeText(ctx, title, W / 2, plate ? 296 : 310, plate ? 80 : 84, plate ? 720 : 940, { font: 'Bangers', lw: plate ? 12 : 14 });
    const tiers = this.v.tiers ?? [];
    const top = plate ? 512 : 450, rowH = plate ? 112 : 176, left = plate ? 50 : 70, right = plate ? 940 : 950, labelW = plate ? 110 : 150;
    const SHOW = this.v.tierShow ?? 0.9, FLY = 0.28;
    const chipFont = plate ? '800 34px Inter' : '800 38px Inter';
    const chipH = plate ? 58 : 64;
    const bigY = plate ? 436 : 1375;
    ctx.font = chipFont;
    // chip slots per row, in placement order
    const slots = new Map<Extract<Ev, { k: 'place' }>, { x: number; y: number; w: number }>();
    tiers.forEach((tr, r) => {
      let x = left + labelW + 18, line = 0;
      for (const p of this.of('place').filter((p) => p.tier === tr.id)) {
        const w = ctx.measureText(p.text).width + 44;
        if (x + w > right - 8) {
          x = left + labelW + 18;
          line++;
        }
        slots.set(p, { x, y: top + r * rowH + (plate ? 21 : 18) + line * 74, w });
        x += w + 14;
      }
    });
    tiers.forEach((tr, r) => {
      const y = top + r * rowH;
      ctx.fillStyle = INK;
      ctx.fillRect(left + 10, y + 10, right - left, rowH - 12);
      ctx.fillStyle = '#26262B';
      ctx.fillRect(left, y, right - left, rowH - 12);
      ctx.fillStyle = tr.color;
      ctx.fillRect(left, y, labelW, rowH - 12);
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.strokeRect(left, y, right - left, rowH - 12);
      ctx.strokeRect(left, y, labelW, rowH - 12);
      memeText(ctx, tr.id, left + labelW / 2, y + (rowH - 12) / 2 + 4, plate ? 84 : 120, 200, { font: 'Bangers', fill: INK, lw: 0.01 });
    });
    const chip = (text: string, x: number, y: number, w: number, s: number, color: string) => {
      ctx.save();
      ctx.translate(x + w / 2, y + chipH / 2);
      ctx.scale(s, s);
      ctx.fillStyle = INK;
      roundRect(ctx, -w / 2 + 6, -chipH / 2 + 6, w, chipH, 14);
      ctx.fill();
      ctx.fillStyle = color;
      roundRect(ctx, -w / 2, -chipH / 2, w, chipH, 14);
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.font = chipFont;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 0, 2);
      ctx.textAlign = 'left';
      ctx.restore();
    };
    let flying: (() => void) | null = null;
    for (const [p, sl] of slots) {
      const age = t - p.t;
      if (age < 0) continue;
      if (age >= SHOW + FLY) {
        const land = 1 + 0.25 * Math.exp(-(age - SHOW - FLY) * 12);
        chip(p.text, sl.x, sl.y, sl.w, land, PAPER);
        continue;
      }
      flying = () => {
        const k = age < SHOW ? 0 : easeOut((age - SHOW) / FLY);
        const cx = lerp(W / 2 - sl.w / 2, sl.x, k), cy = lerp(bigY - chipH / 2, sl.y, k);
        const s = lerp(Math.min(plate ? 1.75 : 1.9, (plate ? 860 : 900) / sl.w) * pop(age, 0.16), 1, k);
        chip(p.text, cx, cy, sl.w, s, GOLD);
      };
    }
    flying?.();
  }

  coin(t: number, c: Extract<Ev, { k: 'coin' }>): void {
    const ctx = this.ctx;
    const age = t - c.t;
    const spin = clamp(age / 0.55);
    const flips = spin < 1 ? Math.cos(spin * Math.PI * 7) : 1;
    const heads = spin < 1 ? flips > 0 : c.face === 'HEADS';
    const y = 1000 - Math.sin(spin * Math.PI) * 260;
    ctx.save();
    ctx.translate(W - 230, y);
    ctx.scale(Math.max(0.08, Math.abs(flips)), 1);
    const r = 120;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(10, 10, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = heads ? '#FFFFFF' : '#2A2A2A';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = GOLD;
    ctx.stroke();
    ctx.drawImage(this.a.pieces[heads ? 'wn' : 'bn'], -80, -80, 160, 160);
    ctx.restore();
    if (spin >= 1) {
      const s = pop(age - 0.55, 0.15);
      ctx.save();
      ctx.translate(W - 230, 1170);
      ctx.rotate(0.08);
      ctx.scale(s, s);
      memeText(ctx, c.face, 0, 0, 90, 400, { font: 'Bangers', fill: c.face === 'HEADS' ? '#FFFFFF' : RED, lw: 12 });
      memeText(ctx, c.label, 0, 80, 46, 400, { font: 'Bangers', fill: GOLD, lw: 8 });
      ctx.restore();
    }
  }

  meter(t: number): void {
    const ctx = this.ctx;
    const ms = this.of('meter').filter((m) => m.t <= t);
    let val = 0;
    if (ms.length) {
      const cur = ms[ms.length - 1];
      const prev = ms.length > 1 ? ms[ms.length - 2].value : 0;
      val = lerp(prev, cur.value, easeOut(clamp((t - cur.t) / 0.25)));
    }
    const full = ms.length > 0 && ms[ms.length - 1].value >= 100;
    const shakeX = val > 60 ? (hash(Math.floor(t * 40)) - 0.5) * (val - 60) * 0.5 : 0;
    const x = 140 + shakeX, y = 410, w = 800, h = 56;
    ctx.fillStyle = INK;
    ctx.fillRect(x + 8, y + 8, w, h);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, y, w, h);
    const fw = (w - 8) * clamp(val / 100);
    const grd = ctx.createLinearGradient(x, 0, x + w, 0);
    grd.addColorStop(0, '#2FBF4A');
    grd.addColorStop(0.5, '#F2C230');
    grd.addColorStop(1, '#E0241B');
    ctx.fillStyle = full && Math.floor(t * 12) % 2 ? '#FFFFFF' : grd;
    ctx.fillRect(x + 4, y + 4, fw, h - 8);
    ctx.lineWidth = 6;
    ctx.strokeStyle = INK;
    ctx.strokeRect(x, y, w, h);
    memeText(ctx, full ? 'RAGE: MAXIMUM' : 'RAGE', x + (full ? 190 : 90), y + h / 2 + 2, 54, 400, { font: 'Bangers', lw: 8 });
    if (full) {
      const age = t - ms[ms.length - 1].t;
      for (let i = 0; i < 40; i++) {
        const a = hash(i) * Math.PI * 2;
        const sp = 400 + hash(i + 50) * 900;
        const px = x + w - 20 + Math.cos(a) * sp * age;
        const py = y + h / 2 + Math.sin(a) * sp * age + 900 * age * age;
        ctx.fillStyle = i % 3 ? RED : GOLD;
        ctx.fillRect(px, py, 22, 22);
      }
    }
  }

  counter(t: number): void {
    const ctx = this.ctx;
    const cs = this.of('counter').filter((c) => c.t <= t);
    if (!cs.length) return;
    const cur = cs[cs.length - 1];
    const s = 1 + 0.5 * Math.exp(-(t - cur.t) * 8);
    ctx.save();
    ctx.translate(W / 2, 432);
    ctx.scale(s, s);
    const txt = `${this.v.counterLabel}: ${cur.value === 0 ? '0' : cur.value}`;
    ctx.font = '58px Anton';
    const w = ctx.measureText(txt).width + 50;
    ctx.fillStyle = INK;
    ctx.fillRect(-w / 2 + 8, -38 + 8, w, 76);
    ctx.fillStyle = cur.value < 0 ? RED : '#FFFFFF';
    ctx.fillRect(-w / 2, -38, w, 76);
    ctx.lineWidth = 5;
    ctx.strokeStyle = INK;
    ctx.strokeRect(-w / 2, -38, w, 76);
    ctx.fillStyle = cur.value < 0 ? '#FFFFFF' : INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, 0, 2);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  bubble(t: number, b: Extract<Ev, { k: 'bubble' }>): void {
    const ctx = this.ctx;
    const age = t - b.t;
    const s = pop(age, 0.16);
    const y0 = 1288, size = 150;
    const px = 40 + size / 2, py = y0 + size / 2;
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(s, s);
    ctx.rotate(Math.sin(age * 18) * 0.04 * Math.exp(-age * 3));
    portrait(ctx, this.portraitImg(b.who, b.expr ?? 'neutral'), 0, 0, size, b.who === 'hero' ? GOLD : PAPER);
    ctx.restore();
    // bubble
    ctx.font = '800 50px Inter';
    const lines = wrap(ctx, b.text, 640);
    const bw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 56;
    const bh = lines.length * 60 + 36;
    const bx = 232, by = Math.min(y0 + size / 2 - bh / 2, 1440 - bh);
    ctx.save();
    ctx.translate(bx, by + bh / 2);
    ctx.scale(s, s);
    ctx.translate(-bx, -(by + bh / 2));
    ctx.fillStyle = INK;
    roundRect(ctx, bx + 8, by + 8, bw, bh, 30);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, bx, by, bw, bh, 30);
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = INK;
    ctx.stroke();
    // tail
    ctx.beginPath();
    ctx.moveTo(bx + 3, by + bh / 2 - 18);
    ctx.lineTo(bx - 36, by + bh / 2 + 6);
    ctx.lineTo(bx + 3, by + bh / 2 + 18);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(bx, by + bh / 2 - 15, 8, 30);
    ctx.fillStyle = INK;
    ctx.textBaseline = 'middle';
    // typewriter reveal
    const shown = Math.floor(clamp((age - 0.05) / 0.35) * b.text.length);
    let left = shown;
    lines.forEach((l, j) => {
      const part = l.slice(0, Math.max(0, left));
      left -= l.length + 1;
      ctx.fillText(part, bx + 28, by + 18 + 30 + j * 60);
    });
    ctx.restore();
  }

  react(t: number, r: Extract<Ev, { k: 'react' }>): void {
    const ctx = this.ctx;
    const age = t - r.t;
    ctx.save();
    ctx.globalAlpha = clamp(age / 0.05) * 0.55;
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    speedLines(ctx, W / 2, 870, Math.floor(r.t * 10) + Math.floor(age * 12), '#FFFFFF', 46, 330);
    const s = lerp(2.2, 1, pop(age, 0.16)) * (1 + 0.04 * Math.sin(age * 30) * Math.exp(-age * 4));
    ctx.translate(W / 2, 860);
    ctx.scale(s, s);
    portrait(ctx, this.portraitImg(r.who, r.expr), 0, 0, 620, r.who === 'hero' ? GOLD : this.v.color, r.who === 'hero' ? -0.04 : 0.04);
    ctx.restore();
    if (r.text) {
      const ts = pop(age - 0.08, 0.14);
      ctx.save();
      ctx.translate(W / 2, 1300);
      ctx.scale(ts, ts);
      memeText(ctx, r.text, 0, 0, r.text.length > 18 ? 84 : 120, 980, { font: 'Anton' });
      ctx.restore();
    }
  }

  confetti(age: number): void {
    const ctx = this.ctx;
    const keys = Object.keys(this.a.pieces);
    for (let i = 0; i < 46; i++) {
      const x = hash(i) * W;
      const y = -120 + (500 + hash(i + 9) * 700) * age + 300 * age * age - hash(i + 3) * 300;
      if (y > H) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(age * (hash(i + 4) - 0.5) * 12);
      ctx.drawImage(this.a.pieces[keys[i % keys.length]], -45, -45, 90, 90);
      ctx.restore();
    }
  }

  endCard(t: number): void {
    const ctx = this.ctx;
    const age = t - this.v.endAt;
    sunburst(ctx, W / 2, 960, this.v.color, shade(this.v.color, 0.28), t * 1.2, 22);
    halftone(ctx, 0.16);
    const end = this.v.end;
    const vs = lerp(2.4, 1, pop(age, 0.2));
    ctx.save();
    ctx.translate(end?.hero ? W / 2 : W / 2 + 90, end ? 850 : 930);
    ctx.scale(vs, vs);
    if (end?.hero) portrait(ctx, this.portraitImg('hero', 'smug'), 0, 0, 460, GOLD, -0.04);
    else portrait(ctx, this.portraitImg('villain', 'smug'), 0, 0, end ? 440 : 560, PAPER, 0.05);
    ctx.restore();
    if (!end?.hero) {
      const hs = pop(age - 0.25, 0.18);
      ctx.save();
      ctx.translate(250, end ? 1010 : 1150);
      ctx.scale(hs, hs);
      ctx.rotate(-0.12 + Math.sin(age * 14) * 0.04);
      portrait(ctx, this.portraitImg('hero', 'shocked'), 0, 0, end ? 260 : 300, GOLD);
      ctx.restore();
    }
    const ts = pop(age - 0.1, 0.16);
    ctx.save();
    ctx.translate(W / 2, end ? 440 : 410);
    ctx.scale(ts, ts);
    const title = end?.title ?? 'SAVE CHECKHAM CITY';
    memeText(ctx, title, 0, 0, title.length > 20 ? 116 : 150, 940, { font: 'Bangers', fill: GOLD, lw: 20 });
    ctx.restore();
    if (end?.sub && age > 0.7) {
      ctx.save();
      ctx.globalAlpha = clamp((age - 0.7) / 0.2);
      const [line, site] = end.sub.split('\n');
      ctx.fillStyle = INK;
      ctx.fillRect(0, 1142, W, site ? 128 : 84);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 38px Mono';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(line, W / 2, 1184);
      if (site) {
        ctx.font = '56px Anton';
        ctx.fillStyle = GOLD;
        ctx.fillText(site, W / 2, 1238);
      }
      ctx.textAlign = 'left';
      ctx.restore();
    }
    if (age > 0.45) {
      const ls = pop(age - 0.45, 0.16);
      const bounce = Math.abs(Math.sin(age * 7)) * 16;
      ctx.save();
      ctx.translate(W / 2, (end?.sub ? 1362 : 1345) + bounce * 0);
      ctx.scale(ls, ls);
      const txt = end?.cta ?? 'LINK IN BIO';
      ctx.font = `${txt.length > 16 ? 72 : 96}px Anton`;
      const w = ctx.measureText(txt).width + 90;
      ctx.fillStyle = INK;
      ctx.fillRect(-w / 2 + 12, -66 + 12, w, 132);
      ctx.fillStyle = RED;
      ctx.fillRect(-w / 2, -66, w, 132);
      ctx.lineWidth = 7;
      ctx.strokeStyle = INK;
      ctx.strokeRect(-w / 2, -66, w, 132);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, 0, 4);
      // arrow down (not under a comment call, which sits lower)
      if (end?.sub) {
        ctx.restore();
        return;
      }
      ctx.translate(0, 110 + bounce);
      ctx.fillStyle = GOLD;
      ctx.beginPath();
      ctx.moveTo(-40, 0);
      ctx.lineTo(40, 0);
      ctx.lineTo(0, 46);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Full-frame post effects: impact frames and flashes. */
  post(t: number): void {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const im of this.of('impact')) {
      const age = t - im.t;
      if (age < 0 || age >= 0.1) continue;
      ctx.save();
      ctx.globalCompositeOperation = 'difference';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      speedLines(ctx, W / 2, H / 2, Math.floor(t * 30), age < 0.05 ? INK : '#FFFFFF', 70, 200);
    }
    for (const f of this.of('flash')) {
      const age = t - f.t;
      if (age < 0.06 || age > 0.4) continue;
      ctx.globalAlpha = 0.5 * (1 - (age - 0.06) / 0.34);
      ctx.fillStyle = f.color;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    // white flash on hard cuts between sections
    for (const cut of this.v.coldOpen ? [this.v.endAt] : [2.2, 3.4, this.v.endAt]) {
      const age = t - cut;
      if (age >= 0 && age < 0.07) {
        ctx.fillStyle = '#FFFFFF';
        ctx.globalAlpha = 0.85;
        ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = 1;
      }
    }
  }

  // ---- audio
  soundtrack(): { music: BeatSection[]; cues: SfxCue[]; ducks: number[] } {
    const v = this.v;
    // Week 2: one calm bed under the whole video (the phonk riff fought the reading).
    const music: BeatSection[] = v.coldOpen
      ? [{ t0: 0, t1: v.duration, bpm: 84, style: 'calm' }]
      : [
          { t0: 0, t1: 1.55, bpm: 140, style: 'fanfare' },
          { t0: 2.2, t1: v.mateAt, bpm: 140, style: 'phonk' },
          { t0: v.endAt, t1: v.duration, bpm: 140, style: 'double' },
        ];
    const cues: SfxCue[] = [];
    const ducks: number[] = [];
    const add = (t: number, kind: SfxKind | SfxKind[] | undefined, extra: Partial<SfxCue> = {}) => {
      if (!kind) return;
      for (const k of Array.isArray(kind) ? kind : [kind]) {
        cues.push({ t, kind: k, seed: Math.round(t * 100), ...extra });
        if (k === 'boom' || k === 'clash' || k === 'airhorn') ducks.push(t);
      }
    };
    if (v.coldOpen) add(0, 'whoosh', { gain: 0.5 });
    else {
      // intro
      add(0, ['whoosh', 'boom']);
      add(0.12, 'stab', { pitch: 1 });
      add(0.6, 'stab', { pitch: 1.12 });
      add(1.05, 'stab', { pitch: 1.26 });
      add(1.55, ['scratch', 'bonk']);
      add(1.8, 'babble', { pitch: 1.3 });
      add(2.2, ['whoosh']);
      add(2.42, ['clash']);
      add(2.6, babbleFor(v.villain), { pitch: 1 });
      add(3.4, 'whoosh');
    }
    if (v.coldOpen) {
      if (v.endAt < v.duration) {
        add(v.endAt, 'whoosh', { gain: 0.6 });
        add(v.endAt + 0.3, 'ding', { gain: 0.8 });
      }
    } else {
      add(v.endAt, ['boom', 'airhorn']);
      add(v.endAt + 0.25, 'boing');
      add(v.endAt + 0.45, 'pop');
      add(v.endAt + 0.6, babbleFor(v.villain));
    }
    for (const e of this.evs) {
      add(e.t, e.sfx);
      if (e.k === 'move') {
        const p = this.plies.find((p) => p.t === e.t && !p.set)!;
        add(e.t + (v.coldOpen ? MOVE_SLIDE - 0.04 : 0.15), p.capture ? 'capture' : 'move');
      }
      if (e.k === 'bubble') {
        const id = e.who === 'villain' ? v.villain : e.who;
        add(e.t, 'pop');
        add(e.t + 0.05, e.who === 'hero' ? 'babble' : babbleFor(id), { pitch: e.who === 'hero' ? 1.25 : 1 });
        if (id === 'pawnguin') add(e.t + 0.4, 'wak');
        if (id === 'en-purrsant') add(e.t + 0.45, 'meow');
        if (id === 'queen-octopus') add(e.t + 0.4, 'bloop');
        if (id === 'clown-with-the-crown') add(e.t + 0.55, 'honk', { pitch: 1.2 });
      }
      if (e.k === 'set') add(e.t, 'slide', { gain: 0.7 });
      if (e.k === 'badge' && e.t > 0) add(e.t, 'pop', { pitch: 1.2, gain: 0.45 });
      if (e.k === 'choice') {
        add(e.t, 'boing');
        for (let i = 0; i < e.count; i++) add(e.t + i, 'snip', { pitch: 1 + i * 0.12 });
        if (e.reveal) add(e.t + e.count, e.reveal === 'a' ? 'ding' : 'bonk');
      }
      if (e.k === 'item') {
        add(e.t, 'whoosh', { gain: 0.6 });
        add(e.t + 0.15, 'pop', { pitch: 0.9 });
      }
      if (e.k === 'place') {
        add(e.t, 'pop');
        add(e.t + (v.tierShow ?? 0.9) + 0.25, 'bonk', { gain: 0.7 });
      }
      if (e.k === 'chat') add(e.t, e.who === 'hero' ? 'snip' : 'msg');
      if (e.k === 'typing') add(e.t, 'typing');
      if (e.k === 'coin') {
        add(e.t, 'whoosh', { gain: 0.6 });
        add(e.t + 0.55, e.face === 'HEADS' ? 'ding' : 'bonk');
      }
      if (e.k === 'stamp' && !e.sfx) add(e.t, 'bonk');
      if (e.k === 'pow' && !e.sfx) add(e.t, 'pop', { pitch: 1.3 });
      if (e.k === 'caption' && e.t > 0) add(e.t, 'pop', { pitch: 0.8, gain: v.coldOpen ? 0.35 : 0.6 });
      if (e.k === 'react' && e.who === 'hero' && e.expr === 'shocked') add(e.t + 0.1, 'babble', { pitch: 0.8 });
      if (e.k === 'zoom' && e.cut) add(e.t, 'whoosh', { gain: 0.6 });
    }
    return { music, cues, ducks };
  }
}

function babbleFor(villain: string): SfxKind {
  if (villain === 'smothered-mate') return 'babbleLow';
  if (villain === 'poisoned-pawn' || villain === 'clown-with-the-crown' || villain === 'en-purrsant') return 'babbleHigh';
  return 'babble';
}

function findKing(c: Chess, color: 'w' | 'b'): string | null {
  for (const row of c.board()) for (const p of row) if (p && p.type === 'k' && p.color === color) return p.square;
  return null;
}

function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(clamp(c + (amt > 0 ? (255 - c) * amt : c * amt), 0, 255));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

async function renderVideo(v: Video, a: Assets, sheet: boolean, noMusic = false, stills = false): Promise<string> {
  const r = new Renderer(v, a);
  mkdirSync(OUT, { recursive: true });
  const wav = join(OUT, `${v.id}.wav`);
  writeFileSync(wav, renderSoundtrack(r.soundtrack(), v.duration));
  const mp4 = join(OUT, `${v.id}.mp4`);
  const ff = spawn('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', 'pipe:0',
    '-i', wav,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', mp4,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise<void>((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg ${c}`)))));
  const n = Math.round(v.duration * FPS);
  const thumbs: Buffer[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / FPS;
    r.paint(t);
    const buf = Buffer.from(r.canvas.data());
    if (!ff.stdin.write(buf)) await new Promise((res) => ff.stdin.once('drain', res));
    if (sheet && i % (FPS / 2) === 0) thumbs.push(await r.canvas.encode('jpeg', 70));
  }
  ff.stdin.end();
  await done;
  if (noMusic) {
    // Same picture, effects only: for adding a sound in the Instagram / TikTok app.
    writeFileSync(wav, renderSoundtrack({ ...r.soundtrack(), music: [] }, v.duration));
    const dir = join(OUT, 'no-music');
    mkdirSync(dir, { recursive: true });
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp4, '-i', wav, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', join(dir, `${v.id}.mp4`)], { stdio: 'inherit' });
  }
  if (stills && v.stills?.length) {
    // Carousel slides: the frame at each listed time, full 9:16 and a 4:5 crop of the safe area.
    const dir = join(OUT, 'slides', v.id);
    mkdirSync(dir, { recursive: true });
    for (const [i, st] of v.stills.entries()) {
      r.paint(st);
      const nn = String(i + 1).padStart(2, '0');
      writeFileSync(join(dir, `${nn}-9x16.png`), await r.canvas.encode('png'));
      const crop = new Canvas(1080, 1350);
      crop.getContext('2d').drawImage(r.canvas, 0, 150, 1080, 1350, 0, 0, 1080, 1350);
      writeFileSync(join(dir, `${nn}-4x5.png`), await crop.encode('png'));
    }
  }
  if (sheet) {
    const cols = 8, tw = 216, th = 384;
    const rows = Math.ceil(thumbs.length / cols);
    const c = new Canvas(cols * tw, rows * (th + 30));
    const cx = c.getContext('2d');
    cx.fillStyle = '#222';
    cx.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < thumbs.length; i++) {
      const img = await loadImage(thumbs[i]);
      cx.drawImage(img, (i % cols) * tw, Math.floor(i / cols) * (th + 30), tw, th);
      cx.fillStyle = '#fff';
      cx.font = '700 20px Inter';
      cx.fillText(`${(i / 2).toFixed(1)}s`, (i % cols) * tw + 6, Math.floor(i / cols) * (th + 30) + th + 22);
    }
    writeFileSync(join(OUT, `${v.id}-sheet.jpg`), await c.encode('jpeg', 80));
  }
  return mp4;
}

async function main(): Promise<void> {
  registerFonts();
  const args = process.argv.slice(2);
  const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
  const sheet = args.includes('--sheet');
  const noMusic = args.includes('--no-music');
  const stills = args.includes('--stills');
  const vids = only ? [...VIDEOS, ...WEEK2].filter((v) => v.id.startsWith(only)) : WEEK2;
  const cast = new Set<string>(['bishopman']);
  for (const v of vids) {
    cast.add(v.villain);
    for (const e of v.events) if ('who' in e && e.who && e.who !== 'hero' && e.who !== 'villain') cast.add(e.who);
  }
  const assets: Assets = {
    pieces: await loadPieces(),
    portraits: await loadPortraits([...cast]),
    wordmark: await loadImage(readFileSync(join(ROOT, 'scripts/social/assets/wordmark.png'))),
  };
  for (const v of vids) {
    const t0 = Date.now();
    const out = await renderVideo(v, assets, sheet, noMusic, stills);
    console.log(`${out} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
}

await main();
