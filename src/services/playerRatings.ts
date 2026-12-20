import { fetchWithRetry, type TimeControlCategory } from './chessApiService';
import type { DemoPlatform } from './landingDemoService';

/**
 * A player's rating and game count per time control, from the site's public
 * profile API (onboarding overhaul, item 1: "Which games should we train on?").
 * Fetched in the browser like every other chess-site call (per-user IP, no
 * proxy). Chess.com has no classical pool: its rapid covers long games, so
 * picking rapid there imports both (`importTimeControls`).
 */
export interface TimeControlRating {
  tc: TimeControlCategory;
  rating: number | null;
  games: number;
  /** The site didn't answer, so `games: 0` means nothing. */
  unknown?: boolean;
  /** Lichess only: the share of active players this rating beats (0–100), when Lichess gave one. */
  percentile?: number | null;
}

export const ONBOARDING_TIME_CONTROLS: Record<DemoPlatform, TimeControlCategory[]> = {
  lichess: ['bullet', 'blitz', 'rapid', 'classical'],
  chesscom: ['bullet', 'blitz', 'rapid'],
};

/** What a pick imports: chess.com's rapid tile brings its classical-length games too. */
export function importTimeControls(platform: DemoPlatform, picked: readonly TimeControlCategory[]): TimeControlCategory[] {
  const out = new Set(picked);
  if (platform === 'chesscom' && out.has('rapid')) out.add('classical');
  return [...out];
}

/** The time controls to pre-select: the most played one (nothing when no games are known). */
export function defaultPicks(ratings: readonly TimeControlRating[]): TimeControlCategory[] {
  const best = [...ratings].filter((r) => r.games > 0).sort((a, b) => b.games - a.games)[0];
  return best ? [best.tc] : [];
}

/** Of the picks, the one played most (the target-rating question asks about it). */
export function mainTimeControl(
  ratings: readonly TimeControlRating[],
  picked: readonly TimeControlCategory[],
): TimeControlCategory | null {
  const rows = ratings.filter((r) => picked.includes(r.tc)).sort((a, b) => b.games - a.games);
  return rows[0]?.tc ?? picked[0] ?? null;
}

interface LichessUser {
  perfs?: Partial<Record<TimeControlCategory, { games?: number; rating?: number; prov?: boolean }>>;
}
interface ChesscomStats {
  [key: string]: { last?: { rating?: number }; record?: { win?: number; loss?: number; draw?: number } } | undefined;
}

/** Someone is looking at the tiles: try again quickly, then show them without numbers. */
const RATINGS_RETRY = { maxRetries: 2, baseDelayMs: 700, maxDelayMs: 2500 };

export async function fetchPlayerRatings(
  platform: DemoPlatform,
  username: string,
  signal?: AbortSignal,
): Promise<TimeControlRating[]> {
  const name = encodeURIComponent(username.trim());
  if (platform === 'lichess') {
    const res = await fetchWithRetry(`https://lichess.org/api/user/${name}`, { headers: { Accept: 'application/json' }, signal }, 'Lichess', RATINGS_RETRY);
    if (!res.ok) throw new Error(`lichess ${res.status}`);
    const body = (await res.json()) as LichessUser;
    return ONBOARDING_TIME_CONTROLS.lichess.map((tc) => {
      const p = body.perfs?.[tc];
      return { tc, rating: p?.rating && (p.games ?? 0) > 0 ? p.rating : null, games: p?.games ?? 0 };
    });
  }
  const res = await fetchWithRetry(
    `https://api.chess.com/pub/player/${name}/stats`,
    { headers: { Accept: 'application/json' }, signal },
    'Chess.com',
    RATINGS_RETRY,
  );
  if (!res.ok) throw new Error(`chesscom ${res.status}`);
  const body = (await res.json()) as ChesscomStats;
  return ONBOARDING_TIME_CONTROLS.chesscom.map((tc) => {
    const s = body[`chess_${tc}`];
    const games = (s?.record?.win ?? 0) + (s?.record?.loss ?? 0) + (s?.record?.draw ?? 0);
    return { tc, rating: s?.last?.rating ?? null, games };
  });
}

/**
 * Lichess's percentile for this player's rating in one time control: the
 * share of active players they beat (Lichess API `/api/user/{name}/perf/{perf}`).
 * Null when Lichess has none (provisional, too few games) or the call fails.
 */
export async function fetchLichessPercentile(
  username: string,
  tc: TimeControlCategory,
  signal?: AbortSignal,
): Promise<number | null> {
  try {
    const res = await fetch(`https://lichess.org/api/user/${encodeURIComponent(username.trim())}/perf/${tc}`, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { percentile?: number };
    return typeof body.percentile === 'number' && body.percentile > 0 && body.percentile < 100 ? body.percentile : null;
  } catch {
    return null;
  }
}
