import { useMemo } from 'react';
import clsx from 'clsx';
import { resolveAvatar, type AvatarParts } from '../../lib/avatar';
import { bustWithFace, knightWithFace } from '../../lib/knightFace';
import { KNIGHT_GRID, type PixelRun } from '../../lib/armoryArt';
import { itemById, loadoutFor, type Item } from '../../lib/equipment';
import { useAuth } from '../../auth/useAuth';
import { useSupporter } from '../../hooks/useSupporter';
import { useMyLook } from '../../hooks/useMyLook';

function Runs({ runs, size, className, title }: { runs: readonly PixelRun[]; size: number; className?: string; title?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className={clsx('block h-full w-full', className)}
    >
      {title && <title>{title}</title>}
      {runs.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.color} />
      ))}
    </svg>
  );
}

const loadoutOf = (ids: readonly string[]) => loadoutFor(ids.map((id) => itemById(id)).filter((i): i is Item => !!i));

export interface KnightBustProps {
  /** Avatar parts: the knight's face (src/lib/knightFace.ts). */
  parts: AvatarParts;
  /** Shown item ids (worn minus hidden slots). */
  loadout?: readonly string[];
  /** Barons get the gold frame and the dark ground. */
  baron?: boolean;
  /** `frame` draws the ink (or Baron gold) border; `none` leaves styling to className. */
  frame?: 'frame' | 'none';
  className?: string;
  title?: string;
}

/**
 * The knight's bust: head and shoulders of the player's knight, wearing their
 * face and their shown gear. The one picture of a player everywhere (sidebar,
 * phone header, profile, leaderboards). Square; size it with className.
 */
export function KnightBust({ parts, loadout = [], baron = false, frame = 'frame', className, title }: KnightBustProps) {
  const key = loadout.join(',');
  const px = useMemo(() => bustWithFace(loadoutOf(key ? key.split(',') : []), parts, baron), [key, parts, baron]);
  return (
    <span
      className={clsx(
        'relative block shrink-0 overflow-hidden',
        frame === 'frame' && (baron ? 'border-[3px] border-gold-dark' : 'border-2 border-text-primary'),
        className,
      )}
      data-baron={baron || undefined}
      data-testid="knight-bust"
    >
      <Runs runs={px.runs} size={px.size} title={title} />
    </span>
  );
}

/** The whole knight with a face (the Face picker's preview, the armory). */
export function FacedKnight({ parts, loadout = [], banner = true, className, title }: { parts: AvatarParts; loadout?: readonly string[]; banner?: boolean; className?: string; title?: string }) {
  const key = loadout.join(',');
  const runs = useMemo(() => {
    const l = loadoutOf(key ? key.split(',') : []);
    return knightWithFace(banner ? l : { ...l, banner: null }, parts);
  }, [key, parts, banner]);
  return <Runs runs={runs} size={KNIGHT_GRID} className={className} title={title} />;
}

/** The signed-in player's own avatar parts (theirs, or the default generated from their id); null signed out. */
export function useMyAvatarParts(): AvatarParts | null {
  const { profile, user } = useAuth();
  const uid = profile?.id ?? user?.id ?? null;
  return useMemo(() => (uid ? resolveAvatar(profile?.avatar ?? null, uid) : null), [profile?.avatar, uid]);
}

const SIGNED_OUT = resolveAvatar(null, 'player');

/** The signed-in player's bust: their face, their shown gear, the gold frame while they're a Baron. */
export function MyKnightBust({ className, title, frame = 'frame' }: { className?: string; title?: string; frame?: 'frame' | 'none' }) {
  const parts = useMyAvatarParts() ?? SIGNED_OUT;
  const { isSupporter } = useSupporter();
  const look = useMyLook();
  return <KnightBust parts={parts} loadout={look.data ?? []} baron={isSupporter} frame={frame} className={className} title={title} />;
}
