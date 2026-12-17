/**
 * What the player is working on in /openings (2026-12-16 review, item 6),
 * stored in `profiles.opening_focus` (0026): openings marked "Working on"
 * and openings left out of the daily plan. Keys are `<family>|w` /
 * `<family>|b` (the opening family from the board classifier plus the
 * player's colour). Pure, shared with the server (`profile.update` validates
 * with `sanitizeOpeningFocus`).
 *
 * NULL means "never chosen": /openings then writes the lowest-scoring of the
 * top four as the first "Working on" pick (`defaultOpeningFocus`), and until
 * that happens every opening counts as in the plan with no priority.
 */

export type OpeningColorCode = 'w' | 'b';

export interface OpeningFocus {
  working: string[];
  out: string[];
}

/** Longest list stored per field: far more openings than anyone plays. */
export const MAX_FOCUS_KEYS = 40;
/** Family names come from the opening book; this is generous. */
const MAX_KEY_LENGTH = 120;

export function openingKey(family: string, color: 'white' | 'black' | OpeningColorCode): string {
  const c = color === 'white' || color === 'w' ? 'w' : 'b';
  return `${family}|${c}`;
}

function validKey(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > MAX_KEY_LENGTH) return false;
  const bar = v.lastIndexOf('|');
  if (bar <= 0) return false;
  const c = v.slice(bar + 1);
  return (c === 'w' || c === 'b') && v.slice(0, bar).trim().length > 0;
}

function keyList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter(validKey))].slice(0, MAX_FOCUS_KEYS);
}

/**
 * Normalize a stored or client-sent focus: valid keys only, no duplicates,
 * each list capped, and an opening left out of the plan is never also
 * "Working on". Null when the value isn't an object at all.
 */
export function sanitizeOpeningFocus(v: unknown): OpeningFocus | null {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const raw = v as Record<string, unknown>;
  const out = keyList(raw.out);
  const outSet = new Set(out);
  const working = keyList(raw.working).filter((k) => !outSet.has(k));
  return { working, out };
}

/** A card's state in the focus. */
export type OpeningFocusState = 'working' | 'in' | 'out';

export function focusStateOf(focus: OpeningFocus | null, key: string): OpeningFocusState {
  if (!focus) return 'in';
  if (focus.out.includes(key)) return 'out';
  return focus.working.includes(key) ? 'working' : 'in';
}

/** The focus with one opening moved to `state` (Working on / in the plan / left out). */
export function withFocusState(focus: OpeningFocus | null, key: string, state: OpeningFocusState): OpeningFocus {
  const base = focus ?? { working: [], out: [] };
  const working = base.working.filter((k) => k !== key);
  const out = base.out.filter((k) => k !== key);
  if (state === 'working') working.push(key);
  if (state === 'out') out.push(key);
  return { working: working.slice(-MAX_FOCUS_KEYS), out: out.slice(-MAX_FOCUS_KEYS) };
}

/**
 * The first pick for a player who never chose: the lowest-scoring of the top
 * openings (ties go to the more-played one, which comes first in `top`).
 */
export function defaultOpeningFocus(top: readonly { key: string; score: number }[]): OpeningFocus | null {
  let pick: { key: string; score: number } | null = null;
  for (const o of top) if (!pick || o.score < pick.score) pick = o;
  return pick ? { working: [pick.key], out: [] } : null;
}

/** What an opening drill needs to be placed: its stored family and position. */
export interface OpeningDrillLike {
  drillData?: unknown;
  fen: string;
  sideToMove: string;
}

/** An opening drill's key: the family stored with the drill and the side the player had. */
export function drillOpeningKey(d: OpeningDrillLike): string | null {
  const data = d.drillData as { openingFamily?: unknown } | null | undefined;
  const family = data && typeof data.openingFamily === 'string' ? data.openingFamily : null;
  if (!family) return null;
  // The FEN's side to move is the player's side (drillSide); the column is a fallback.
  const turn = d.fen.trim().split(/\s+/)[1];
  const side = turn === 'w' || turn === 'b' ? turn : d.sideToMove === 'white' || d.sideToMove === 'w' ? 'w' : 'b';
  return openingKey(family, side);
}

/**
 * The plan's Openings step: drills of openings left out of the plan never
 * show up, and drills of openings the player is working on come first (the
 * rest keep their order). Drills with no known opening stay in the plan.
 */
export function planOpeningDrills<T extends OpeningDrillLike>(
  drills: readonly T[],
  focus: OpeningFocus | null,
): T[] {
  if (!focus) return [...drills];
  const out = new Set(focus.out);
  const working = new Set(focus.working);
  const kept = drills.filter((d) => {
    const k = drillOpeningKey(d);
    return !k || !out.has(k);
  });
  const first: T[] = [];
  const rest: T[] = [];
  for (const d of kept) {
    const k = drillOpeningKey(d);
    (k && working.has(k) ? first : rest).push(d);
  }
  return [...first, ...rest];
}
