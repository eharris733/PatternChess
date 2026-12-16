import {
  fetchChessComGames,
  fetchLichessGames,
  type FetchProgress,
  ImportedGame,
  RateLimitError,
  TimeControlCategory,
} from './chessApiService';
import { supabaseService } from './supabaseService';
import { SLIM_FIRST_IMPORT } from '../lib/importDefaults';
import { analyzeGames } from './analysisService';
import { scanFeed } from '../state/scanFeedStore';
import { classifyGameRowsForInsert } from './openingClassificationService';
import type { GameRecord } from '../models/gameRecord';

export type Platform = 'lichess' | 'chess.com';

export interface ProviderProgress {
  phase: 'idle' | 'fetching' | 'inserting' | 'analyzing' | 'done' | 'error';
  /** Games fetched so far (live while `fetching`). */
  fetched: number;
  inserted: number;
  /**
   * While `fetching`: the game cap of a backlog import (null when open-ended,
   * i.e. an incremental sync). From `inserting` on: the games fetched.
   */
  total: number | null;
  /** chess.com while `fetching`: monthly archives read so far. */
  monthsDone?: number;
  /** chess.com while `fetching`: archives in an incremental sync's window (null on a backlog import). */
  monthsTotal?: number | null;
  error: string | null;
  /** Set when the error was a provider rate-limit (429) — lets the UI tell the user to wait. */
  rateLimited?: boolean;
  analyzeGameIndex: number;
  analyzeGamesTotal: number;
  analyzePositionIndex: number;
  analyzePositionsTotal: number;
  blundersFound: number;
  /** A first import (no games stored for this site yet): new players train while it runs. */
  backlog?: boolean;
}

export interface SyncResult {
  inserted: GameRecord[];
  latestPlayedAt: Date | null;
  blundersFound: number;
  /** Games this run analysed (new or healed legacy rows). */
  analyzedCount: number;
  /** A slim first import widened to bullet and casual games (`widenIfSlim`). */
  widened?: boolean;
}

export interface SyncFilters {
  ratedOnly?: boolean;
  timeControls?: TimeControlCategory[];
  /**
   * A first import that finds fewer than SLIM_FIRST_IMPORT games under these
   * filters fetches every game instead (src/lib/importDefaults.ts). Set when
   * the filters are still the defaults.
   */
  widenIfSlim?: boolean;
  /**
   * A first import picked back up: games are already stored but the site was
   * never marked synced (a guest who signed up mid-import, a reload). It
   * fetches like a backlog (deduped) but isn't shown as one, so the scan
   * screen and "first import" UI don't come back (2026-12-16).
   */
  resumed?: boolean;
}

const initial = {
  analyzeGameIndex: 0,
  analyzeGamesTotal: 0,
  analyzePositionIndex: 0,
  analyzePositionsTotal: 0,
  blundersFound: 0,
};

/**
 * A first import (no games stored for this site yet) reads this many games
 * (2026-12-03; was 200). New players train while it runs, so it only has to
 * be big enough to find plenty of positions; incremental syncs are unchanged.
 */
export const FIRST_SYNC_GAMES = 100;
/**
 * The first import starts with the newest games only, so analysis (and with
 * it the first position on /training) starts within seconds; the rest stream
 * in while those are analyzed.
 */
export const FIRST_BATCH_GAMES = 20;

/** Thrown inside syncProvider after the error progress event was already sent. */
class ReportedError extends Error {
  constructor(readonly cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
  }
}

export async function syncProvider(
  platform: Platform,
  username: string,
  since: Date | null,
  filters: SyncFilters,
  onProgress: (p: ProviderProgress) => void,
): Promise<SyncResult> {
  try {
    return await runSync(platform, username, since, filters, onProgress);
  } catch (e) {
    throw e instanceof ReportedError ? e.cause : e;
  }
}

