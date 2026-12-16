// Renders "chess edit" Shorts (videos.ts): the format of the chess Shorts that
// broke out in December 2026 (tools/shorts-outliers): a quoted taunt typed in on
// the beat, a flat 2D board laid on a plane that tilts in 3D, moves landing on
// the beat, small italic labels ("*free queen*"), arrows, ??/!!/# badges and a
// skull at mate. No narration, no end card: the video loops.
//
// The music is a trending sound picked in the app at posting time, so the MP4
// is silent. The beat grid comes from beats.ts run on a clip of that sound.
// --preview <audio> also writes <id>-preview.mp4 with that clip under it, for
// reviewing the sync; previews are never uploaded.
//
//   node scripts/social/edit/render.ts [--only <id>] [--sheet] [--preview <audio>] [--palette pink]
//
// --palette overrides every edit's board colours and adds the palette to the file name.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Canvas, GlobalFonts, loadImage, type Image, type SKRSContext2D } from '@napi-rs/canvas';
import { Chess } from 'chess.js';
import type { Badge, Edit } from './videos.ts';
import { CLIPS, type Format } from './formats.ts';
import { formatPainter } from './painters.ts';
import { closeScene, renderCutaway } from './scene3d.ts';

const ROOT = join(import.meta.dirname, '../../..');
const OUT = join(ROOT, 'marketing/social/out/edit');
const W = 1080;
const H = 1920;
const FPS = 30;
const B = 1024; // flat board texture size

export interface Palette { light: string; dark: string; hi: string; text: string; shadow: string; key: string; keyShadow: string; glow: string }
export const PALETTES: Record<string, Palette> = {
  // PatternChess: cream + the brand golds (#C49B2A / #8B6914)
  brand: { light: '#FBF3E1', dark: '#D6AE4A', hi: 'rgba(139, 105, 20, 0.45)', text: '#FFFFFF', shadow: '#8B6914', key: '#F2C230', keyShadow: '#5A430B', glow: 'rgba(196, 155, 42, 0.10)' },
  pink: { light: '#FBF6F8', dark: '#E9A3BF', hi: 'rgba(214, 51, 108, 0.42)', text: '#FFFFFF', shadow: '#B3134F', key: '#FF4D8D', keyShadow: '#6E0B30', glow: 'rgba(255, 77, 141, 0.20)' },
  ice: { light: '#F3F8FC', dark: '#8FB8DE', hi: 'rgba(37, 99, 235, 0.40)', text: '#FFFFFF', shadow: '#1D4ED8', key: '#60A5FA', keyShadow: '#0B2A6E', glow: 'rgba(96, 165, 250, 0.20)' },
  mint: { light: '#F4FBF6', dark: '#8FD3A8', hi: 'rgba(22, 163, 74, 0.40)', text: '#FFFFFF', shadow: '#15803D', key: '#4ADE80', keyShadow: '#064E2B', glow: 'rgba(74, 222, 128, 0.18)' },
};

const RED = '#E5243B';
const TEAL = '#1FC7A8';
const YELLOW = '#F7C430';
const TRAIL = ['#A259FF', '#FF4D8D', '#3DDC84', '#FF8A1F'];
/** A move travels for MOVE seconds and lands on its beat; it settles for LAND after. */
const MOVE = 0.15;
const LAND = 0.16;

// --- assets ----------------------------------------------------------------------

export function registerFonts(): void {
  GlobalFonts.registerFromPath(join(import.meta.dirname, 'fonts/nunito-latin-900-normal.woff'), 'Nunito');
  GlobalFonts.registerFromPath(join(import.meta.dirname, 'fonts/nunito-latin-800-italic.woff'), 'NunitoItalic');
  const emoji = '/System/Library/Fonts/Apple Color Emoji.ttc';
  if (existsSync(emoji)) GlobalFonts.registerFromPath(emoji, 'Emoji');
}

const ROLE: Record<string, string> = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };
export async function loadPieces(): Promise<Record<string, Image>> {
  const css = readFileSync(join(ROOT, 'node_modules/chessground/assets/chessground.cburnett.css'), 'utf8');
  const re = /piece\.(\w+)\.(white|black)\s*\{\s*background-image:\s*url\('data:image\/svg\+xml;base64,([^']+)'\)/g;
  const out: Record<string, Image> = {};
  for (const m of css.matchAll(re)) out[`${m[2] === 'white' ? 'w' : 'b'}${ROLE[m[1]]}`] = await loadImage(Buffer.from(m[3], 'base64'));
  return out;
}

// --- helpers ---------------------------------------------------------------------

