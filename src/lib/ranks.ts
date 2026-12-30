/**
 * The knight's ranks (2026-12-29, Baron phase 2): twelve ranks everyone earns
 * by training, from Peasant to Blade of the Board. Each needs lifetime
 * positions trained (`profile.trainingTotals.positions`, the daily goal's
 * count, the same metric as /path) AND active days, about 1.65× the last
 * rank, so no player holds the top ranks yet (the most-trained player sat at
 * rank 8 when this shipped). Barons are a tag on top of rank, never a rank.
 * `RANKS` is the only source of rank names and thresholds; the server pays
 * each rank's purse from the same table (functions/_shared/rpc/gold.ts).
 *
 * Renown (2026-12-29, Baron round 2): past the top rank, every RENOWN_STEP
 * more lifetime positions earns a Renown star, without end ("Blade of the
 * Board ★3"). Each star pays RENOWN_PURSE, once, like a rank purse.
 */

export interface Rank {
  /** 1-based rank number (Peasant = 1): the stable id. Translations key on it (`label.rank.<n>`), never on the name. */
  n: number;
  /** English name (renamed 2026-12-29; translated via the `rank` label family, keyed by `n`). */
  name: string;
  /** Lifetime positions trained to hold it. */
  positions: number;
  /** Distinct days trained to hold it. */
  activeDays: number;
}

export const RANKS: readonly Rank[] = [
  { n: 1, name: 'Peasant', positions: 0, activeDays: 0 },
  { n: 2, name: 'Page', positions: 25, activeDays: 2 },
  { n: 3, name: 'Squire', positions: 75, activeDays: 4 },
  { n: 4, name: 'Sellsword', positions: 175, activeDays: 7 },
  { n: 5, name: 'Knight', positions: 350, activeDays: 12 },
  { n: 6, name: 'Vanguard', positions: 650, activeDays: 20 },
  { n: 7, name: 'Banneret', positions: 1100, activeDays: 35 },
  { n: 8, name: 'Captain', positions: 1800, activeDays: 55 },
  { n: 9, name: 'Warden', positions: 3000, activeDays: 90 },
  { n: 10, name: 'Champion', positions: 5000, activeDays: 150 },
  { n: 11, name: 'Juggernaut', positions: 8000, activeDays: 240 },
  { n: 12, name: 'Blade of the Board', positions: 13000, activeDays: 365 },
] as const;

/** Positions per Renown star past the top rank. */
export const RENOWN_STEP = 2000;
/** Gold each Renown star pays (once per star, on the server). */
export const RENOWN_PURSE = 1500;

/** "Blade of the Board ★3": a rank name with its Renown stars (just the name below the first star). */
export function withRenown(name: string, renown: number): string {
  return renown > 0 ? `${name} ★${renown}` : name;
}

/** The label-family id of a rank (`t.label('rank', rankId(r), r.name)`). */
export function rankId(r: Pick<Rank, 'n'>): string {
  return String(r.n);
}

export interface TrainingTotalsLike {
  positions: number;
  activeDays: number;
}

export interface RankProgress {
  current: Rank;
  /** 1-based rank number (Peasant = 1). */
  number: number;
  next: Rank | null;
  /** Positions still needed for the next rank (0 at the top or once met). */
  positionsToNext: number;
  /** Active days still needed for the next rank (0 at the top or once met). */
  daysToNext: number;
  /** 0..1 toward the next rank: the slower of the two requirements. At the top: toward the next Renown star. */
  fraction: number;
  /** Renown stars earned past the top rank (0 below it). */
  renown: number;
  /** At the top rank: positions still needed for the next Renown star (0 below the top). */
  positionsToRenown: number;
}

/** The rank a player holds: the highest whose positions and days are both met. */
export function rankFor(totals: TrainingTotalsLike): RankProgress {
  // An older server (or a partial read) may leave a field out: count it as 0.
  const t = { positions: Number(totals.positions) || 0, activeDays: Number(totals.activeDays) || 0 };
  let i = 0;
  while (i + 1 < RANKS.length && t.positions >= RANKS[i + 1].positions && t.activeDays >= RANKS[i + 1].activeDays) i++;
  const current = RANKS[i];
  const next = RANKS[i + 1] ?? null;
  if (!next) {
    const past = Math.max(0, t.positions - current.positions);
    const renown = Math.floor(past / RENOWN_STEP);
    const into = past - renown * RENOWN_STEP;
    return {
      current,
      number: i + 1,
      next: null,
      positionsToNext: 0,
      daysToNext: 0,
      fraction: into / RENOWN_STEP,
      renown,
      positionsToRenown: RENOWN_STEP - into,
    };
  }
  const part = (have: number, from: number, to: number) => (to > from ? Math.min(1, Math.max(0, (have - from) / (to - from))) : 1);
  return {
    current,
    number: i + 1,
    next,
    positionsToNext: Math.max(0, next.positions - t.positions),
    daysToNext: Math.max(0, next.activeDays - t.activeDays),
    fraction: Math.min(
      part(t.positions, current.positions, next.positions),
      part(t.activeDays, current.activeDays, next.activeDays),
    ),
    renown: 0,
    positionsToRenown: 0,
  };
}
