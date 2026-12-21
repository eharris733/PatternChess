// Vertical clips from a long PatternChess video, in the style of the GM clip
// channels: hook title on top, the board, the facecam under it, and big
// word-by-word captions on the seam. Jump cuts come from the spec's segments.
//
//   node tools/clips/clip.ts tools/clips/smith-morra.json [--only id,id]
//
// Needs the source in data/clips/<videoId>/source.mp4 (yt-dlp, 1080p) and the
// captions from `npm run course:video -- <videoId>` (word timings come from
// captions.en-orig.json3). Output: data/clips/out/<id>.mp4, 1080×1920, 30 fps.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Canvas, GlobalFonts, loadImage, type Image, type SKRSContext2D } from '@napi-rs/canvas';

const REPO = resolve(dirname(new URL(import.meta.url).pathname), '..', '..');
const W = 1080, H = 1920, FPS = 30;
const END_CARD_S = 2.2;

type Rect = [x: number, y: number, w: number, h: number];
interface Layout { board: Rect; cam: Rect }
interface ClipSpec {
  id: string;
  video: string;
  /** Hook text; *word* is gold. \n breaks lines. */
  hook: string;
  /** "m:ss.s-m:ss.s" ranges, played in order. */
  segments: string[];
}
interface Spec {
  layouts: Record<string, Layout>;
  /** Caption fixes for words the auto captions mishear, lower-case keys. */
  fixes: Record<string, string>;
  endCard: { line1: string; line2: string };
  clips: ClipSpec[];
}

// Site palette (scripts/social/timeline.ts COLORS): paper, ink, gold.
const BG = '#f4f4f0', CREAM = '#1a1a1a', GOLD = '#8B6914';
const DISPLAY = 'Barlow Condensed', CAPTION = 'TikTok Sans';
GlobalFonts.registerFromPath(join(REPO, 'tools/clips/fonts/BarlowCondensed-Black.ttf'), DISPLAY);
GlobalFonts.registerFromPath(join(REPO, 'tools/clips/fonts/TikTokSans-SemiBold.ttf'), CAPTION);

// --- layout (output pixels) ---------------------------------------------------
const HOOK_TOP = 140, HOOK_BOTTOM = 375;
const BOARD: Rect = [90, 390, 900, 900];
const CAM: Rect = [0, 1440, 1080, 480]; // bottom sits under the Shorts UI
const CAPTION_Y = 1366; // centre of the paper band between board and cam

const sec = (s: string): number => {
  const [m, rest] = s.split(':');
  return Number(m) * 60 + Number(rest);
};

interface Word { t: number; text: string }