export const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t), 3);
export const easeInOut = (t: number) => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
function hash(n: number): number { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

interface Ply { reset?: number; san: string; from: string; to: string; t: number; fenBefore: string; fenAfter: string; capture: boolean; check: boolean; mate: boolean; piece: string; captured: string | null }

// --- timeline --------------------------------------------------------------------

/** Beat i in seconds. */
function beatTime(e: Edit, i: number): number {
  return e.sound.firstBeat + i * (60 / e.sound.bpm);
}

function buildPlies(e: Edit): Ply[] {
  const c = new Chess(e.fen);
  const out: Ply[] = [];
  let beat = e.startBeat;
  for (const step of e.moves) {
    if (step.rewind !== undefined) c.load(e.fen ?? new Chess().fen());
    const before = c.fen();
    const m = c.move(step.san);
    const captured = m.captured ? `${m.color === 'w' ? 'b' : 'w'}${m.captured}` : null;
    out.push({ reset: step.rewind === undefined ? undefined : beatTime(e, beat - step.rewind), san: m.san, from: m.from, to: m.to, t: beatTime(e, beat), fenBefore: before, fenAfter: c.fen(), capture: !!m.captured, check: c.inCheck(), mate: c.isCheckmate(), piece: `${m.color}${m.piece}`, captured });
    beat += step.beats ?? e.beatsPerMove;
  }
  return out;
}

// --- camera ----------------------------------------------------------------------

interface Pose { rx: number; ry: number; rz: number; s: number; fx: number; fy: number }
const POSES: Pose[] = [
  { rx: 0.10, ry: 0.00, rz: -0.03, s: 1.00, fx: 0, fy: 0 },
  { rx: 0.42, ry: 0.10, rz: 0.07, s: 1.06, fx: 0, fy: 0.3 },
  { rx: 0.22, ry: -0.18, rz: -0.09, s: 0.97, fx: 0, fy: 0 },
  { rx: 0.05, ry: 0.06, rz: 0.12, s: 1.02, fx: 0, fy: 0 },
  { rx: 0.36, ry: -0.08, rz: -0.05, s: 1.10, fx: 0, fy: 0.4 },
  { rx: 0.16, ry: 0.20, rz: 0.04, s: 0.95, fx: 0, fy: 0 },
];

// --- renderer --------------------------------------------------------------------

class Renderer {
  readonly e: Edit;
  readonly pal: Palette;
  readonly pieces: Record<string, Image>;
  readonly lockup: Image;
  readonly plies: Ply[];
  readonly white: boolean;
  readonly canvas = new Canvas(W, H);
  readonly ctx: SKRSContext2D;
  readonly flat = new Canvas(B, B);
  readonly fctx: SKRSContext2D;
  readonly duration: number;
  readonly cuts: number[]; // times the camera jumps to a new pose
  readonly hits: { t: number; a: number }[] = []; // screen-shake impulses
  cutaways: { t0: number; t1: number; frames: Image[]; anchors: ({ x: number; y: number; size: number } | null)[]; ply: number; color: string }[] = [];

  constructor(e: Edit, pieces: Record<string, Image>, lockup: Image) {
    this.e = e;
    this.pal = PALETTES[e.palette ?? 'brand'];
    this.pieces = pieces;
    this.lockup = lockup;
    this.plies = buildPlies(e);
    this.white = e.orientation === 'white';
    this.ctx = this.canvas.getContext('2d');
    this.fctx = this.flat.getContext('2d');
    const last = this.plies[this.plies.length - 1];
    this.duration = last.t + (e.holdBeats ?? 4) * (60 / e.sound.bpm);
    this.cuts = this.plies.map((p) => p.t);
    const badge = (i: number, k: Badge) => (e.badges ?? []).some((b) => b.ply === i && b.kind === k);
    this.plies.forEach((p, i) => {
      const a = p.mate ? 1.5 : badge(i, '!!') ? 1.0 : badge(i, '??') ? 0.8 : p.check ? 0.7 : p.capture ? 0.55 : 0.22;
      this.hits.push({ t: p.t, a });
    });
  }

  /** Renders the 3D cutaways up front (scene3d.ts). */
  async prepareCutaways(): Promise<void> {
    for (const c of this.e.cutaways ?? []) {
      const ply = this.plies[c.ply];
      const t0 = ply.t + this.beats(c.delayBeats ?? 0);
      const t1 = t0 + this.beats(c.beats);
      const color = c.glowColor === 'red' ? RED : TEAL;
      const frames = await renderCutaway({
        fen: ply.fenAfter, orientation: this.e.orientation, focus: c.focus ?? ply.to, glow: c.glow ?? ply.to, glowColor: color,
        rings: c.rings, light: this.pal.light, dark: this.pal.dark, frames: Math.ceil((t1 - t0) * FPS) + 1, width: W, height: H, orbit: c.orbit,
      });
      this.cutaways.push({ t0, t1, frames: await Promise.all(frames.map((f) => loadImage(f.jpeg))), anchors: frames.map((f) => f.anchor), ply: c.ply, color });
      this.hits.push({ t: t0, a: 0.9 }, { t: t1, a: 0.6 });
    }
  }

  /** Index of the ply in play at t: moving (t < its beat) or landed. -1 before the first. */
  activePly(t: number): number {
    let i = -1;
    if (this.resetAt(t) !== null) return -1;
    for (let k = 0; k < this.plies.length; k++) if (this.plies[k].t - MOVE <= t) i = k;
    return i;
  }

  /** Time of the rewind we are in (the start position is back, its next move hasn't left yet), or null. */
  resetAt(t: number): number | null {
    const p = this.plies.find((q) => q.reset !== undefined && t >= q.reset && t < q.t - MOVE);
    return p ? p.reset! : null;
  }

  /** A mark made at ply `i` goes away at the next rewind. */
  cleared(i: number, t: number): boolean {
    return this.plies.some((q, k) => k > i && q.reset !== undefined && t >= q.reset);
  }

  hasBadge(ply: number, kind: Badge): boolean {
    return (this.e.badges ?? []).some((b) => b.ply === ply && b.kind === kind);
  }

  /** Decaying, jittery offset from the hits: the "haptic" shake. */
  shake(t: number): { dx: number; dy: number; rot: number } {
    let a = 0;
    for (const h of this.hits) if (t >= h.t && t < h.t + 0.6) a += h.a * Math.exp(-(t - h.t) * 10);
    if (a < 0.002) return { dx: 0, dy: 0, rot: 0 };
    const n = (f: number, o: number) => Math.sin(t * f + o) + 0.5 * Math.sin(t * f * 2.3 + o * 1.7);
    return { dx: a * 22 * n(71, 1), dy: a * 22 * n(83, 4), rot: a * 0.016 * n(59, 7) };
  }

  sq(s: string): [number, number] {
    const f = s.charCodeAt(0) - 97;
    const r = Number(s[1]) - 1;
    return this.white ? [f, 7 - r] : [7 - f, r];
  }

  // ---- the flat board (texture) ----
  paintFlat(t: number): void {
    const c = this.fctx;
    const u = B / 8;
    const i = this.activePly(t);
    const ply = i >= 0 ? this.plies[i] : null;
    const moving = !!ply && t < ply.t;
    const landing = !!ply && !moving && t < ply.t + LAND;
    const fen = ply ? (moving ? ply.fenBefore : ply.fenAfter) : (this.e.fen ?? new Chess().fen());
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      c.fillStyle = (r + f) % 2 === 0 ? this.pal.light : this.pal.dark;
      c.fillRect(f * u, r * u, u, u);
    }
    // last-move squares; teal once a brilliant has landed
    const brilliant = this.plies.findIndex((_, k) => this.hasBadge(k, '!!'));
    if (ply) for (const s of [ply.from, ply.to]) {
      const [x, y] = this.sq(s);
      c.fillStyle = brilliant >= 0 && i === brilliant && !moving ? 'rgba(31, 199, 168, 0.55)' : this.pal.hi;
      c.fillRect(x * u, y * u, u, u);
    }
    (this.e.trail ?? []).forEach((k, n) => {
      const q = this.plies[k];
      if (t < q.t) return;
      const [x, y] = this.sq(q.to);
      const glow = 0.55 + 0.45 * Math.exp(-(t - q.t) * 5);
      c.fillStyle = TRAIL[n % TRAIL.length] + Math.round(glow * 255).toString(16).padStart(2, '0');
      c.fillRect(x * u, y * u, u, u);
    });
    const mate = this.plies.find((p) => p.mate);
    if (mate && t >= mate.t) {
      const king = findKing(mate.fenAfter);
      if (king) {
        const [x, y] = this.sq(king);
        const pulse = 0.55 + 0.25 * Math.sin((t - mate.t) * 10);
        c.fillStyle = `rgba(229, 36, 59, ${pulse})`;
        c.fillRect(x * u, y * u, u, u);
      }
    }
    // glow squares
    for (const g of this.e.glows ?? []) {
      const gt = this.plies[g.ply]?.t;
      if (gt === undefined || t < gt || t > gt + this.beats(g.beats ?? 2) || this.cleared(g.ply, t)) continue;
      for (const s of g.squares) {
        const [x, y] = this.sq(s);
        c.strokeStyle = g.color === 'red' ? RED : TEAL;
        c.lineWidth = 9;
        c.strokeRect(x * u + 5, y * u + 5, u - 10, u - 10);
      }
    }
    // pieces lying on the board; the moving / landing one is drawn upright on screen
    const board = new Chess(fen).board();
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (!p) continue;
      const s = `${'abcdefgh'[f]}${8 - r}`;
      if (moving && s === ply!.from) continue;
      if (landing && s === ply!.to) continue;
      const [x, y] = this.sq(s);
      c.drawImage(this.pieces[`${p.color}${p.type}`], x * u, y * u, u, u);
    }
    // arrows
    for (const a of this.e.arrows ?? []) {
      const at = this.plies[a.ply]?.t;
      if (at === undefined || t < at + 0.05 || t > at + this.beats(a.beats ?? 2) || this.cleared(a.ply, t)) continue;
      const k = easeOut((t - at - 0.05) / 0.18);
      this.arrow(c, a.from, a.to, a.color === 'yellow' ? YELLOW : a.color === 'teal' ? TEAL : RED, k);
    }
    // badges on squares
    for (const b of this.e.badges ?? []) {
      const bt = this.plies[b.ply]?.t;
      if (bt === undefined || t < bt + 0.08 || this.cleared(b.ply, t)) continue;
      if (b.beats !== undefined && t > bt + this.beats(b.beats)) continue;
      const k = easeOut((t - bt - 0.08) / 0.16);
      this.badge(c, b.at, b.kind, k);
      if (b.kind === '!!') {
        const [x, y] = this.sq(b.at);
        sparkles(c, (x + 0.86) * u, (y + 0.14) * u, u * 0.55, t - bt, b.ply);
      }
    }
  }

  beats(n: number): number { return (n * 60) / this.e.sound.bpm; }

  arrow(c: SKRSContext2D, from: string, to: string, color: string, k: number): void {
    const u = B / 8;
    const [x0, y0] = this.sq(from).map((v) => (v + 0.5) * u);
    const [x1t, y1t] = this.sq(to).map((v) => (v + 0.5) * u);
    const x1 = lerp(x0, x1t, k), y1 = lerp(y0, y1t, k);
    const ang = Math.atan2(y1 - y0, x1 - x0);
    const head = u * 0.42;
    c.save();
    c.globalAlpha = 0.85;
    c.strokeStyle = color;
    c.fillStyle = color;
    c.lineWidth = u * 0.17;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(x0, y0);
    c.lineTo(x1 - Math.cos(ang) * head * 0.7, y1 - Math.sin(ang) * head * 0.7);
    c.stroke();
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x1 - Math.cos(ang - 0.5) * head, y1 - Math.sin(ang - 0.5) * head);
    c.lineTo(x1 - Math.cos(ang + 0.5) * head, y1 - Math.sin(ang + 0.5) * head);
    c.closePath();
    c.fill();
    c.restore();
  }

  badge(c: SKRSContext2D, at: string, kind: Badge, k: number): void {
    const u = B / 8;
    const [x, y] = this.sq(at);
    badgeAt(c, (x + 0.86) * u, (y + 0.14) * u, u * 0.26, kind, k);
  }

  // ---- pieces in flight (screen space) ----
  /** Centre of a square on screen and the local size of one square there. */
  screenSquare(s: string, p: Pose, dx = 0, dy = 0): { x: number; y: number; size: number; ang: number } {
    const [fx, fy] = this.sq(s);
    const cx = fx - 3.5 + dx, cy = fy - 3.5 + dy;
    const [x, y] = this.project(cx, cy, p);
    const [x1, y1] = this.project(cx + 0.5, cy, p);
    const [x0, y0] = this.project(cx - 0.5, cy, p);
    return { x, y, size: Math.hypot(x1 - x0, y1 - y0), ang: Math.atan2(y1 - y0, x1 - x0) };
  }

  flight(t: number, p: Pose): void {
    const i = this.activePly(t);
    if (i < 0) return;
    const ply = this.plies[i];
    const ctx = this.ctx;
    const img = this.pieces[ply.piece];
    const [fx, fy] = this.sq(ply.from), [tx, ty] = this.sq(ply.to);
    const draw = (k: number, alpha: number, lift: number, tilt: number) => {
      const s = this.screenSquare(ply.from, p, (tx - fx) * k, (ty - fy) * k);
      const size = s.size * lift;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(s.x, s.y);
      ctx.rotate(s.ang + tilt);
      ctx.drawImage(img, -size / 2, -size / 2, size, size);
      ctx.restore();
    };
    if (t < ply.t) {
      const k = clamp((t - (ply.t - MOVE)) / MOVE);
      const e = easeInOut(k);
      const dir = Math.sign(this.screenSquare(ply.to, p).x - this.screenSquare(ply.from, p).x) || 1;
      const tilt = dir * 0.5 * Math.sin(Math.PI * k);
      for (const [lag, a] of [[0.34, 0.14], [0.18, 0.28]] as const) if (k > lag) draw(easeInOut(k - lag), a, 1.12, tilt);
      draw(e, 1, 1 + 0.28 * Math.sin(Math.PI * k), tilt);
    } else if (t < ply.t + LAND) {
      const k = (t - ply.t) / LAND;
      draw(1, 1, 1 + 0.2 * Math.sin(Math.PI * k) * (1 - k), 0);
    }
    // a captured piece is knocked off: flung along the move, spinning, falling away
    if (ply.captured && t >= ply.t && t < ply.t + 0.7) {
      const dt = t - ply.t;
      const s = this.screenSquare(ply.to, p);
      const a = this.screenSquare(ply.from, p);
      const ang = Math.atan2(s.y - a.y, s.x - a.x);
      const x = s.x + Math.cos(ang) * 1300 * dt;
      const y = s.y + Math.sin(ang) * 600 * dt - 1100 * dt + 2600 * dt * dt;
      const size = s.size * (1.1 + 0.4 * dt);
      ctx.save();
      ctx.globalAlpha = clamp(1 - dt / 0.7);
      ctx.translate(x, y);
      ctx.rotate((Math.cos(ang) >= 0 ? 1 : -1) * dt * 11);
      ctx.drawImage(this.pieces[ply.captured], -size / 2, -size / 2, size, size);
      ctx.restore();
    }
  }

  // ---- camera over time ----
  pose(t: number): Pose {
    const e = this.e;
    // which cut are we after?
    let idx = -1;
    for (let i = 0; i < this.cuts.length; i++) if (this.cuts[i] <= t) idx = i;
    const seed = e.seed ?? 0;
    const poseFor = (i: number): Pose => POSES[(i < 0 ? 0 : Math.floor(hash(i * 7 + seed) * POSES.length))];
    // change pose only every `cutEvery` moves, like the reference edits
    const every = e.cutEvery ?? 2;
    const cur = Math.floor(idx / every);
    const prevPose = poseFor(cur - 1), nextPose = poseFor(cur);
    const cutT = idx >= 0 ? this.cuts[cur * every] ?? this.cuts[idx] : 0;
    const k = easeOut((t - cutT) / 0.22);
    const p: Pose = {
      rx: lerp(prevPose.rx, nextPose.rx, k),
      ry: lerp(prevPose.ry, nextPose.ry, k),
      rz: lerp(prevPose.rz, nextPose.rz, k),
      s: lerp(prevPose.s, nextPose.s, k),
      fx: 0, fy: lerp(prevPose.fy, nextPose.fy, k),
    };
    // slow drift
    p.rz += 0.015 * Math.sin(t * 0.9);
    p.ry += 0.02 * Math.sin(t * 0.6 + 1);
    // beat pulse
    const beat = 60 / e.sound.bpm;
    const sinceBeat = ((t - e.sound.firstBeat) % beat + beat) % beat;
    p.s *= 1 + 0.025 * Math.exp(-sinceBeat * 9);
    // focus pushes on key plies (e.g. the sac and the mate)
    for (const f of e.focus ?? []) {
      const ft = this.plies[f.ply]?.t;
      if (ft === undefined) continue;
      const end = ft + this.beats(f.beats ?? 2);
      if (t < ft - 0.05 || t > end + 0.25) continue;
      const kin = easeOut((t - ft + 0.05) / 0.2);
      const kout = t > end ? 1 - easeInOut((t - end) / 0.25) : 1;
      const kk = kin * kout;
      const [x, y] = this.sq(f.at);
      p.s = lerp(p.s, f.scale ?? 1.55, kk);
      p.fx = lerp(p.fx, x - 3.5, kk);
      p.fy = lerp(p.fy, y - 3.5, kk);
      p.rx = lerp(p.rx, 0.28, kk);
      p.rz = lerp(p.rz, 0.05, kk);
      p.ry = lerp(p.ry, 0, kk);
    }
    // opening: fly in from a huge zoom on the first beat
    const first = e.sound.firstBeat;
    if (t < first + 0.25) {
      const kk = easeOut(t / (first + 0.25));
      p.s = lerp(3.6, p.s, kk);
      p.rx = lerp(0.9, p.rx, kk);
    }
    return p;
  }

  /** Board-plane point (board units, centre 0,0, ±4) to screen. */
  project(bx: number, by: number, p: Pose): [number, number] {
    const unit = 126; // px per square at s=1
    let x = bx - p.fx, y = by - p.fy;
    const cz = Math.cos(p.rz), sz = Math.sin(p.rz);
    [x, y] = [x * cz - y * sz, x * sz + y * cz];
    // tilt back around x (top recedes), yaw around y
    const yT = y * Math.cos(p.rx);
    let depth = 12 - y * Math.sin(p.rx);
    const xT = x * Math.cos(p.ry);
    depth += x * Math.sin(p.ry);
    const f = 12 / depth;
    return [W / 2 + xT * unit * p.s * f, 900 + yT * unit * p.s * f];
  }

  /** Texture-maps the flat board onto the posed plane, cell by cell. */
  drawBoard(p: Pose): void {
    const ctx = this.ctx;
    const n = 12;
    const step = 8 / n;
    const tex = B / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const bx = -4 + i * step, by = -4 + j * step;
      const p00 = this.project(bx, by, p), p10 = this.project(bx + step, by, p);
      const p01 = this.project(bx, by + step, p), p11 = this.project(bx + step, by + step, p);
      const sx = i * tex, sy = j * tex;
      this.tri(p00, p10, p01, [sx, sy], [sx + tex, sy], [sx, sy + tex]);
      this.tri(p11, p01, p10, [sx + tex, sy + tex], [sx, sy + tex], [sx + tex, sy]);
    }
  }

  tri(a: number[], b: number[], c: number[], ta: number[], tb: number[], tc: number[]): void {
    const ctx = this.ctx;
    // expand the triangle a little to hide seams
    const mx = (a[0] + b[0] + c[0]) / 3, my = (a[1] + b[1] + c[1]) / 3;
    const g = (q: number[]) => { const dx = q[0] - mx, dy = q[1] - my, d = Math.hypot(dx, dy) || 1; return [q[0] + (dx / d) * 2.2, q[1] + (dy / d) * 2.2]; };
    const [A, Bp, C] = [g(a), g(b), g(c)];
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(A[0], A[1]);
    ctx.lineTo(Bp[0], Bp[1]);
    ctx.lineTo(C[0], C[1]);
    ctx.closePath();
    ctx.clip();
    // affine transform mapping texture triangle -> screen triangle
    const [x0, y0] = ta, [x1, y1] = tb, [x2, y2] = tc;
    const [u0, v0] = a, [u1, v1] = b, [u2, v2] = c;
    const den = x0 * (y2 - y1) - x1 * y2 + x2 * y1 + (x1 - x2) * y0;
    const m11 = -(y0 * (u2 - u1) - y1 * u2 + y2 * u1 + (y1 - y2) * u0) / den;
    const m12 = (y1 * v2 + y0 * (v1 - v2) - y2 * v1 + (y2 - y1) * v0) / den;
    const m21 = (x0 * (u2 - u1) - x1 * u2 + x2 * u1 + (x1 - x2) * u0) / den;
    const m22 = -(x1 * v2 + x0 * (v1 - v2) - x2 * v1 + (x2 - x1) * v0) / den;
    const dx = (x0 * (y2 * u1 - y1 * u2) + y0 * (x1 * u2 - x2 * u1) + (x2 * y1 - x1 * y2) * u0) / den;
    const dy = (x0 * (y2 * v1 - y1 * v2) + y0 * (x1 * v2 - x2 * v1) + (x2 * y1 - x1 * y2) * v0) / den;
    ctx.transform(m11, m12, m21, m22, dx, dy);
    ctx.drawImage(this.flat, 0, 0);
    ctx.restore();
  }

  /** The PatternChess lockup under the board's bottom edge, riding with the board. */
  brandMark(p: Pose): void {
    const ctx = this.ctx;
    const [ax, ay] = this.project(-4, 4, p);
    const [bx, by] = this.project(4, 4, p);
    const edge = Math.hypot(bx - ax, by - ay);
    const ang = Math.atan2(by - ay, bx - ax);
    const w = edge * 0.34;
    const h = w * (120 / 480);
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.translate((ax + bx) / 2, (ay + by) / 2);
    ctx.rotate(ang);
    ctx.drawImage(this.lockup, -w / 2, edge * 0.012, w, h);
    ctx.restore();
  }

  // ---- text ----
  quote(t: number): void {
    const e = this.e;
    const words = e.quote.split(' ');
    const end = beatTime(e, e.quoteEndBeat);
    if (t > end + 0.12) return;
    const fade = t > end ? 1 - (t - end) / 0.12 : 1;
    const wordAt = (i: number) => (i === 0 ? 0 : beatTime(e, (e.quoteStartBeat ?? 0) + i * (e.quoteBeatsPerWord ?? 0.5)));
    const shown = words.filter((_, i) => t >= wordAt(i));
    if (!shown.length) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = fade;
    const size = 128;
    ctx.font = `${size}px Nunito, Emoji`;
    ctx.textBaseline = 'alphabetic';
    // wrap the full quote so words don't reflow as they appear
    const lines: string[][] = [[]];
    let lw = 0;
    const max = 980;
    for (const w of words) {
      const ww = ctx.measureText(w.replace(/\*/g, '') + ' ').width;
      if (lw + ww > max && lines[lines.length - 1].length) { lines.push([]); lw = 0; }
      lines[lines.length - 1].push(w);
      lw += ww;
    }
    let n = 0;
    const y0 = 700 - (lines.length - 1) * size * 0.55;
    lines.forEach((line, li) => {
      const full = line.map((w) => w.replace(/\*/g, '')).join(' ');
      let x = W / 2 - ctx.measureText(full).width / 2;
      const y = y0 + li * size * 1.08;
      for (const w of line) {
        const visible = n < shown.length;
        n++;
        const key = w.includes('*');
        const word = w.replace(/\*/g, '');
        const ww = ctx.measureText(word + ' ').width;
        if (visible) {
          const age = t - wordAt(n - 1);
          const pop = 1 + 0.18 * Math.exp(-age * 14);
          ctx.save();
          ctx.translate(x + ctx.measureText(word).width / 2, y);
          ctx.scale(pop, pop);
          ctx.textAlign = 'center';
          ctx.fillStyle = key ? this.pal.keyShadow : this.pal.shadow;
          ctx.fillText(word, 0, 11);
          ctx.lineWidth = 8;
          ctx.strokeStyle = key ? this.pal.keyShadow : this.pal.shadow;
          ctx.strokeText(word, 0, 0);
          ctx.fillStyle = key ? this.pal.key : this.pal.text;
          ctx.fillText(word, 0, 0);
          ctx.restore();
        }
        x += ww;
      }
    });
    ctx.restore();
  }

  labels(t: number, p: Pose): void {
    const ctx = this.ctx;
    for (const l of this.e.labels ?? []) {
      const lt = this.plies[l.ply]?.t;
      if (lt === undefined || t < lt + 0.05 || t > lt + this.beats(l.beats ?? 2) || this.cleared(l.ply, t)) continue;
      const k = easeOut((t - lt - 0.05) / 0.15);
      const [x, y] = this.sq(l.at);
      const [sx, sy] = this.project(x - 3.5, y - 3.5 + 0.62, p);
      ctx.save();
      ctx.globalAlpha = clamp(k * 1.4);
      ctx.font = '60px NunitoItalic';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const text = `*${l.text}*`;
      const tw = ctx.measureText(text).width;
      const cx = clamp(sx, tw / 2 + 30, W - tw / 2 - 30);
      ctx.translate(cx, sy + (1 - k) * 14);
      ctx.lineWidth = 10;
      ctx.strokeStyle = 'rgba(20, 8, 14, 0.85)';
      ctx.strokeText(text, 0, 0);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }
  }

  // ---- frame ----
  paint(t: number): void {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);
    const sh = this.shake(t);
    ctx.translate(W / 2 + sh.dx, H / 2 + sh.dy);
    ctx.rotate(sh.rot);
    ctx.translate(-W / 2, -H / 2);
    const cut = this.cutaways.find((c) => t >= c.t0 && t < c.t1);
    if (cut) {
      this.paintCutaway(cut, t);
    } else {
      this.paintBoard(t);
      // white flash coming back from a cutaway
      const back = this.cutaways.find((c) => t >= c.t1 && t < c.t1 + 0.16);
      if (back) {
        ctx.fillStyle = `rgba(255,255,255,${0.85 * (1 - (t - back.t1) / 0.16)})`;
        ctx.fillRect(-50, -50, W + 100, H + 100);
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const v = ctx.createRadialGradient(W / 2, H / 2, 500, W / 2, H / 2, 1250);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  }

  /** Coloured light behind the board: teal while a brilliant plays, red after the blunder and at mate. */
  ambient(t: number): void {
    const ctx = this.ctx;
    const glow = (color: string, alpha: number, y: number) => {
      if (alpha <= 0.01) return;
      const g = ctx.createRadialGradient(W / 2, y, 40, W / 2, y, 1000);
      g.addColorStop(0, color.replace('A', alpha.toFixed(3)));
      g.addColorStop(1, color.replace('A', '0'));
      ctx.fillStyle = g;
      ctx.fillRect(-50, -50, W + 100, H + 100);
    };
    glow(this.pal.glow.replace(/[\d.]+\)$/, 'A)'), 1, 900);
    this.plies.forEach((p, i) => {
      if (this.hasBadge(i, '!!') && t >= p.t) glow('rgba(31, 199, 168, A)', 0.45 * Math.exp(-(t - p.t) * 1.2), 700);
    });
    const blunder = this.plies.findIndex((_, i) => this.hasBadge(i, '??'));
    const mate = this.plies.find((p) => p.mate);
    let red = 0;
    if (blunder >= 0 && t >= this.plies[blunder].t && !this.cleared(blunder, t)) red = 0.28 + 0.12 * Math.sin((t - this.plies[blunder].t) * 5);
    if (mate && t >= mate.t) red = Math.max(red, 0.45 + 0.2 * Math.sin((t - mate.t) * 9));
    glow('rgba(229, 36, 59, A)', red, 330);
  }

  paintBoard(t: number): void {
    const ctx = this.ctx;
    this.ambient(t);
    this.paintFlat(t);
    const p = this.pose(t);
    // zoom blur: on the way in, and on every camera cut
    const first = this.e.sound.firstBeat;
    let blur = t < first + 0.2 ? 1 - easeOut(t / (first + 0.2)) : 0;
    const every = this.e.cutEvery ?? 2;
    for (let i = every; i < this.cuts.length; i += every) {
      const dt = t - this.cuts[i];
      if (dt >= 0 && dt < 0.13) blur = Math.max(blur, 0.55 * (1 - dt / 0.13));
    }
    if (blur > 0) {
      for (let i = 3; i >= 1; i--) {
        ctx.save();
        ctx.globalAlpha = 0.24 * blur;
        this.drawBoard({ ...p, s: p.s * (1 + i * 0.1 * blur) });
        ctx.restore();
      }
    }
    // soft shadow under the board
    const [ax, ay] = this.project(-4, -4, p), [bx, by] = this.project(4, 4, p);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 60;
    ctx.fillStyle = '#000';
    ctx.fillRect(Math.min(ax, bx) + 20, Math.min(ay, by) + 30, Math.abs(bx - ax) - 40, Math.abs(by - ay) - 40);
    ctx.restore();
    this.drawBoard(p);
    this.brandMark(p);
    this.flight(t, p);
    // flash on mate
    const mate = this.plies.find((q) => q.mate);
    if (mate && t >= mate.t && t < mate.t + 0.14) {
      ctx.fillStyle = `rgba(255, 255, 255, ${0.6 * (1 - (t - mate.t) / 0.14)})`;
      ctx.fillRect(-50, -50, W + 100, H + 100);
    }
    this.labels(t, p);
    this.victims(t);
    this.rewindFx(t);
    this.quote(t);
  }

  /** The pieces taken on the `trail`, lined up above the board as they fall. */
  victims(t: number): void {
    const taken = (this.e.trail ?? []).map((k) => this.plies[k]).filter((q) => q.captured && t >= q.t);
    const size = 130;
    const x0 = W / 2 - (taken.length * size) / 2;
    taken.forEach((q, i) => {
      const k = easeOut((t - q.t) / 0.3);
      const s = size * (1.7 - 0.7 * k);
      const ctx = this.ctx;
      ctx.save();
      ctx.globalAlpha = k;
      ctx.fillStyle = TRAIL[i % TRAIL.length];
      ctx.beginPath();
      ctx.arc(x0 + (i + 0.5) * size, 260, size * 0.44, 0, Math.PI * 2);
      ctx.fill();
      ctx.drawImage(this.pieces[q.captured!], x0 + (i + 0.5) * size - s * 0.4, 260 - s * 0.4, s * 0.8, s * 0.8);
      ctx.restore();
    });
  }

  /** Tape-rewind look while the start position comes back. */
  rewindFx(t: number): void {
    const at = this.resetAt(t);
    if (at === null || t > at + 0.55) return;
    const ctx = this.ctx;
    const k = 1 - (t - at) / 0.55;
    ctx.save();
    ctx.fillStyle = `rgba(255,255,255,${0.5 * k * k})`;
    ctx.fillRect(-50, -50, W + 100, H + 100);
    for (let i = 0; i < 9; i++) {
      const y = (hash(i + Math.floor(t * 15) * 3) * H) | 0;
      ctx.fillStyle = `rgba(255,255,255,${0.35 * k})`;
      ctx.fillRect(-50, y, W + 100, 6 + 26 * hash(i * 5 + t));
    }
    ctx.globalAlpha = Math.min(1, k * 2);
    ctx.fillStyle = '#FFFFFF';
    for (const dx of [-70, 50]) {
      ctx.beginPath();
      ctx.moveTo(W / 2 + dx - 60, 900);
      ctx.lineTo(W / 2 + dx + 60, 820);
      ctx.lineTo(W / 2 + dx + 60, 980);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /** The 3D shot, zoom-blurred in and flashed out, with the badge, sparkles and label on top. */
  paintCutaway(c: Renderer['cutaways'][number], t: number): void {
    const ctx = this.ctx;
    const dt = t - c.t0;
    const left = c.t1 - t;
    const i = Math.min(c.frames.length - 1, Math.floor(dt * FPS));
    const img = c.frames[i];
    const zin = 1 - easeOut(dt / 0.16);
    const zout = left < 0.12 ? easeInOut(1 - left / 0.12) : 0;
    const scale = 1 + 0.35 * zin + 0.3 * zout;
    const drawAt = (s: number, a: number) => {
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(W / 2, H / 2);
      ctx.scale(s, s);
      ctx.drawImage(img, -W / 2, -H / 2, W, H);
      ctx.restore();
    };
    if (zin > 0.02 || zout > 0.02) for (let k = 3; k >= 1; k--) drawAt(scale * (1 + k * 0.08 * Math.max(zin, zout)), 0.3);
    drawAt(scale, 1);
    const anchor = c.anchors[i];
    if (anchor) {
      const k = easeOut((dt - 0.1) / 0.18);
      const bx = W / 2 + (anchor.x + anchor.size * 0.34 - W / 2) * scale;
      const by = H / 2 + (anchor.y + anchor.size * 0.05 - H / 2) * scale;
      const badgeKind: Badge = c.color === RED ? '#' : '!!';
      if (dt > 0.1) {
        badgeAt(ctx, bx, by, Math.max(34, anchor.size * 0.13), badgeKind, k);
        if (badgeKind === '!!') sparkles(ctx, bx, by, Math.max(120, anchor.size * 0.45), dt - 0.1, c.ply);
      }
      const label = (this.e.labels ?? []).find((l) => l.ply === c.ply);
      if (label && dt > 0.14) {
        ctx.save();
        ctx.globalAlpha = clamp((dt - 0.14) / 0.1);
        ctx.font = '72px NunitoItalic';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const ly = H / 2 + (anchor.y + anchor.size * 1.18 - H / 2) * scale;
        const lx = clamp(W / 2 + (anchor.x - W / 2) * scale, 260, W - 260);
        ctx.lineWidth = 12;
        ctx.strokeStyle = 'rgba(10, 10, 10, 0.85)';
        ctx.strokeText(`*${label.text}*`, lx, ly);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(`*${label.text}*`, lx, ly);
        ctx.restore();
      }
    }
    if (zin > 0) {
      ctx.fillStyle = `rgba(255,255,255,${0.75 * zin * zin})`;
      ctx.fillRect(-50, -50, W + 100, H + 100);
    }
    if (zout > 0) {
      ctx.fillStyle = `rgba(255,255,255,${0.85 * zout})`;
      ctx.fillRect(-50, -50, W + 100, H + 100);
    }
  }
}

function findKing(fen: string): string | null {
  const c = new Chess(fen);
  const turn = c.turn();
  const b = c.board();
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const p = b[r][f];
    if (p && p.type === 'k' && p.color === turn) return `${'abcdefgh'[f]}${8 - r}`;
  }
  return null;
}

