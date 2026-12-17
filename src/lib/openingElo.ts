/**
 * "About +10 Elo" on an /openings card (2026-12-16 review, item 6): what an
 * opening's results cost, in rating. Re-score the opening's games at the
 * score of the player's best opening of the same colour, and turn the change
 * in the player's overall score into an Elo difference with the logistic
 * formula, Elo = 400 · log10(S / (1 − S)).
 *
 * Pure. `score` is (W + D/2) / games throughout.
 */

export interface OpeningResults {
  key: string;
  color: 'white' | 'black';
  games: number;
  wins: number;
  draws: number;
  losses: number;
}

/** Only openings with at least this many games can set the "best" bar. */
export const MIN_BEST_GAMES = 5;
/** S is kept this far from 0 and 1, where the logistic curve runs off to infinity. */
const S_CLAMP = 0.01;

export function openingScore(o: Pick<OpeningResults, 'games' | 'wins' | 'draws'>): number {
  return o.games > 0 ? (o.wins + o.draws / 2) / o.games : 0;
}

/** Performance difference (Elo) of an expected score S, clamped away from 0/1. */
export function eloForScore(s: number): number {
  const c = Math.min(1 - S_CLAMP, Math.max(S_CLAMP, s));
  return 400 * Math.log10(c / (1 - c));
}

/** The best score per colour among openings with enough games (null when none qualifies). */
export function bestScoreByColor(openings: readonly OpeningResults[]): Record<'white' | 'black', number | null> {
  const best: Record<'white' | 'black', number | null> = { white: null, black: null };
  for (const o of openings) {
    if (o.games < MIN_BEST_GAMES) continue;
    const s = openingScore(o);
    const cur = best[o.color];
    if (cur == null || s > cur) best[o.color] = s;
  }
  return best;
}

function totals(openings: readonly OpeningResults[]): { games: number; points: number } {
  let games = 0;
  let points = 0;
  for (const o of openings) {
    games += o.games;
    points += o.wins + o.draws / 2;
  }
  return { games, points };
}

/** Points gained if `o` scored `target` instead of what it did (never negative). */
function pointsGained(o: OpeningResults, target: number | null): number {
  if (target == null || o.games === 0) return 0;
  return Math.max(0, (target - openingScore(o)) * o.games);
}

export interface OpeningEloAtStake {
  /** Rounded Elo per opening key (0 for the best opening, or with nothing to compare). */
  perOpening: Map<string, number>;
  /** Every opening re-scored at once ("up to +N"). */
  total: number;
}

/**
 * Elo at stake per opening and for all openings together. `openings` are all
 * of the player's openings (the overall score is taken over them), so the
 * figure for one opening shrinks the fewer of the player's games it covers.
 */
export function openingEloAtStake(
  openings: readonly OpeningResults[],
  /** Only openings with a leak to fix count; the rest get 0 and stay out of the total. */
  hasLeak: (o: OpeningResults) => boolean = () => true,
): OpeningEloAtStake {
  const perOpening = new Map<string, number>();
  const { games, points } = totals(openings);
  if (games === 0) return { perOpening, total: 0 };
  const base = eloForScore(points / games);
  const best = bestScoreByColor(openings);
  let allGained = 0;
  for (const o of openings) {
    const gained = hasLeak(o) ? pointsGained(o, best[o.color]) : 0;
    allGained += gained;
    perOpening.set(o.key, gained > 0 ? Math.round(eloForScore((points + gained) / games) - base) : 0);
  }
  const total = allGained > 0 ? Math.round(eloForScore((points + allGained) / games) - base) : 0;
  return { perOpening, total };
}