async function runSync(
  platform: Platform,
  username: string,
  since: Date | null,
  filters: SyncFilters,
  onProgress: (p: ProviderProgress) => void,
): Promise<SyncResult> {
  const backlog = since === null;
  let ratedOnly = filters.ratedOnly ?? false;
  let timeControls = filters.timeControls ?? [];
  let widened = false;

  // Live state for the progress events; every emit sends a full snapshot.
  const st: ProviderProgress = {
    phase: 'fetching',
    fetched: 0,
    inserted: 0,
    total: backlog ? FIRST_SYNC_GAMES : null,
    error: null,
    backlog: backlog && !filters.resumed,
    ...initial,
  };
  const emit = (patch: Partial<ProviderProgress>) => {
    Object.assign(st, patch);
    onProgress({ ...st });
  };
  const fail = (e: unknown, patch: Partial<ProviderProgress> = {}): never => {
    emit({
      phase: 'error',
      error: e instanceof Error ? e.message : String(e),
      rateLimited: e instanceof RateLimitError,
      ...patch,
    });
    throw new ReportedError(e);
  };
  emit({});

  const fetchGames = (maxGames: number, onFetch: (p: FetchProgress) => void) => {
    const opts = { since, ratedOnly, timeControls, maxGames, onProgress: onFetch, onGamePgn: scanFeed.fetchedGame };
    return platform === 'lichess' ? fetchLichessGames(username, opts) : fetchChessComGames(username, opts);
  };

  let existingIds: Set<string> | null = null;
  const insertNew = async (fetched: ImportedGame[]): Promise<GameRecord[]> => {
    existingIds ??= await supabaseService.getExistingExternalGameIds(platform);
    const newOnly = fetched.filter((g) => !existingIds!.has(g.external_game_id));
    if (newOnly.length === 0) return [];
    for (const g of newOnly) existingIds.add(g.external_game_id);
    try {
      // Classify openings from the moves before the rows land, so a game has
      // its opening from the moment it exists (the dashboard backfill only
      // covers games that predate the classifier).
      const rows = await classifyGameRowsForInsert(newOnly.map((g) => ({ ...g })));
      return await supabaseService.insertGames(rows);
    } catch (e) {
      // 23505 = unique_violation. A concurrent sync raced us; the row already
      // exists, so treat it as a successful no-op rather than failing the
      // whole sync run.
      if ((e as { code?: string } | null)?.code === '23505') {
        console.warn('[sync] unique violation on game insert (race with concurrent sync)', e);
        return [];
      }
      throw e;
    }
  };

  const allFetched: ImportedGame[] = [];
  const inserted: GameRecord[] = [];
  const keep = (games: ImportedGame[], rows: GameRecord[]) => {
    const seen = new Set(allFetched.map((g) => g.external_game_id));
    for (const g of games) if (!seen.has(g.external_game_id)) allFetched.push(g);
    inserted.push(...rows);
  };

  // 1. Fetch (a first import: only its newest games) and insert.
  let first: ImportedGame[];
  try {
    first = await fetchGames(backlog ? FIRST_BATCH_GAMES : FIRST_SYNC_GAMES, (p) =>
      emit({ phase: 'fetching', fetched: p.fetched, total: backlog ? FIRST_SYNC_GAMES : p.target, monthsDone: p.monthsDone, monthsTotal: p.monthsTotal }),
    );
  } catch (e) {
    return fail(e, { fetched: 0, total: null });
  }
  // Slim pickings under the default filters (few rated non-bullet games):
  // take bullet and casual games too rather than leave the player with nothing.
  const narrowed = ratedOnly || timeControls.length > 0;
  if (backlog && !filters.resumed && filters.widenIfSlim && narrowed && first.length < SLIM_FIRST_IMPORT) {
    ratedOnly = false;
    timeControls = [];
    try {
      const wide = await fetchGames(FIRST_BATCH_GAMES, (p) =>
        emit({ phase: 'fetching', fetched: p.fetched, total: FIRST_SYNC_GAMES, monthsDone: p.monthsDone, monthsTotal: p.monthsTotal }),
      );
      if (wide.length > first.length) {
        first = wide;
        widened = true;
      }
    } catch (e) {
      console.warn('[sync] widening a slim first import failed, keeping the filtered games', e);
    }
  }
  emit({ phase: 'inserting', fetched: first.length, total: backlog ? FIRST_SYNC_GAMES : first.length });
  try {
    keep(first, await insertNew(first));
  } catch (e) {
    return fail(e);
  }
  emit({ inserted: inserted.length });

  // 2. A first import reads the rest while the first batch is analyzed. A
  //    failure here only costs the extra games (the next sync tops them up).
  let restDone = !backlog || first.length < FIRST_BATCH_GAMES;
  const rest: Promise<void> = restDone
    ? Promise.resolve()
    : (async () => {
        try {
          const more = await fetchGames(FIRST_SYNC_GAMES, (p) => {
            if (st.phase !== 'analyzing') return;
            emit({ fetched: Math.max(st.fetched, p.fetched) });
          });
          keep(more, await insertNew(more));
          emit({ fetched: allFetched.length, inserted: inserted.length, total: allFetched.length });
        } catch (e) {
          console.warn('[sync] first import: the rest of the games failed, keeping the first batch', e);
        } finally {
          restDone = true;
        }
      })();

  // 3. Analyze every un-analyzed game for this user+platform+username, not
  //    just newly inserted ones — so legacy state (games inserted but never
  //    analyzed) heals itself on the next sync. Lost games come first
  //    (games.unanalyzedIds). A first import goes round again once the rest
  //    of its games are in.
  let blundersFound = 0;
  let analyzedCount = 0;
  // analyzeGames stamps every game it touches (even one it can't parse), so a
  // pass always shrinks the list; the cap only guards a stamp write that keeps failing.
  for (let round = 0; round < 4; round++) {
    let unanalyzed: string[];
    try {
      unanalyzed = await supabaseService.getUnanalyzedGameIds({ platform, username });
    } catch (e) {
      return fail(e);
    }
    if (unanalyzed.length === 0) {
      if (restDone) break;
      await rest;
      continue;
    }
    const before = analyzedCount;
    const foundBefore = blundersFound;
    emit({
      phase: 'analyzing',
      analyzeGameIndex: before,
      analyzeGamesTotal: before + unanalyzed.length,
      analyzePositionIndex: 0,
      analyzePositionsTotal: 0,
      blundersFound,
    });
    try {
      const result = await analyzeGames(unanalyzed, username, (p) => {
        emit({
          phase: 'analyzing',
          analyzeGameIndex: before + p.gameIndex,
          // The rest of a first import may still be arriving.
          analyzeGamesTotal: Math.max(before + p.gamesTotal, backlog && !restDone ? st.inserted : 0),
          analyzePositionIndex: p.positionIndex,
          analyzePositionsTotal: p.positionsTotal,
          blundersFound: foundBefore + p.blundersFound,
        });
      });
      blundersFound = foundBefore + result.blundersFound;
      analyzedCount += unanalyzed.length;
    } catch (e) {
      return fail(e, { analyzePositionIndex: 0, analyzePositionsTotal: 0 });
    }
    if (restDone) {
      // One more pass picks up games the rest of a first import added meanwhile.
      if (!backlog) break;
    } else {
      await rest;
    }
  }
  await rest;

  // Advance the cursor based on the latest game we *saw* from the platform,
  // not just newly inserted ones. Otherwise a no-op sync (all dupes) leaves
  // last_synced_*_at frozen and we keep re-fetching the same window forever.
  let latest: Date | null = null;
  for (const g of allFetched) {
    if (!g.played_at) continue;
    const ts = new Date(g.played_at);
    if (Number.isNaN(ts.getTime())) continue;
    if (!latest || ts > latest) latest = ts;
  }

  emit({
    phase: 'done',
    fetched: allFetched.length,
    inserted: inserted.length,
    total: allFetched.length,
    error: null,
    analyzeGameIndex: analyzedCount,
    analyzeGamesTotal: analyzedCount,
    analyzePositionIndex: 0,
    analyzePositionsTotal: 0,
    blundersFound,
  });

  return { inserted, latestPlayedAt: latest, blundersFound, analyzedCount, widened };
}
