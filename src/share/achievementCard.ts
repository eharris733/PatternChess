/** 1200×630 branded "Achievement unlocked" card (Open Graph proportions). */
import {
  GOLD_DARK,
  GOLD_LIGHT,
  SITE_LABEL,
  readShareTheme,
  canvasToBlob,
  drawBrandMark,
  drawFooter,
  loadShareFonts,
} from './boardCanvas';
import type { AvatarParts } from '../lib/avatar';
import { bustWithFace } from '../lib/knightFace';
import { itemById, loadoutFor, type Item } from '../lib/equipment';

const W = 1200;
const H = 630;
const FOOTER = 90;
const MONO = '"JetBrains Mono", "JetBrains Mono Fallback", ui-monospace, monospace';
const SANS = 'Inter, "Inter Fallback", system-ui, sans-serif';

export interface AchievementCardInput {
  title: string;
  description: string;
  categoryLabel: string;
  /** Player label (handle or first name); omitted when unknown. */
  playerLabel?: string | null;
  /** Flair title shown next to the player label. */
  flairTitle?: string | null;
  /** The player's avatar parts: their knight's bust is drawn beside their name. */
  avatar?: AvatarParts | null;
  /** Item ids the knight shows (worn minus hidden), drawn on the bust. */
  loadout?: readonly string[];
  /** A Baron's bust gets the gold frame and the dark ground. */
  baron?: boolean;
  /** "Only 4% of players have this" (achievements.rarity); omitted when unknown. */
  rarityLine?: string | null;
}

/** The knight's bust (src/lib/knightFace.ts) at (x, y), `size` px square. */
export function drawKnightBust(
  ctx: { fillStyle: unknown; fillRect(x: number, y: number, w: number, h: number): void },
  parts: AvatarParts,
  loadout: readonly string[],
  baron: boolean,
  x: number,
  y: number,
  size: number,
): void {
  const items = loadout.map((id) => itemById(id)).filter((i): i is Item => !!i);
  const bust = bustWithFace(loadoutFor(items), parts, baron);
  const unit = size / bust.size;
  for (const r of bust.runs) {
    ctx.fillStyle = r.color;
    // +0.5 px overlap hides seams between runs when scaled.
    ctx.fillRect(x + r.x * unit, y + r.y * unit, r.w * unit + 0.5, unit + 0.5);
  }
}

/** Word-wraps `text` into at most `maxLines` lines that fit `maxWidth`. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= maxWidth || !line) {
      line = next;
    } else {
      lines.push(line);
      line = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

export async function renderAchievementCard(input: AchievementCardInput): Promise<Blob> {
  await loadShareFonts();
  const scale = 1;
  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  const theme = readShareTheme();
  const INK = theme.ink;
  const PAPER = theme.paper;

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);

  // Left panel: a quiet board pattern behind the big brand mark.
  const panel = H - FOOTER;
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, panel, panel);
  const cell = panel / 8;
  ctx.fillStyle = 'rgba(244, 244, 240, 0.05)';
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2 === 0) ctx.fillRect(c * cell, r * cell, cell, cell);
  drawBrandMark(ctx, panel * 0.2, panel * 0.2, panel * 0.6);

  // Right: copy.
  const x = panel + 64;
  const maxW = W - x - 64;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  ctx.fillStyle = GOLD_DARK;
  ctx.font = `700 26px ${MONO}`;
  ctx.fillText('ACHIEVEMENT UNLOCKED', x, 130);

  ctx.fillStyle = INK;
  ctx.font = `800 76px ${SANS}`;
  const titleLines = wrap(ctx, input.title, maxW, 2);
  titleLines.forEach((l, i) => ctx.fillText(l, x, 220 + i * 84));
  let y = 220 + (titleLines.length - 1) * 84 + 64;

  ctx.fillStyle = INK;
  ctx.globalAlpha = 0.85;
  ctx.font = `400 32px ${SANS}`;
  for (const l of wrap(ctx, input.description, maxW, input.rarityLine ? 2 : 3)) {
    ctx.fillText(l, x, y);
    y += 44;
  }
  if (input.rarityLine) {
    ctx.globalAlpha = 1;
    ctx.fillStyle = GOLD_DARK;
    ctx.font = `700 26px ${MONO}`;
    ctx.fillText(input.rarityLine.toUpperCase(), x, y + 8);
  }

  ctx.globalAlpha = 1;
  ctx.fillStyle = INK;
  ctx.fillRect(x, H - FOOTER - 92, 60, 4);
  ctx.font = `700 24px ${MONO}`;
  const who = [input.playerLabel, input.flairTitle].filter(Boolean).join(' · ');
  let whoX = x;
  if (input.avatar) {
    const s = 56;
    const frame = input.baron ? 4 : 3;
    ctx.fillStyle = input.baron ? GOLD_DARK : INK;
    ctx.fillRect(x - frame, H - FOOTER - 76 - frame, s + frame * 2, s + frame * 2);
    drawKnightBust(ctx, input.avatar, input.loadout ?? [], !!input.baron, x, H - FOOTER - 76, s);
    whoX = x + s + 18;
    ctx.fillStyle = INK;
  }
  if (!who) {
    ctx.fillText(input.categoryLabel.toUpperCase(), whoX, H - FOOTER - 40);
  } else {
    // The name never runs into the category (audit 4.14): the name shrinks,
    // then ends in "…", and the category goes when there's no room for both.
    const right = W - 64;
    const gap = 28;
    const category = input.categoryLabel.toUpperCase();
    const categoryW = ctx.measureText(category).width;
    const name = who.toUpperCase();
    const room = (withCategory: boolean) => right - whoX - (withCategory ? categoryW + gap : 0);
    let size = 24;
    const fits = (w: number) => {
      ctx.font = `700 ${size}px ${MONO}`;
      return ctx.measureText(name).width <= w;
    };
    while (size > 18 && !fits(room(true))) size -= 1;
    const withCategory = fits(room(true)) || room(true) > 240;
    ctx.font = `700 ${size}px ${MONO}`;
    ctx.fillText(ellipsize(ctx, name, room(withCategory)), whoX, H - FOOTER - 40);
    if (withCategory) {
      ctx.font = `700 24px ${MONO}`;
      ctx.fillStyle = GOLD_LIGHT;
      ctx.textAlign = 'right';
      ctx.fillText(category, right, H - FOOTER - 40);
      ctx.textAlign = 'left';
    }
  }

  drawFooter(ctx, H - FOOTER, W, FOOTER, `TRAIN YOUR BLUNDERS · ${SITE_LABEL}`, theme);
  return canvasToBlob(canvas);
}

/** `text` cut to `maxW` with "…" (the current font). */
function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}
