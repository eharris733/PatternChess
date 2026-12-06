// Renders the voiced tier lists / top-5 countdowns (lists.ts) to 1080×1920 MP4s:
// Elliot's recording + karaoke captions from a Whisper transcript + list
// graphics revealed as each item is spoken + pop/whoosh effects.
//
//   node scripts/social/lists/render.ts --scripts            # recording scripts (markdown)
//   node scripts/social/lists/render.ts [--only tools] [--sheet]
//   node scripts/social/lists/render.ts --only tools --fake  # preview without a recording
//
// Recordings: scripts/social/lists/audio/<id>.(m4a|mp3|wav|…). The transcript is
// cached next to it as <id>.words.json; edit that file to fix a misheard word,
// delete it after re-recording.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Canvas, GlobalFonts, loadImage, type Image, type SKRSContext2D } from '@napi-rs/canvas';
import { renderSoundtrack, type SfxCue } from '../rage/sfx.ts';
import { LISTS, type List, type ListItem, type Tier } from './lists.ts';
import { transcribe, type Word } from './transcribe.ts';

const ROOT = join(import.meta.dirname, '../../..');
const AUDIO = join(import.meta.dirname, 'audio');
const OUT = join(ROOT, 'marketing/social/out/lists');
const W = 1080;
const H = 1920;
const FPS = 30;
const INK = '#141414';
const PAPER = '#F4F4F0';
const GOLD = '#F2C230';
const END_CARD = 2.2; // seconds after the voice ends
const COVER_T = 0.3; // the cover frame (Buffer thumbnailOffset)
const AUDIO_EXT = ['m4a', 'mp3', 'wav', 'aac', 'ogg', 'opus', 'webm', 'mp4', 'mov', 'caf'];
const TIER_COLOR: Record<Tier, string> = { S: '#FF7F7F', A: '#FFBF7F', B: '#FFDF7F', C: '#FFFF7F', D: '#BFFF7F' };
const TIERS: Tier[] = ['S', 'A', 'B', 'C', 'D'];

// --- helpers -------------------------------------------------------------------

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const easeOut = (k: number) => 1 - (1 - k) ** 3;
const easeInOut = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
function backOut(k: number): number {
  const c1 = 2.2, c3 = c1 + 1;
  return 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2;
}
const pop = (age: number, dur = 0.22) => (age < 0 ? 0 : age >= dur ? 1 : backOut(age / dur));
const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9']/g, '');