/** A round badge (??, !!, #, skull) that pops in with k going 0 → 1. */
export function badgeAt(c: SKRSContext2D, cx: number, cy: number, base: number, kind: Badge, k: number): void {
  const r = base * (0.6 + 0.4 * k) * (1 + 0.3 * Math.sin(Math.PI * clamp(k)));
  c.save();
  c.globalAlpha = clamp(k * 1.5);
  c.fillStyle = kind === '!!' ? TEAL : kind === 'skull' ? '#141414' : kind === '½' ? '#7A7A7A' : RED;
  c.strokeStyle = '#FFFFFF';
  c.lineWidth = Math.max(3, base * 0.17);
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  if (kind === 'skull') skull(c, cx, cy, r * 0.62);
  else {
    c.fillStyle = '#FFFFFF';
    c.font = `${Math.round(r * 1.05)}px Nunito`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(kind, cx, cy + r * 0.06);
  }
  c.restore();
}

/** Twinkling four-point stars around a point (the brilliant's sparkle). */
export function sparkles(c: SKRSContext2D, cx: number, cy: number, spread: number, age: number, seed: number): void {
  if (age < 0) return;
  c.save();
  for (let i = 0; i < 7; i++) {
    const a = hash(seed * 13 + i) * Math.PI * 2;
    const d = spread * (0.45 + 0.6 * hash(seed * 7 + i * 3)) * (0.7 + 0.3 * clamp(age / 0.4));
    const tw = Math.max(0, Math.sin(age * (7 + i) + i * 1.3));
    const size = spread * 0.16 * tw * clamp(age / 0.15);
    if (size < 1) continue;
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d - age * spread * 0.2;
    c.fillStyle = i % 3 === 0 ? '#FFFFFF' : '#7FF5DC';
    c.globalAlpha = 0.9 * tw;
    c.beginPath();
    c.moveTo(x, y - size);
    c.quadraticCurveTo(x, y, x + size, y);
    c.quadraticCurveTo(x, y, x, y + size);
    c.quadraticCurveTo(x, y, x - size, y);
    c.quadraticCurveTo(x, y, x, y - size);
    c.fill();
  }
  c.restore();
}

