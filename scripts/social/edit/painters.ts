// Draws the formats in formats.ts: puzzle, story, scorecard (render.ts drives them).
import { Canvas, loadImage, type Image, type SKRSContext2D } from '@napi-rs/canvas';
import { Chess } from 'chess.js';
import type { Sound } from './videos.ts';
import type { Format, Puzzle, Scorecard, Story } from './formats.ts';
import { PALETTES, badgeAt, clamp, easeInOut, easeOut, sparkles } from './render.ts';
import { renderCutaway } from './scene3d.ts';

const W = 1080;
const H = 1920;
const FPS = 30;

export interface Painter {
  readonly duration: number;
  readonly canvas: Canvas;
  prepareCutaways(): Promise<void>;
  paint(t: number): void;
}

const GOLD = '#F2C230';
const RED = '#E5243B';

abstract class Base implements Painter {
  abstract readonly duration: number;
  readonly canvas = new Canvas(W, H);
  readonly ctx: SKRSContext2D = this.canvas.getContext('2d');
  readonly pal = PALETTES.brand;
  readonly sound: Sound;
  readonly pieces: Record<string, Image>;
  readonly lockup: Image;
  constructor(sound: Sound, pieces: Record<string, Image>, lockup: Image) {
    this.sound = sound;
    this.pieces = pieces;
    this.lockup = lockup;
  }
  async prepareCutaways(): Promise<void> {}
  abstract paint(t: number): void;

  beat(i: number): number { return this.sound.firstBeat + (i * 60) / this.sound.bpm; }
  /** 1 on the beat, falling to 0. */
  pulse(t: number): number {
    const b = 60 / this.sound.bpm;
    return Math.exp(-((((t - this.sound.firstBeat) % b) + b) % b) * 9);
  }

  clear(): void {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.globalAlpha = 1;
    this.ctx.fillStyle = '#000';
    this.ctx.fillRect(0, 0, W, H);
  }

  /** White-side flat board; `skip` leaves a piece out (it is moving). */
  board(fen: string, x: number, y: number, size: number, shade: Record<string, string> = {}, skip?: string): void {
    const { ctx, pal } = this;
    const u = size / 8;
    const rows = new Chess(fen, { skipValidation: true }).board();
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const sq = `${'abcdefgh'[f]}${8 - r}`;
      ctx.fillStyle = (r + f) % 2 === 0 ? pal.light : pal.dark;
      ctx.fillRect(x + f * u, y + r * u, u + 0.5, u + 0.5);
      if (shade[sq]) { ctx.fillStyle = shade[sq]; ctx.fillRect(x + f * u, y + r * u, u + 0.5, u + 0.5); }
      const p = rows[r][f];
      if (p && sq !== skip) ctx.drawImage(this.pieces[`${p.color}${p.type}`], x + f * u, y + r * u, u, u);
    }
  }

  brand(y: number): void {
    const w = 300;
    this.ctx.save();
    this.ctx.globalAlpha = 0.9;
    this.ctx.drawImage(this.lockup, W / 2 - w / 2, y, w, w / 4);
    this.ctx.restore();
  }

  /** One line with a *gold* word, centred at x or starting there. */
  rich(text: string, x: number, y: number, font: string, color: string, gold: string, align: 'center' | 'left' = 'center'): void {
    const ctx = this.ctx;
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    let cx = align === 'center' ? x - ctx.measureText(text.replace(/\*/g, '')).width / 2 : x;
    text.split('*').forEach((part, i) => {
      ctx.fillStyle = i % 2 ? gold : color;
      ctx.fillText(part, cx, y);
      cx += ctx.measureText(part).width;
    });
  }
}

class PuzzlePainter extends Base {
  readonly e: Puzzle;
  readonly duration: number;
  constructor(e: Puzzle, pieces: Record<string, Image>, lockup: Image) {
    super(e.sound, pieces, lockup);
    this.e = e;
    this.duration = e.seconds;
  }
  paint(): void {
    this.clear();
    const { e, ctx } = this;
    ctx.font = '76px Nunito';
    const w = ctx.measureText(e.header[0].replace(/\*/g, '')).width;
    this.rich(e.header[0], W / 2, 330, `${Math.min(76, Math.floor((76 * 1010) / w))}px Nunito`, '#FFFFFF', GOLD);
    this.rich(e.header[1], W / 2, 412, '62px Nunito', '#FFFFFF', GOLD);
    const shade: Record<string, string> = {};
    for (const s of e.last ?? []) shade[s] = this.pal.hi;
    const c = new Chess(e.fen, { skipValidation: true });
    if (c.inCheck()) shade[c.findPiece({ type: 'k', color: c.turn() })[0]] = 'rgba(229, 36, 59, 0.75)';
    this.board(e.fen, 0, 470, W, shade);
    this.brand(1580);
  }
}