function registerFonts(): void {
  const fs = (pkg: string) => join(ROOT, 'node_modules/@fontsource', pkg, 'files');
  for (const w of [400, 600, 700, 800]) GlobalFonts.registerFromPath(join(fs('inter'), `inter-latin-${w}-normal.woff`), 'Inter');
  GlobalFonts.registerFromPath(join(fs('jetbrains-mono'), 'jetbrains-mono-latin-700-normal.woff'), 'Mono');
  GlobalFonts.registerFromPath(join(ROOT, 'scripts/social/rage/fonts/anton-latin-400-normal.woff'), 'Anton');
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

/** Ink-bordered card with a hard shadow (the site look). */
function card(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, fill: string, r = 14, shadow = 10): void {
  ctx.fillStyle = INK;
  roundRect(ctx, x + shadow, y + shadow, w, h, r);
  ctx.fill();
  ctx.fillStyle = fill;
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

function wrap(ctx: SKRSContext2D, text: string, maxW: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const w of text.split(' ')) {
    const probe = line ? `${line} ${w}` : w;
    if (ctx.measureText(probe.replaceAll('*', '')).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = probe;
  }
  if (line) lines.push(line);
  return lines;
}

/** Text that fits a box: shrinks until it takes at most `maxLines` lines. */
function fitText(ctx: SKRSContext2D, text: string, cx: number, cy: number, maxW: number, maxH: number, size: number, font: string, color: string, maxLines = 2): void {
  let s = size;
  let lines: string[] = [];
  for (; s > 14; s -= 2) {
    ctx.font = font === 'Anton' ? `${s}px Anton` : `${font} ${s}px Inter`;
    lines = wrap(ctx, text, maxW);
    if (lines.length <= maxLines && lines.length * s * 1.12 <= maxH && lines.every((l) => ctx.measureText(l).width <= maxW)) break;
  }
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lh = s * 1.12;
  lines.forEach((l, i) => ctx.fillText(l, cx, cy + (i - (lines.length - 1) / 2) * lh));
}

/** Meme caption: white fill, thick ink stroke, *words* in gold. */
function memeText(ctx: SKRSContext2D, text: string, cx: number, cy: number, size: number, maxW: number, fill = '#fff'): void {
  ctx.font = `${size}px Anton`;
  const lines = wrap(ctx, text, maxW);
  const lh = size * 1.08;
  let y = cy - ((lines.length - 1) * lh) / 2;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  let hi = false;
  for (const line of lines) {
    const segs: { s: string; hi: boolean }[] = [];
    for (const tok of line.split(/(\*)/)) {
      if (tok === '*') hi = !hi;
      else if (tok) segs.push({ s: tok, hi });
    }
    let x = cx - segs.reduce((a, s) => a + ctx.measureText(s.s).width, 0) / 2;
    ctx.textAlign = 'left';
    for (const s of segs) {
      ctx.lineWidth = size * 0.2;
      ctx.strokeStyle = INK;
      ctx.strokeText(s.s, x, y);
      ctx.fillStyle = s.hi ? GOLD : fill;
      ctx.fillText(s.s, x, y);
      x += ctx.measureText(s.s).width;
    }
    y += lh;
  }
}

function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(clamp(c + (amt > 0 ? (255 - c) * amt : c * amt), 0, 255));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

// --- timeline ------------------------------------------------------------------

interface Placed { item: ListItem; reveal: number; drop: number }
interface Chunk { words: Word[]; t0: number; t1: number }
interface Timeline { placed: Placed[]; chunks: Chunk[]; voiceEnd: number; duration: number; introEnd: number }

/** Finds `cue` (one or more words, in order) in the transcript at or after word `from`. */
function findCue(words: Word[], cue: string, from: number): number {
  const toks = cue.split(/\s+/).map(norm);
  for (let i = from; i < words.length; i++) {
    if (toks.every((tk, j) => words[i + j] && norm(words[i + j].w).startsWith(tk.replace(/s$/, '')))) return i;
  }
  return -1;
}

export function buildTimeline(list: List, words: Word[], voiceEnd: number): Timeline {
  const reveals: (number | null)[] = [];
  let cursor = 0;
  for (const it of list.items) {
    const i = findCue(words, it.cue, cursor);
    if (i < 0) {
      console.warn(`  cue "${it.cue}" (${it.name}) not heard; placing it by time`);
      reveals.push(null);
    } else {
      reveals.push(words[i].t0);
      cursor = i + 1;
    }
  }
  // Missing cues: interpolate between known neighbours (the list runs from ~12% to ~88% of the voice).
  const known = reveals.map((r, i) => [i, r] as const).filter(([, r]) => r !== null) as [number, number][];
  const anchors: [number, number][] = [[-1, voiceEnd * 0.1], ...known, [list.items.length, voiceEnd * 0.9]];
  const filled = reveals.map((r, i) => {
    if (r !== null) return r;
    const a = [...anchors].reverse().find(([j]) => j < i)!;
    const b = anchors.find(([j]) => j > i)!;
    return lerp(a[1], b[1], (i - a[0]) / (b[0] - a[0]));
  });
  const placed: Placed[] = list.items.map((item, i) => {
    const reveal = filled[i];
    const next = i + 1 < filled.length ? filled[i + 1] : voiceEnd;
    let drop = reveal + 0.35;
    if (list.kind === 'tier') {
      const said = words.find((w) => w.t0 > reveal && w.t0 < next && /^(tier|tiers|tear|tears|teir)$/.test(norm(w.w)));
      drop = said ? said.t1 : reveal + Math.min(2.5, 0.75 * (next - reveal));
      drop = Math.min(drop, next - 0.05);
    }
    return { item, reveal, drop };
  });
  // Caption chunks: break on sentence punctuation, a pause, or 4 words.
  const chunks: Chunk[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (cur.length) chunks.push({ words: cur, t0: cur[0].t0, t1: cur[cur.length - 1].t1 });
    cur = [];
  };
  words.forEach((w, i) => {
    const prev = words[i - 1];
    if (cur.length && (cur.length >= 4 || (prev && w.t0 - prev.t1 > 0.35))) flush();
    cur.push(w);
    if (/[.,?!:;]$/.test(w.w)) flush();
  });
  flush();
  chunks.forEach((c, i) => {
    const next = chunks[i + 1];
    c.t1 = next ? Math.min(next.t0, c.t1 + 0.6) : c.t1 + 0.4;
  });
  const introEnd = clamp((placed[0]?.reveal ?? 2) - 0.15, 0.9, 2.4);
  return { placed, chunks, voiceEnd, duration: voiceEnd + END_CARD, introEnd };
}

// --- drawing -------------------------------------------------------------------

const TITLE_BAR = { x: 40, y: 150, w: 1000, h: 170 };
const ROW = { x: 40, y: 560, h: 160, gap: 14, label: 150 };
const SLOT = { x: 40, y: 560, h: 150, gap: 18 };
const STAGE_Y = 990; // over the board: the bottom of the frame is under the apps' own UI
const CAPTION_Y = 445;

class Renderer {
  canvas = new Canvas(W, H);
  ctx = this.canvas.getContext('2d');
  list: List;
  tl: Timeline;
  wordmark: Image;
  constructor(list: List, tl: Timeline, wordmark: Image) {
    this.list = list;
    this.tl = tl;
    this.wordmark = wordmark;
  }

  paint(t: number): void {
    const { ctx, list, tl } = this;
    this.backdrop(t);
    // Intro: the cover card shrinks into the title bar.
    const k = easeInOut(clamp((t - (tl.introEnd - 0.45)) / 0.45));
    const boardIn = clamp((t - tl.introEnd + 0.2) / 0.35);
    ctx.save();
    ctx.globalAlpha = boardIn;
    ctx.translate(0, (1 - easeOut(boardIn)) * 60);
    if (list.kind === 'tier') this.tierBoard(t);
    else this.slots(t);
    ctx.restore();
    if (list.kind === 'tier') this.stage(t);
    this.title(k);
    if (t < tl.voiceEnd + 0.1) this.captions(t);
    if (t >= tl.voiceEnd + 0.2) this.endCard(t - tl.voiceEnd - 0.2);
  }

  backdrop(t: number): void {
    const { ctx, list } = this;
    const c = list.color;
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, W, H);
    const dark = shade(c, -0.25);
    ctx.fillStyle = dark;
    switch (list.backdrop) {
      case 'sunburst': {
        ctx.save();
        ctx.translate(W / 2, 760);
        ctx.rotate(t * 0.08);
        for (let i = 0; i < 18; i++) {
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, 2400, (i / 18) * Math.PI * 2, ((i + 0.5) / 18) * Math.PI * 2);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
        break;
      }
      case 'halftone':
        for (let y = 0; y < H; y += 36) for (let x = (y / 36) % 2 ? 18 : 0; x < W; x += 36) {
          const r = 4 + 9 * (y / H);
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      case 'stripes': {
        const off = (t * 40) % 120;
        ctx.save();
        ctx.rotate(-0.35);
        for (let x = -1200 + off; x < 2400; x += 120) ctx.fillRect(x, -400, 60, 3000);
        ctx.restore();
        break;
      }
      case 'grid':
        ctx.lineWidth = 4;
        ctx.strokeStyle = dark;
        for (let x = 0; x <= W; x += 90) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
        for (let y = (t * 30) % 90; y <= H; y += 90) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
        break;
      case 'checker':
        for (let y = 0; y < H; y += 135) for (let x = ((y / 135) % 2) * 135; x < W; x += 270) ctx.fillRect(x, y, 135, 135);
        break;
    }
  }

  /** The title: a big cover card at k=0, the slim title bar at k=1. */
  title(k: number): void {
    const { ctx, list } = this;
    const big = { x: 70, y: 620, w: 940, h: 640 };
    const x = lerp(big.x, TITLE_BAR.x, k), y = lerp(big.y, TITLE_BAR.y, k);
    const w = lerp(big.w, TITLE_BAR.w, k), h = lerp(big.h, TITLE_BAR.h, k);
    card(ctx, x, y, w, h, INK, 18, lerp(18, 10, k));
    ctx.lineWidth = 6;
    ctx.strokeStyle = GOLD;
    roundRect(ctx, x + 10, y + 10, w - 20, h - 20, 12);
    ctx.stroke();
    // Badge
    const bs = lerp(1, 0.55, k);
    ctx.save();
    ctx.translate(x + w / 2, y + lerp(0, -4, k));
    ctx.rotate(lerp(-0.05, 0, k));
    ctx.scale(bs, bs);
    ctx.font = '96px Anton';
    const bw = ctx.measureText(list.badge).width + 70;
    card(ctx, -bw / 2, -66, bw, 132, GOLD, 14, 8);
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(list.badge, 0, 4);
    ctx.restore();
    memeText(ctx, list.title, x + w / 2, y + lerp(h / 2 + 40, h / 2 + 22, k), lerp(150, 78, k), w - 80);
  }

  tierBoard(t: number): void {
    const { ctx, list, tl } = this;
    for (const [r, tier] of TIERS.entries()) {
      const y = ROW.y + r * (ROW.h + ROW.gap);
      card(ctx, ROW.x, y, 1000, ROW.h, '#2A2A2A', 10, 8);
      ctx.fillStyle = TIER_COLOR[tier];
      roundRect(ctx, ROW.x + 3, y + 3, ROW.label, ROW.h - 6, 8);
      ctx.fill();
      ctx.fillStyle = INK;
      ctx.font = '96px Anton';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tier, ROW.x + ROW.label / 2, y + ROW.h / 2 + 4);
      const inTier = list.items.filter((i) => i.tier === tier);
      inTier.forEach((it) => {
        const p = tl.placed.find((p) => p.item === it)!;
        if (t < p.drop + 0.3) return; // still on stage or flying
        const s = this.slotRect(it);
        const age = t - (p.drop + 0.3);
        ctx.save();
        ctx.translate(s.x + s.w / 2, s.y + s.h / 2);
        const sc = 1 + 0.12 * Math.max(0, 1 - age / 0.25) * Math.sin(Math.min(1, age / 0.25) * Math.PI);
        ctx.scale(sc, sc);
        this.tile(it, -s.w / 2, -s.h / 2, s.w, s.h);
        ctx.restore();
      });
    }
  }

  slotRect(it: ListItem): { x: number; y: number; w: number; h: number } {
    const inTier = this.list.items.filter((i) => i.tier === it.tier);
    const j = inTier.indexOf(it);
    const n = Math.max(3, inTier.length);
    const area = 1000 - ROW.label - 30;
    const w = (area - (n - 1) * 10) / n;
    const r = TIERS.indexOf(it.tier!);
    return { x: ROW.x + ROW.label + 15 + j * (w + 10), y: ROW.y + r * (ROW.h + ROW.gap) + 14, w, h: ROW.h - 28 };
  }

  tile(it: ListItem, x: number, y: number, w: number, h: number, big = false): void {
    card(this.ctx, x, y, w, h, PAPER, 10, big ? 12 : 6);
    fitText(this.ctx, it.name, x + w / 2, y + h / 2 + 2, w - (big ? 60 : 20), h - (big ? 40 : 14), big ? 96 : 46, big ? 'Anton' : '800', INK);
  }

  /** The item being ranked: pops in centre stage, then flies to its row. */
  stage(t: number): void {
    const { ctx, tl } = this;
    for (const p of tl.placed) {
      if (t < p.reveal || t >= p.drop + 0.3) continue;
      const bw = 820, bh = 220;
      const s = this.slotRect(p.item);
      const fly = easeInOut(clamp((t - p.drop) / 0.3));
      const sc = pop(t - p.reveal);
      const cx = lerp(W / 2, s.x + s.w / 2, fly), cy = lerp(STAGE_Y, s.y + s.h / 2, fly);
      const w = lerp(bw, s.w, fly), h = lerp(bh, s.h, fly);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(sc, sc);
      ctx.rotate(lerp(-0.03, 0, fly));
      this.tile(p.item, -w / 2, -h / 2, w, h, fly < 0.5);
      ctx.restore();
    }
  }

  /** Top 5: five slots, #1 on top, filled as each item is named. */
  slots(t: number): void {
    const { ctx, tl } = this;
    for (let rank = 1; rank <= 5; rank++) {
      const p = tl.placed.find((p) => p.item.rank === rank);
      const y = SLOT.y + (rank - 1) * (SLOT.h + SLOT.gap);
      const shown = p && t >= p.reveal;
      const current = shown && tl.placed.every((q) => q === p || t < q.reveal || q.reveal < p!.reveal);
      const fill = shown ? (rank === 1 ? GOLD : PAPER) : '#2A2A2A';
      const sc = shown ? 1 + 0.08 * Math.sin(clamp((t - p!.reveal) / 0.3) * Math.PI) : 1;
      ctx.save();
      ctx.translate(W / 2, y + SLOT.h / 2);
      ctx.scale(sc, sc);
      card(ctx, -500, -SLOT.h / 2, 1000, SLOT.h, fill, 12, current ? 14 : 8);
      if (current) {
        ctx.lineWidth = 8;
        ctx.strokeStyle = GOLD;
        roundRect(ctx, -508, -SLOT.h / 2 - 8, 1016, SLOT.h + 16, 16);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(-410, 0, 56, 0, Math.PI * 2);
      ctx.fillStyle = shown ? INK : '#444';
      ctx.fill();
      ctx.fillStyle = shown ? GOLD : '#888';
      ctx.font = '72px Anton';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(rank), -410, 4);
      if (shown) {
        ctx.save();
        ctx.globalAlpha = clamp((t - p!.reveal) / 0.15);
        ctx.textAlign = 'left';
        let s = 76;
        ctx.font = `${s}px Anton`;
        while (ctx.measureText(p!.item.name.toUpperCase()).width > 780 && s > 40) ctx.font = `${(s -= 4)}px Anton`;
        ctx.fillStyle = INK;
        ctx.fillText(p!.item.name.toUpperCase(), -330, 4);
        ctx.restore();
      } else {
        ctx.fillStyle = '#777';
        ctx.font = '76px Anton';
        ctx.textAlign = 'left';
        ctx.fillText('???', -330, 4);
      }
      ctx.restore();
    }
  }

  captions(t: number): void {
    const c = this.tl.chunks.find((c) => t >= c.t0 && t < c.t1);
    if (!c) return;
    const { ctx } = this;
    const size = 96;
    ctx.font = `${size}px Anton`;
    const text = c.words.map((w) => w.w.toUpperCase()).join(' ');
    const lines = wrap(ctx, text, 960);
    const sc = pop(t - c.t0, 0.12);
    ctx.save();
    ctx.translate(W / 2, CAPTION_Y);
    ctx.scale(lerp(0.85, 1, sc), lerp(0.85, 1, sc));
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.textAlign = 'left';
    let wi = 0;
    const lh = size * 1.1;
    lines.forEach((line, li) => {
      const toks = line.split(' ');
      let x = -ctx.measureText(line).width / 2;
      const y = (li - (lines.length - 1) / 2) * lh;
      for (const tok of toks) {
        const w = c.words[wi++];
        const on = w && t >= w.t0;
        ctx.lineWidth = size * 0.2;
        ctx.strokeStyle = INK;
        ctx.strokeText(tok, x, y);
        ctx.fillStyle = on ? GOLD : '#FFFFFF';
        ctx.fillText(tok, x, y);
        x += ctx.measureText(`${tok} `).width;
      }
    });
    ctx.restore();
  }

  endCard(age: number): void {
    const { ctx } = this;
    ctx.fillStyle = `rgba(20,20,20,${0.75 * clamp(age / 0.3)})`;
    ctx.fillRect(0, 0, W, H);
    const sc = pop(age, 0.3);
    ctx.save();
    ctx.translate(W / 2, 900);
    ctx.scale(sc, sc);
    card(ctx, -440, -260, 880, 520, PAPER, 22, 16);
    const iw = 700, ih = (this.wordmark.height / this.wordmark.width) * iw;
    ctx.drawImage(this.wordmark, -iw / 2, -150 - ih / 2, iw, ih);
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 54px Inter';
    ctx.fillText('Train your own mistakes', 0, 20);
    ctx.restore();
    ctx.save();
    ctx.translate(W / 2, 1300);
    const s2 = pop(age - 0.25, 0.25);
    ctx.scale(s2, s2);
    ctx.font = '92px Anton';
    const bw = ctx.measureText('LINK IN BIO').width + 80;
    card(ctx, -bw / 2, -70, bw, 140, '#E0241B', 14, 10);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LINK IN BIO', 0, 4);
    ctx.restore();
  }
}

// --- audio + pipeline ------------------------------------------------------------

function findAudio(id: string): string | null {
  for (const e of AUDIO_EXT) {
    const p = join(AUDIO, `${id}.${e}`);
    if (existsSync(p)) return p;
  }
  return null;
}

function probeDuration(path: string): number {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], { encoding: 'utf8' });
  const d = Number(r.stdout.trim());
  if (r.status !== 0 || !Number.isFinite(d)) throw new Error(`ffprobe could not read ${path}`);
  return d;
}