/** A small white skull. */
function skull(c: SKRSContext2D, cx: number, cy: number, r: number): void {
  c.save();
  c.fillStyle = '#FFFFFF';
  c.beginPath();
  c.arc(cx, cy - r * 0.15, r * 0.8, Math.PI, 0);
  c.lineTo(cx + r * 0.8, cy + r * 0.2);
  c.quadraticCurveTo(cx + r * 0.55, cy + r * 0.35, cx + r * 0.5, cy + r * 0.75);
  c.lineTo(cx - r * 0.5, cy + r * 0.75);
  c.quadraticCurveTo(cx - r * 0.55, cy + r * 0.35, cx - r * 0.8, cy + r * 0.2);
  c.closePath();
  c.fill();
  c.fillStyle = '#141414';
  for (const s of [-1, 1]) {
    c.beginPath();
    c.ellipse(cx + s * r * 0.32, cy, r * 0.22, r * 0.26, 0, 0, Math.PI * 2);
    c.fill();
  }
  c.beginPath();
  c.moveTo(cx, cy + r * 0.25);
  c.lineTo(cx - r * 0.1, cy + r * 0.45);
  c.lineTo(cx + r * 0.1, cy + r * 0.45);
  c.closePath();
  c.fill();
  c.restore();
}

// --- output ----------------------------------------------------------------------