function loadWords(video: string, fixes: Record<string, string>): Word[] {
  const raw = JSON.parse(readFileSync(join(REPO, 'data/course-video', video, 'captions.en-orig.json3'), 'utf8'));
  const out: Word[] = [];
  for (const e of raw.events ?? []) {
    for (const s of e.segs ?? []) {
      const text = String(s.utf8 ?? '').trim();
      if (!text || text.startsWith('[')) continue;
      out.push({ t: (e.tStartMs + (s.tOffsetMs ?? 0)) / 1000, text });
    }
  }
  const FILLER = /^(um+|uh+|mhm|hmm)[,.]?$/i;
  return out
    .filter((w) => !FILLER.test(w.text))
    .map((w) => {
      const m = w.text.match(/^(.*?)([.,!?"]*)$/)!;
      const fixed = fixes[m[1].toLowerCase()];
      return fixed ? { ...w, text: fixed + m[2] } : w;
    });
}

interface Cue { start: number; end: number; words: Word[] }

/** Clip-time cues of up to 3 words, broken at punctuation and pauses. */
function buildCues(words: Word[], segs: [number, number][]): Cue[] {
  const mapped: { t: number; end: number; text: string }[] = [];
  let offset = 0;
  for (const [a, b] of segs) {
    const inSeg = words.filter((w) => w.t >= a && w.t < b);
    inSeg.forEach((w, i) => {
      const next = inSeg[i + 1]?.t ?? b;
      mapped.push({ t: offset + w.t - a, end: offset + Math.min(next, w.t + 1.2) - a, text: w.text });
    });
    offset += b - a;
  }
  const cues: Cue[] = [];
  let cur: typeof mapped = [];
  const flush = () => {
    if (!cur.length) return;
    cues.push({ start: cur[0].t, end: cur[cur.length - 1].end, words: cur.map((w) => ({ t: w.t, text: w.text })) });
    cur = [];
  };
  for (let i = 0; i < mapped.length; i++) {
    const w = mapped[i];
    if (cur.length && w.t - cur[cur.length - 1].end > 0.5) flush();
    cur.push(w);
    const chars = cur.reduce((n, x) => n + x.text.length + 1, 0);
    if (cur.length >= 3 || /[.,!?]$/.test(w.text) || chars > 16) flush();
  }
  flush();
  // Hold each cue until the next one starts (no flicker between words).
  for (let i = 0; i < cues.length - 1; i++) {
    if (cues[i + 1].start - cues[i].end < 0.6) cues[i].end = cues[i + 1].start;
  }
  return cues;
}

// --- drawing --------------------------------------------------------------------
function drawHook(ctx: SKRSContext2D, hook: string): void {
  const lines = hook.split('\n');
  let size = 112;
  const fit = () => {
    ctx.font = `${size}px "${DISPLAY}"`;
    return Math.max(...lines.map((l) => ctx.measureText(l.replaceAll('*', '').toUpperCase()).width));
  };
  while (fit() > W - 100 && size > 60) size -= 4;
  const lh = size * 1.0;
  const top = (HOOK_TOP + HOOK_BOTTOM) / 2 - (lh * lines.length) / 2 + lh * 0.82;
  ctx.textBaseline = 'alphabetic';
  lines.forEach((line, i) => {
    const parts = line.toUpperCase().split(/(\*[^*]+\*)/).filter(Boolean);
    const total = ctx.measureText(line.replaceAll('*', '').toUpperCase()).width;
    let x = (W - total) / 2;
    for (const p of parts) {
      const gold = p.startsWith('*');
      const t = p.replaceAll('*', '');
      ctx.fillStyle = gold ? GOLD : CREAM;
      ctx.fillText(t, x, top + i * lh);
      x += ctx.measureText(t).width;
    }
  });
}

function drawStatic(ctx: SKRSContext2D, hook: string, wordmark: Image): void {
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, BOARD[1]);
  const wmH = 52, wmW = Math.round((wmH * wordmark.width) / wordmark.height);
  ctx.drawImage(wordmark, (W - wmW) / 2, 70, wmW, wmH);
  drawHook(ctx, hook);
  // Side bars beside the board, and the caption band.
  ctx.fillStyle = BG;
  ctx.fillRect(0, BOARD[1], BOARD[0], BOARD[3]);
  ctx.fillRect(BOARD[0] + BOARD[2], BOARD[1], W - BOARD[0] - BOARD[2], BOARD[3]);
  ctx.fillRect(0, BOARD[1] + BOARD[3], W, CAM[1] - BOARD[1] - BOARD[3]);
}

function drawCaption(ctx: SKRSContext2D, cue: Cue, t: number): void {
  const size = 80;
  ctx.font = `${size}px "${CAPTION}"`;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const texts = cue.words.map((w) => w.text.toUpperCase());
  const gap = size * 0.32;
  const widths = texts.map((s) => ctx.measureText(s).width);
  const total = widths.reduce((a, b) => a + b, 0) + gap * (texts.length - 1);
  const scale = total > W - 80 ? (W - 80) / total : 1;
  ctx.save();
  ctx.translate(W / 2, CAPTION_Y);
  ctx.scale(scale, scale);
  let x = -total / 2;
  let active = 0;
  cue.words.forEach((w, i) => { if (t >= w.t) active = i; });
  texts.forEach((s, i) => {
    const pop = i === active ? 1.04 : 1;
    ctx.save();
    ctx.translate(x + widths[i] / 2, 0);
    ctx.scale(pop, pop);
    ctx.fillStyle = i === active ? GOLD : CREAM;
    ctx.fillText(s, -widths[i] / 2, 0);
    ctx.restore();
    x += widths[i] + gap;
  });
  ctx.restore();
}

function drawEndCard(ctx: SKRSContext2D, k: number, wordmark: Image, card: Spec['endCard']): void {
  ctx.fillStyle = `rgba(244,244,240,${0.94 * k})`;
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = k;
  const wmW = 760, wmH = Math.round((wmW * wordmark.height) / wordmark.width);
  ctx.drawImage(wordmark, (W - wmW) / 2, 760 - wmH, wmW, wmH);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = CREAM;
  ctx.font = `84px "${DISPLAY}"`;
  ctx.fillText(card.line1.toUpperCase(), W / 2, 900);
  ctx.fillStyle = GOLD;
  ctx.font = `96px "${DISPLAY}"`;
  ctx.fillText(card.line2.toUpperCase(), W / 2, 1010);
  ctx.textAlign = 'left';
  ctx.globalAlpha = 1;
}

// --- render -----------------------------------------------------------------------
async function renderClip(spec: Spec, clip: ClipSpec, outDir: string, wordmark: Image): Promise<number> {
  const layout = spec.layouts[clip.video];
  const segs = clip.segments.map((s) => s.split('-').map(sec) as [number, number]);
  const body = segs.reduce((n, [a, b]) => n + (b - a), 0);
  const dur = body + END_CARD_S;
  const cues = buildCues(loadWords(clip.video, spec.fixes), segs);
  const src = join(REPO, 'data/clips', clip.video, 'source.mp4');
  const out = join(outDir, `${clip.id}.mp4`);

  const [bx, by, bw, bh] = layout.board;
  const [cx, cy, cw, ch] = layout.cam;
  const parts: string[] = [];
  // One fast-seeked input per segment, so nothing before it is decoded.
  segs.forEach(([a, b], i) => {
    parts.push(`[${i}:v]trim=0:${(b - a).toFixed(3)},setpts=PTS-STARTPTS,fps=${FPS}[v${i}]`);
    parts.push(`[${i}:a]atrim=0:${(b - a).toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=0.04,afade=t=out:st=${(b - a - 0.06).toFixed(3)}:d=0.06[a${i}]`);
  });
  const n = segs.length;
  parts.push(`${segs.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${n}:v=1:a=1[cv][ca]`);
  parts.push(`[cv]tpad=stop_mode=clone:stop_duration=${END_CARD_S},split=2[s1][s2]`);
  parts.push(`[s1]crop=${bw}:${bh}:${bx}:${by},scale=${BOARD[2]}:${BOARD[3]}:flags=lanczos[board]`);
  // Fill the cam band's width: scale to the band width, crop the height to fit.
  parts.push(`[s2]crop=${cw}:${ch}:${cx}:${cy},scale=${CAM[2]}:-2:flags=lanczos,crop=${CAM[2]}:${CAM[3]}:0:(ih-${CAM[3]})/3[cam]`);
  parts.push(`color=c=${BG}:s=${W}x${H}:r=${FPS}:d=${dur.toFixed(3)}[bg]`);
  parts.push(`[bg][board]overlay=${BOARD[0]}:${BOARD[1]}:shortest=1[b1]`);
  parts.push(`[b1][cam]overlay=${CAM[0]}:${CAM[1]}[b2]`);
  parts.push(`[${n}:v]format=rgba[ov]`);
  parts.push(`[b2][ov]overlay=0:0:format=auto,format=yuv420p[vout]`);
  parts.push(`[ca]apad=pad_dur=${END_CARD_S},loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]`);

  const ff = spawn('ffmpeg', [
    '-v', 'error', '-y',
    ...segs.flatMap(([a, b]) => ['-ss', a.toFixed(3), '-t', (b - a + 0.5).toFixed(3), '-i', src]),
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', 'pipe:0',
    '-filter_complex', parts.join(';'),
    '-map', '[vout]', '-map', '[aout]',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-profile:v', 'high', '-movflags', '+faststart',
    '-c:a', 'aac', '-b:a', '160k', '-t', dur.toFixed(3), out,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise<void>((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exited ${c}`)))));

  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext('2d');
  const base = new Canvas(W, H);
  drawStatic(base.getContext('2d'), clip.hook, wordmark);
  const frames = Math.ceil(dur * FPS);
  let last = '';
  let buf: Buffer | null = null;
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    const cue = cues.find((c) => t >= c.start && t < c.end);
    const active = cue ? cue.words.filter((w) => t >= w.t).length : -1;
    const endK = Math.min(1, Math.max(0, (t - body) / 0.35));
    const key = `${cue?.start ?? -1}:${active}:${endK.toFixed(2)}`;
    if (key !== last || !buf) {
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(base, 0, 0);
      if (cue && t < body) drawCaption(ctx, cue, t);
      if (endK > 0) drawEndCard(ctx, endK, wordmark, spec.endCard);
      buf = Buffer.from(ctx.getImageData(0, 0, W, H).data.buffer);
      last = key;
    }
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  await done;
  return dur;
}

const { values: a, positionals } = parseArgs({ allowPositionals: true, options: { only: { type: 'string' } } });
if (!positionals[0]) {
  console.log('node tools/clips/clip.ts <spec.json> [--only id,id]');
  process.exit(1);
}
const spec = JSON.parse(readFileSync(resolve(positionals[0]), 'utf8')) as Spec;
const only = a.only?.split(',');
const outDir = join(REPO, 'data/clips/out');
mkdirSync(outDir, { recursive: true });
const wordmark = await loadImage(readFileSync(join(REPO, 'scripts/social/assets/wordmark.png')));
for (const clip of spec.clips) {
  if (only && !only.includes(clip.id)) continue;
  const d = await renderClip(spec, clip, outDir, wordmark);
  console.log(`${join(outDir, clip.id)}.mp4  ${d.toFixed(1)}s`);
}