/** Placeholder transcript from the script at ~2.6 words/s, for --fake previews. */
function fakeWords(list: List): Word[] {
  const lines = [list.hook, ...list.items.map((i) => i.line), list.outro];
  const out: Word[] = [];
  let t = 0.3;
  for (const line of lines) {
    for (const w of line.split(/\s+/)) {
      const d = 0.16 + w.length * 0.035;
      out.push({ w, t0: t, t1: t + d });
      t += d + 0.06;
    }
    t += 0.35;
  }
  return out;
}

function soundtrack(list: List, tl: Timeline): Buffer {
  const cues: SfxCue[] = [];
  for (const p of tl.placed) {
    const top = p.item.tier === 'S' || p.item.rank === 1;
    cues.push({ t: p.reveal, kind: 'pop', gain: 0.8 });
    if (list.kind === 'tier') cues.push({ t: p.drop, kind: top ? 'ding' : 'whoosh', gain: 0.6 });
    else if (top) cues.push({ t: p.reveal + 0.05, kind: 'ding', gain: 0.6 });
  }
  cues.push({ t: tl.voiceEnd + 0.2, kind: 'whoosh', gain: 0.7 }, { t: tl.voiceEnd + 0.45, kind: 'pop', gain: 0.8 });
  return renderSoundtrack({ music: [], cues, ducks: [] }, tl.duration);
}