async function renderEdit(e: Edit | Format, pieces: Record<string, Image>, lockup: Image, sheet: boolean, preview: string | null): Promise<string> {
  const r = 'kind' in e ? formatPainter(e, pieces, lockup) : new Renderer(e, pieces, lockup);
  await r.prepareCutaways();
  mkdirSync(OUT, { recursive: true });
  const mp4 = join(OUT, `${e.id}.mp4`);
  // a silent track keeps every app happy; the sound is added at posting time
  const ff = spawn('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', 'pipe:0',
    '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '64k', '-shortest', '-movflags', '+faststart', mp4,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise<void>((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg ${c}`)))));
  const n = Math.round(r.duration * FPS);
  const thumbs: Buffer[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / FPS;
    r.paint(t);
    if (!ff.stdin.write(Buffer.from(r.canvas.data()))) await new Promise((res) => ff.stdin.once('drain', res));
    if (sheet && i % (FPS / 2) === 0) thumbs.push(await r.canvas.encode('jpeg', 70));
  }
  ff.stdin.end();
  await done;
  if (preview) {
    const out = join(OUT, `${e.id}-preview.mp4`);
    // a directory holds one clip per sound, named by its reference Short; short clips loop
    const audio = existsSync(join(preview, `${e.sound.ref}.wav`)) ? join(preview, `${e.sound.ref}.wav`) : preview;
    const p = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp4, '-stream_loop', '-1', '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-shortest', out], { stdio: 'inherit' });
    await new Promise<void>((res, rej) => p.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg preview ${c}`)))));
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
      cx.font = '20px Nunito';
      cx.fillText(`${(i / 2).toFixed(1)}s`, (i % cols) * tw + 6, Math.floor(i / cols) * (th + 30) + th + 22);
    }
    writeFileSync(join(OUT, `${e.id}-sheet.jpg`), await c.encode('jpeg', 80));
  }
  return mp4;
}

async function main(): Promise<void> {
  registerFonts();
  const args = process.argv.slice(2);
  const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
  const preview = args.includes('--preview') ? args[args.indexOf('--preview') + 1] : null;
  const sheet = args.includes('--sheet');
  const palette = args.includes('--palette') ? args[args.indexOf('--palette') + 1] : null;
  if (palette && !PALETTES[palette]) throw new Error(`--palette must be one of ${Object.keys(PALETTES).join(', ')}`);
  const pieces = await loadPieces();
  const lockup = await loadImage(readFileSync(join(ROOT, 'public/brand-lockup-dark.svg')));
  for (const base of CLIPS.filter((v) => !only || v.id === only || v.id.startsWith(`${only}-`))) {
    const e: Edit | Format = palette && !('kind' in base) ? { ...base, id: `${base.id}-${palette}`, palette: palette as Edit['palette'] } : base;
    const t0 = Date.now();
    console.log(`${await renderEdit(e, pieces, lockup, sheet, preview)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
  await closeScene();
}

if (import.meta.main) await main();
