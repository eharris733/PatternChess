import { useMemo } from 'react';
import clsx from 'clsx';
import {
  ESTATES,
  KNIGHT_GRID,
  LAYER_ORDER,
  PRIZE_ICONS,
  itemIconPixels,
  knightPixels,
  rankBadgePixels,
  spritePixels,
  type PixelRun,
} from '../../lib/armoryArt';
import { SLOT_ART, itemById, loadoutFor, type Item } from '../../lib/equipment';
import { knightFace } from '../../lib/knightFace';
import { useMyAvatarParts } from '../knight/KnightBust';
import type { AvatarParts } from '../../lib/avatar';
import type { Prize } from '../../lib/journey';

/** Pixel runs as crisp SVG rects. Square; size it with className. */
export function PixelRuns({ runs, size, className, title }: { runs: readonly PixelRun[]; size: number; className?: string; title?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className={clsx('block', className)}
    >
      {title && <title>{title}</title>}
      {runs.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.color} />
      ))}
    </svg>
  );
}

/**
 * The player's knight in the gear it wears (src/lib/armoryArt.ts), with their
 * own face (src/lib/knightFace.ts; the classic face signed out). `banner`
 * draws the backdrop too.
 */
export function PixelKnight({ equipped, banner = true, className, title, faceOverride }: { equipped: readonly string[]; banner?: boolean; className?: string; title?: string; /** Face parts drawn over the player's own (the Baron sheet's preview of a locked option). */ faceOverride?: Partial<AvatarParts> | null }) {
  const own = useMyAvatarParts();
  const parts = useMemo(() => (own && faceOverride ? { ...own, ...faceOverride } : own), [own, faceOverride]);
  const runs = useMemo(() => {
    const items = equipped.map((id) => itemById(id)).filter((i): i is Item => !!i);
    const l = loadoutFor(items);
    const face = parts ? knightFace(parts) : undefined;
    return banner ? knightPixels(l, face) : knightPixels({ ...l, banner: null }, face);
  }, [equipped, banner, parts]);
  return <PixelRuns runs={runs} size={KNIGHT_GRID} className={className} title={title} />;
}

/** One item, cropped from its art. */
export function ItemIcon({ itemId, className }: { itemId: string; className?: string }) {
  const icon = useMemo(() => {
    const it = itemById(itemId);
    return it ? itemIconPixels(it.art, SLOT_ART[it.slot]) : null;
  }, [itemId]);
  if (!icon) return null;
  return <PixelRuns runs={icon.runs} size={icon.size} className={className} />;
}

const PRIZE_PIXELS = Object.fromEntries(Object.entries(PRIZE_ICONS).map(([k, v]) => [k, spritePixels(v.sprite, v.palette)]));
const ESTATE_PIXELS = Object.fromEntries(ESTATES.map((e) => [e.id, spritePixels(e.sprite, e.palette)]));

/** The picture for what a square holds. */
export function PrizeIcon({ prize, className }: { prize: Prize | null; className?: string }) {
  if (!prize) return <StartFlag className={className} />;
  if (prize.type === 'item') return <ItemIcon itemId={prize.id} className={className} />;
  const px = prize.type === 'estate' ? ESTATE_PIXELS[prize.id] : PRIZE_PIXELS[prize.type];
  if (!px) return null;
  return <PixelRuns runs={px.runs} size={px.size} className={className} />;
}

/** The start square's flag. */
export function StartFlag({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 12 12" shapeRendering="crispEdges" aria-hidden="true" className={clsx('block', className)}>
      <rect x="3" y="1" width="1" height="10" fill="#1C1612" />
      <rect x="4" y="1" width="6" height="1" fill="#1C1612" />
      <rect x="4" y="2" width="5" height="3" fill="#2F4FA0" />
      <rect x="9" y="2" width="1" height="3" fill="#1C1612" />
      <rect x="4" y="5" width="6" height="1" fill="#1C1612" />
      <rect x="1" y="11" width="5" height="1" fill="#1C1612" />
    </svg>
  );
}

/** A rank's shield badge (1-based). */
export function RankBadge({ rank, className, title }: { rank: number; className?: string; title?: string }) {
  const px = useMemo(() => rankBadgePixels(rank), [rank]);
  return <PixelRuns runs={px.runs} size={px.size} className={className} title={title} />;
}

export { LAYER_ORDER };