async function words(list: List, audio: string | null, fake: boolean): Promise<{ words: Word[]; voiceEnd: number }> {
  if (fake || !audio) {
    const w = fakeWords(list);
    return { words: w, voiceEnd: w[w.length - 1].t1 + 0.4 };
  }
  const cache = join(AUDIO, `${list.id}.words.json`);
  const voiceEnd = probeDuration(audio);
  if (existsSync(cache)) {
    return { words: JSON.parse(readFileSync(cache, 'utf8')), voiceEnd };
  }
  console.log(`  transcribing ${audio}…`);
  const w = await transcribe(audio);
  writeFileSync(cache, `${JSON.stringify(w, null, 1)}\n`);
  return { words: w, voiceEnd };
}

async function render(list: List, wordmark: Image, opts: { fake: boolean; sheet: boolean }): Promise<string> {
  const audio = findAudio(list.id);
  if (!audio && !opts.fake) throw new Error(`no recording for ${list.id} in ${AUDIO} (or pass --fake)`);
  const { words: ws, voiceEnd } = await words(list, audio, opts.fake);
  const tl = buildTimeline(list, ws, voiceEnd);
  const r = new Renderer(list, tl, wordmark);
  mkdirSync(OUT, { recursive: true });
  const sfx = join(OUT, `${list.id}.sfx.wav`);
  writeFileSync(sfx, soundtrack(list, tl));
  const mp4 = join(OUT, `${list.id}${opts.fake ? '-preview' : ''}.mp4`);
  const voiceIn = audio && !opts.fake ? ['-i', audio] : ['-f', 'lavfi', '-t', String(tl.duration), '-i', 'anullsrc=r=44100:cl=mono'];
  const ff = spawn('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', 'pipe:0',
    ...voiceIn,
    '-i', sfx,
    '-filter_complex',
    '[1:a]aresample=44100,highpass=f=70,loudnorm=I=-15:TP=-1.5:LRA=9[v];[2:a]volume=0.5[s];[v][s]amix=inputs=2:normalize=0:duration=longest[a]',
    '-map', '0:v', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k', '-t', String(tl.duration), '-movflags', '+faststart', mp4,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise<void>((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg ${c}`)))));
  const n = Math.round(tl.duration * FPS);
  const thumbs: Buffer[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / FPS;
    r.paint(t);
    if (!ff.stdin.write(Buffer.from(r.canvas.data()))) await new Promise((res) => ff.stdin.once('drain', res));
    if (i === Math.round(COVER_T * FPS)) writeFileSync(join(OUT, `${list.id}-cover.jpg`), await r.canvas.encode('jpeg', 85));
    if (opts.sheet && i % FPS === 0) thumbs.push(await r.canvas.encode('jpeg', 70));
  }
  ff.stdin.end();
  await done;
  if (opts.sheet) await contactSheet(thumbs, join(OUT, `${list.id}-sheet.jpg`));
  return mp4;
}

async function contactSheet(thumbs: Buffer[], path: string): Promise<void> {
  const cols = 8, tw = 216, th = 384;
  const rows = Math.ceil(thumbs.length / cols);
  const c = new Canvas(cols * tw, rows * (th + 30));
  const cx = c.getContext('2d');
  cx.fillStyle = '#222';
  cx.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < thumbs.length; i++) {
    cx.drawImage(await loadImage(thumbs[i]), (i % cols) * tw, Math.floor(i / cols) * (th + 30), tw, th);
    cx.fillStyle = '#fff';
    cx.font = '700 20px Inter';
    cx.fillText(`${i}s`, (i % cols) * tw + 6, Math.floor(i / cols) * (th + 30) + th + 22);
  }
  writeFileSync(path, await c.encode('jpeg', 80));
}

