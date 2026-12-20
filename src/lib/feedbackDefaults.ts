import { ALL_TIME_CONTROLS, categoryForTimeControl, type TimeControlCategory } from '../services/chessApiService';

/**
 * Drill feedback defaults by rating, set once at onboarding (2026-11-29).
 *
 * Players under 1500 get both post-miss helps on: the refutation autoplay
 * (`autoplay_refutation`) and the answer after a miss (`show_answer_on_miss`).
 * 1500 and up get both off. Seeing the game move before solving
 * (`reveal_before_solve`, shown inverted as "Hide extra info when solving") is
 * off for everyone since 2026-12-19: only the player turns it on. The rating
 * is the connected account's (iOS `PlayerLookup`), else the imported games'
 * `user_rating` in the most-played time control. iOS ports this file as
 * `FeedbackDefaults` (ios/PatternChess/Core/FeedbackDefaults.swift) — change
 * both together.
 */
export const HELP_RATING_THRESHOLD = 1500;

export interface DrillFeedbackDefaults {
  autoplayRefutation: boolean;
  showAnswerOnMiss: boolean;
  revealBeforeSolve: boolean;
}

/** Under 1500: all help on. 1500+: all off. */
export function feedbackDefaultsForRating(rating: number): DrillFeedbackDefaults {
  const help = rating < HELP_RATING_THRESHOLD;
  return { autoplayRefutation: help, showAnswerOnMiss: help, revealBeforeSolve: false };
}

/** Both post-miss helps on together (the onboarding toggle reads this). */
export function helpOn(prefs: Pick<DrillFeedbackDefaults, 'autoplayRefutation' | 'showAnswerOnMiss'>): boolean {
  return prefs.autoplayRefutation && prefs.showAnswerOnMiss;
}

/** One rating per site category with how many games it has (lookup results). */
export interface RatedPerf {
  rating: number;
  games: number;
}

/** The rating of the most-played category; null when there is none. */
export function ratingFromPerfs(perfs: RatedPerf[]): number | null {
  let best: RatedPerf | null = null;
  for (const p of perfs) {
    if (!Number.isFinite(p.rating) || p.rating <= 0) continue;
    if (!best || p.games > best.games) best = p;
  }
  return best ? Math.round(best.rating) : null;
}

/**
 * The player's rating from imported games: the median `user_rating` in the
 * time-control category they play most (a tie goes to the first category in
 * display order: bullet, blitz, rapid, classical).
 * Unrated games count when nothing rated exists. Null without any rating.
 */
export function ratingFromGames(
  games: { time_control: string | null; user_rating: number | null; rated?: boolean | null }[],
): number | null {
  const withRating = games.filter((g) => typeof g.user_rating === 'number' && g.user_rating > 0);
  const rated = withRating.filter((g) => g.rated !== false);
  const pool = rated.length > 0 ? rated : withRating;
  const byCategory = new Map<TimeControlCategory, number[]>();
  for (const g of pool) {
    const cat = categoryForTimeControl(g.time_control);
    if (!cat) continue;
    const list = byCategory.get(cat) ?? [];
    list.push(g.user_rating as number);
    byCategory.set(cat, list);
  }
  let pick: number[] | null = null;
  for (const cat of ALL_TIME_CONTROLS) {
    const list = byCategory.get(cat);
    if (list && (!pick || list.length > pick.length)) pick = list;
  }
  if (!pick) return null;
  const sorted = [...pick].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return Math.round(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
}