class StoryPainter extends Base {
  readonly e: Story;
  readonly duration: number;
  readonly plies: { from: string; to: string; piece: string; t: number; before: string; after: string; check: string | null }[] = [];
  constructor(e: Story, pieces: Record<string, Image>, lockup: Image) {
    super(e.sound, pieces, lockup);
    this.e = e;
    this.duration = this.beat(e.endBeat);
    const c = new Chess(e.fen);
    for (const { san, beat } of e.moves) {
      const before = c.fen();
      const mv = c.move(san);
      this.plies.push({ from: mv.from, to: mv.to, piece: `${mv.color}${mv.piece}`, t: this.beat(beat), before, after: c.fen(), check: c.inCheck() ? c.findPiece({ type: 'k', color: c.turn() })[0] : null });
    }
  }
  paint(t: number): void {
    this.clear();
    const { ctx, e } = this;
    const MOVE = 0.2;
    const top = 560, u = W / 8;
    let i = -1;
    this.plies.forEach((p, k) => { if (p.t - MOVE <= t) i = k; });
    const p = i >= 0 ? this.plies[i] : null;
    const moving = !!p && t < p.t;
    const shade: Record<string, string> = {};
    if (p) { shade[p.from] = this.pal.hi; shade[p.to] = this.pal.hi; if (p.check && !moving) shade[p.check] = 'rgba(229, 36, 59, 0.7)'; }
    const hit = this.plies.reduce((a, q) => (t >= q.t && t < q.t + 0.5 ? Math.max(a, Math.exp(-(t - q.t) * 11)) : a), 0);
    ctx.save();
    ctx.translate(hit * 12 * Math.sin(t * 77), hit * 12 * Math.sin(t * 91 + 2));
    this.board(p ? (moving ? p.before : p.after) : e.fen, 0, top, W, shade, moving ? p!.from : undefined);
    if (moving) {
      const k = easeInOut((t - (p!.t - MOVE)) / MOVE);
      const pos = (s: string) => [(s.charCodeAt(0) - 97) * u, top + (8 - Number(s[1])) * u];
      const [x0, y0] = pos(p!.from), [x1, y1] = pos(p!.to);
      const s = u * (1 + 0.2 * Math.sin(Math.PI * k));
      ctx.drawImage(this.pieces[p!.piece], x0 + (x1 - x0) * k - (s - u) / 2, y0 + (y1 - y0) * k - (s - u) / 2, s, s);
    }
    ctx.restore();
    const dim = clamp((t - this.beat(e.dimBeat)) / 0.3);
    if (dim > 0) { ctx.fillStyle = `rgba(0,0,0,${0.42 * dim})`; ctx.fillRect(0, top, W, W); }
    if (dim > 0 && p) {
      const last = this.plies[this.plies.length - 1];
      badgeAt(ctx, ((last.to.charCodeAt(0) - 97) + 0.88) * u, top + (8 - Number(last.to[1]) + 0.12) * u, 44, '??', easeOut(dim));
    }
    const li = e.lines.reduce((a, l, k) => (t >= this.beat(l.beat) - 0.05 ? k : a), -1);
    const mood = li >= 0 ? e.lines[li].mood : 'scared';
    this.king(160, 400, 270, mood, t);
    if (li >= 0) this.bubble(e.lines[li].text, t - this.beat(e.lines[li].beat) + 0.05);
    this.brand(1665);
  }