function scripts(): string {
  const out = ['# List video recording scripts', '', 'Record each one in a quiet room, phone ~20 cm away. Pause for a breath between lines.', 'Save as `scripts/social/lists/audio/<id>.m4a` (any audio format works).', ''];
  for (const l of LISTS) {
    out.push(`## ${l.id} (${l.kind === 'tier' ? 'tier list' : 'top 5'}): ${l.title.replaceAll('*', '')}`, '', l.hook, '');
    for (const i of l.items) out.push(i.line, '');
    out.push(l.outro, '', `Caption: ${l.caption}`, '');
  }
  return out.join('\n');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--scripts')) {
    process.stdout.write(scripts());
    return;
  }
  registerFonts();
  const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
  const fake = args.includes('--fake');
  const sheet = args.includes('--sheet');
  const lists = LISTS.filter((l) => (only ? l.id.startsWith(only) : fake || findAudio(l.id)));
  if (!lists.length) console.log(`no recordings in ${AUDIO} yet`);
  const wordmark = await loadImage(readFileSync(join(ROOT, 'scripts/social/assets/wordmark.png')));
  for (const l of lists) {
    const t0 = Date.now();
    console.log(l.id);
    const out = await render(l, wordmark, { fake, sheet });
    console.log(`${out} (${((Date.now() - t0) / 1000).toFixed(1)}s, cover at ${COVER_T * 1000} ms)`);
  }
}

await main();
