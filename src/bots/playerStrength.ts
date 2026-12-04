/**
 * The player's current strength on the Lichess scale, for the story
 * challengers' adaptive ratings (src/bots/strength.ts). Pure; the server
 * (`bots.progress`) feeds it the player's recent rated games.
 *
 * Current = the series (platform + time category) played most among the
 * last 100 rated games (ties → the one played most recently), then the
 * median of its newest 10 ratings. chess.com ratings are converted to the
 * Lichess scale, which is what the Maia nets were trained on. Bot games are
 * stored unrated with no rating, so they never feed back into this.
 */

export interface RatedGameRow {
  platform: string;
  category: string | null;
  user_rating: number;
  played_at: string;
}

export const RECENT_GAMES = 100;
const SERIES_SAMPLE = 10;

/**
 * Approximate chess.com → Lichess conversion (both blitz/rapid pools;
 * Lichess runs higher at club level and the gap closes at the top). Rough on
 * purpose: the offsets it feeds are ±100-point steps.
 */
const CHESSCOM_TO_LICHESS = [
  [100, 700],
  [400, 1000],
  [800, 1300],
  [1200, 1600],
  [1600, 1850],
  [2000, 2150],
  [2400, 2450],
  [2800, 2800],
] as const;

export function chesscomToLichess(rating: number): number {
  const pts = CHESSCOM_TO_LICHESS;
  if (rating <= pts[0][0]) return pts[0][1] - (pts[0][0] - rating);
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    if (rating <= x1) {
      const [x0, y0] = pts[i - 1];
      return Math.round(y0 + ((y1 - y0) * (rating - x0)) / (x1 - x0));
    }
  }
  return rating;
}

export interface CurrentRating {
  rating: number;
  platform: string;
  category: string | null;
  /** The site's own number before conversion. */
  siteRating: number;
}

export function currentRating(rows: readonly RatedGameRow[]): CurrentRating | null {
  const recent = rows
    .filter((r) => Number.isFinite(r.user_rating) && r.user_rating > 0 && (r.platform === 'lichess' || r.platform === 'chess.com'))
    .sort((a, b) => (a.played_at < b.played_at ? 1 : a.played_at > b.played_at ? -1 : 0))
    .slice(0, RECENT_GAMES);
  const series = new Map<string, RatedGameRow[]>();
  for (const r of recent) {
    const key = `${r.platform}|${r.category ?? ''}`;
    const list = series.get(key) ?? [];
    list.push(r);
    series.set(key, list);
  }
  let pick: RatedGameRow[] | null = null;
  for (const list of series.values()) {
    if (!pick || list.length > pick.length || (list.length === pick.length && list[0].played_at > pick[0].played_at)) pick = list;
  }
  if (!pick) return null;
  const sample = pick
    .slice(0, SERIES_SAMPLE)
    .map((r) => r.user_rating)
    .sort((a, b) => a - b);
  const mid = Math.floor(sample.length / 2);
  const siteRating = Math.round(sample.length % 2 ? sample[mid] : (sample[mid - 1] + sample[mid]) / 2);
  const platform = pick[0].platform;
  return {
    rating: platform === 'chess.com' ? chesscomToLichess(siteRating) : siteRating,
    platform,
    category: pick[0].category,
    siteRating,
  };
}

/** The one-time picker for players with no rated games. */
export const SELF_RATINGS = [
  { rating: 800, label: 'New to chess' },
  { rating: 1200, label: 'Casual player' },
  { rating: 1600, label: 'Club player' },
  { rating: 2000, label: 'Strong player' },
] as const;

export const SELF_RATING_MIN = 400;
export const SELF_RATING_MAX = 2800;

/** Games win over the picker; null means "ask". */
export function effectiveRating(fromGames: number | null, selfRating: number | null): number | null {
  return fromGames ?? selfRating ?? null;
}