  /** The narrator: the black king with eyes. */
  king(cx: number, cy: number, size: number, mood: Story['lines'][number]['mood'], t: number): void {
    const ctx = this.ctx;
    const shiver = mood === 'scared' ? 5 * Math.sin(t * 60) : 0;
    const bob = mood === 'smug' ? 10 * this.pulse(t) : 0;
    ctx.save();
    ctx.translate(cx + shiver, cy - bob);
    ctx.fillStyle = mood === 'smug' ? GOLD : '#D9D2C2';
    ctx.beginPath(); ctx.arc(0, 0, size * 0.52, 0, Math.PI * 2); ctx.fill();
    ctx.drawImage(this.pieces.bk, -size / 2, -size / 2, size, size);
    const ey = size * 0.1, dx = size * 0.135, r = size * (mood === 'stunned' ? 0.125 : 0.105);
    if (mood === 'smug') {
      ctx.fillStyle = '#111'; ctx.strokeStyle = '#FFF'; ctx.lineWidth = 5;
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.roundRect(s * dx - size * 0.125, ey - size * 0.07, size * 0.25, size * 0.15, 12); ctx.fill(); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(size * 0.03, size * 0.22, size * 0.09, 0.15, Math.PI * 0.8); ctx.stroke();
    } else {
      for (const s of [-1, 1]) {
        ctx.fillStyle = '#FFF'; ctx.beginPath(); ctx.arc(s * dx, ey, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#111'; ctx.beginPath();
        ctx.arc(s * dx + (mood === 'scared' ? 6 * Math.sin(t * 5) : 0), ey + (mood === 'scared' ? 8 : 0), r * (mood === 'stunned' ? 0.3 : 0.5), 0, Math.PI * 2); ctx.fill();
      }
      if (mood === 'scared') {
        const d = (t * 0.9) % 1;
        ctx.globalAlpha = 1 - d; ctx.fillStyle = '#6EC6FF';
        ctx.beginPath(); ctx.ellipse(size * 0.4, -size * 0.2 + d * size * 0.4, 11, 17, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  bubble(text: string, age: number): void {
    const ctx = this.ctx;
    const font = '62px Nunito, Emoji';
    ctx.font = font;
    const max = 640;
    const lines: string[] = [''];
    let gold = false;
    for (const w of text.split(' ')) {
      const cur = lines[lines.length - 1];
      if (cur && ctx.measureText(`${cur} ${w}`.replace(/\*/g, '')).width > max) lines.push(w);
      else lines[lines.length - 1] = cur ? `${cur} ${w}` : w;
    }
    // keep *…* balanced on each line
    const out = lines.map((l) => { let s = gold ? `*${l}` : l; if ((s.match(/\*/g) ?? []).length % 2) { s += '*'; gold = true; } else gold = false; return s; });
    const lh = 74, h = out.length * lh + 56, x = 330, w = 720, y = 400 - h / 2;
    const k = easeOut(age / 0.18);
    ctx.save();
    ctx.translate(x, 400); ctx.scale(0.7 + 0.3 * k, 0.7 + 0.3 * k); ctx.translate(-x, -400);
    ctx.globalAlpha = clamp(k * 1.5);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 34); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x + 4, 370); ctx.lineTo(x - 36, 408); ctx.lineTo(x + 4, 430); ctx.closePath(); ctx.fill();
    out.forEach((l, i) => this.rich(l, x + 38, y + 28 + lh * i + 56, font, '#161616', '#B07D00', 'left'));
    ctx.restore();
  }
}

class ScorecardPainter extends Base {
  readonly e: Scorecard;
  readonly duration: number;
  inset: Image[][] = [];
  constructor(e: Scorecard, pieces: Record<string, Image>, lockup: Image) {
    super(e.sound, pieces, lockup);
    this.e = e;
    this.duration = this.beat(e.endBeat);
  }
  /** The inset: three slow 3D shots of the one brilliant move, changing every 4 beats. */
  async prepareCutaways(): Promise<void> {
    const n = Math.ceil(((4 * 60) / this.sound.bpm) * FPS) + 2;
    const fen = 'r1b1kb1r/ppp2ppp/2p5/8/4n3/3P4/PPP2PPP/RNBQKB1R w KQkq - 0 1';
    for (const [focus, orbit, orientation] of [['e4', 26, 'black'], ['e4', -34, 'white'], ['e4', 60, 'black']] as const) {
      const f = await renderCutaway({ fen, orientation, focus, glow: 'e4', glowColor: '#1FC7A8', light: this.pal.light, dark: this.pal.dark, frames: n, width: 720, height: 720, orbit });
      this.inset.push(await Promise.all(f.map((x) => loadImage(x.jpeg))));
    }
  }
  paint(t: number): void {
    const { ctx, e } = this;
    this.clear();
    const glow = ctx.createRadialGradient(W / 2, 900, 80, W / 2, 900, 1100);
    glow.addColorStop(0, 'rgba(196,155,42,0.30)'); glow.addColorStop(1, 'rgba(196,155,42,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);

    // the card: paper, ink border, hard shadow
    const x = 50, y = 480, w = W - 100, rowH = 102, h = 190 + e.rows.length * rowH + 30;
    ctx.fillStyle = '#C49B2A'; ctx.fillRect(x + 14, y + 14, w, h);
    ctx.fillStyle = '#FBF6EA'; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#1A1712'; ctx.lineWidth = 6; ctx.strokeRect(x, y, w, h);
    const colMe = 730, colHim = 920;
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = '#1A1712';
    ctx.font = '60px Nunito'; ctx.fillText(e.title, x + 40, y + 92);
    ctx.textAlign = 'center'; ctx.font = '46px Nunito';
    ctx.fillText(e.players[0], colMe, y + 92); ctx.fillText(e.players[1], colHim, y + 92);
    ctx.fillRect(x, y + 160, w, 5);
    e.rows.forEach((row, i) => {
      const cy = y + 190 + rowH * (i + 0.5);
      if (i % 2) { ctx.fillStyle = 'rgba(196,155,42,0.14)'; ctx.fillRect(x + 3, cy - rowH / 2, w - 6, rowH); }
      ctx.textAlign = 'left'; ctx.fillStyle = '#1A1712'; ctx.font = '44px Nunito';
      ctx.fillText(row.label, x + 40, cy);
      ctx.textAlign = 'center'; ctx.font = '56px Nunito';
      ctx.fillStyle = row.tone === 'good' ? '#0E9C82' : row.tone === 'bad' ? RED : '#1A1712';
      ctx.fillText(row.mine, colMe, cy);
      ctx.fillStyle = row.tone === 'good' ? '#0E9C82' : '#1A1712';
      ctx.fillText(row.theirs, colHim, cy);
    });

    // the inset over the top-left corner, and the arrow to the only good number
    const iw = 350, ix = 50, iy = 90;
    const shot = Math.floor(Math.max(0, t - this.sound.firstBeat) / ((4 * 60) / this.sound.bpm));
    const frames = this.inset[shot % this.inset.length];
    const into = t - Math.max(0, this.beat(shot * 4));
    const zoom = 1 + 0.06 * this.pulse(t);
    ctx.save();
    ctx.beginPath(); ctx.rect(ix, iy, iw, iw); ctx.clip();
    ctx.translate(ix + iw / 2, iy + iw / 2); ctx.scale(zoom, zoom);
    ctx.drawImage(frames[Math.min(frames.length - 1, Math.max(0, Math.floor(into * FPS)))], -iw / 2, -iw / 2, iw, iw);
    ctx.restore();
    if (into < 0.15) { ctx.fillStyle = `rgba(255,255,255,${0.9 * (1 - into / 0.15)})`; ctx.fillRect(ix, iy, iw, iw); }
    ctx.strokeStyle = '#1A1712'; ctx.lineWidth = 6; ctx.strokeRect(ix, iy, iw, iw);
    sparkles(ctx, ix + iw * 0.8, iy + 70, 110, 0.2 + (t % 4), shot);
    badgeAt(ctx, ix + iw - 10, iy + 20, 50, '!!', 1);

    const ty = y + 190 + rowH * 0.5;
    const k = easeOut((t - this.beat(1)) / 0.25);
    if (k > 0) {
      const x0 = ix + iw + 12, y0 = iy + iw * 0.6;
      const x1 = x0 + (colMe - 46 - x0) * k, y1 = y0 + (ty - 12 - y0) * k;
      const a = Math.atan2(y1 - y0, x1 - x0);
      ctx.strokeStyle = RED; ctx.fillStyle = RED; ctx.lineWidth = 16; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - Math.cos(a) * 30, y1 - Math.sin(a) * 30); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - Math.cos(a - 0.5) * 52, y1 - Math.sin(a - 0.5) * 52);
      ctx.lineTo(x1 - Math.cos(a + 0.5) * 52, y1 - Math.sin(a + 0.5) * 52); ctx.closePath(); ctx.fill();
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.ellipse(colMe, ty, 44 + 5 * this.pulse(t), 50 + 5 * this.pulse(t), 0, 0, Math.PI * 2 * k); ctx.stroke();
    }
    this.rich('ok but look at', 460, 190, '70px Nunito, Emoji', '#FFFFFF', GOLD, 'left');
    this.rich('this *one* row 😌', 460, 272, '70px Nunito, Emoji', '#FFFFFF', GOLD, 'left');
    this.brand(y + h + 50);
  }
}

export function formatPainter(e: Format, pieces: Record<string, Image>, lockup: Image): Painter {
  return e.kind === 'puzzle' ? new PuzzlePainter(e, pieces, lockup) : e.kind === 'story' ? new StoryPainter(e, pieces, lockup) : new ScorecardPainter(e, pieces, lockup);
}
