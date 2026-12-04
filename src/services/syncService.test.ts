import { beforeEach, describe, expect, it, vi } from 'vitest';

// The pipeline's collaborators, faked: a site with N games, a games table, and
// an analyzer that records what it was handed.
const site = {
  games: [] as { external_game_id: string; played_at: string; rated?: boolean; bullet?: boolean }[],
};
const db = { ids: new Set<string>(), unanalyzed: [] as string[] };
const analyzedBatches: string[][] = [];
const fetchCalls: number[] = [];
const fetchFilters: { ratedOnly: boolean; timeControls: string[] }[] = [];

function makeGames(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    external_game_id: `g${i}`,
    played_at: new Date(Date.UTC(2026, 10, 30) - i * 3600_000).toISOString(),
  }));
}

vi.mock('./chessApiService', () => {
  const fetchGames = async (
    _u: string,
    opts: { maxGames: number; ratedOnly?: boolean; timeControls?: string[]; onProgress?: (p: unknown) => void },
  ) => {
    fetchCalls.push(opts.maxGames);
    fetchFilters.push({ ratedOnly: !!opts.ratedOnly, timeControls: opts.timeControls ?? [] });
    const noBullet = (opts.timeControls ?? []).length > 0 && !opts.timeControls!.includes('bullet');
    const out = site.games
      .filter((g) => !(opts.ratedOnly && g.rated === false) && !(noBullet && g.bullet))
      .slice(0, opts.maxGames);
    opts.onProgress?.({ fetched: out.length, target: opts.maxGames });
    return out;
  };
  return {
    fetchLichessGames: fetchGames,
    fetchChessComGames: fetchGames,
    ALL_TIME_CONTROLS: ['bullet', 'blitz', 'rapid', 'classical'],
    RateLimitError: class RateLimitError extends Error {},
  };
});

vi.mock('./supabaseService', () => ({
  supabaseService: {
    getExistingExternalGameIds: async () => new Set(db.ids),
    insertGames: async (rows: { external_game_id: string }[]) => {
      for (const r of rows) {
        db.ids.add(r.external_game_id);
        db.unanalyzed.push(r.external_game_id);
      }
      return rows.map((r) => ({ id: r.external_game_id }));
    },
    getUnanalyzedGameIds: async () => [...db.unanalyzed],
  },
}));

vi.mock('./analysisService', () => ({
  analyzeGames: async (ids: string[]) => {
    analyzedBatches.push(ids);
    db.unanalyzed = db.unanalyzed.filter((id) => !ids.includes(id));
    return { blundersFound: ids.length };
  },
}));

vi.mock('./openingClassificationService', () => ({
  classifyGameRowsForInsert: async <T,>(rows: T[]) => rows,
}));

vi.mock('../state/scanFeedStore', () => ({ scanFeed: { fetchedGame: () => {} } }));

const { syncProvider, FIRST_BATCH_GAMES, FIRST_SYNC_GAMES } = await import('./syncService');

describe('syncProvider', () => {
  beforeEach(() => {
    site.games = [];
    db.ids = new Set();
    db.unanalyzed = [];
    analyzedBatches.length = 0;
    fetchCalls.length = 0;
    fetchFilters.length = 0;
  });

  it('a first import analyzes the newest batch first, then the rest, up to FIRST_SYNC_GAMES', async () => {
    site.games = makeGames(150);
    const phases: string[] = [];
    const res = await syncProvider('lichess', 'magnus', null, {}, (p) => phases.push(p.phase));
    expect(fetchCalls).toEqual([FIRST_BATCH_GAMES, FIRST_SYNC_GAMES]);
    expect(analyzedBatches[0]).toHaveLength(FIRST_BATCH_GAMES);
    expect(analyzedBatches.flat()).toHaveLength(FIRST_SYNC_GAMES);
    expect(new Set(analyzedBatches.flat()).size).toBe(FIRST_SYNC_GAMES);
    expect(res.inserted).toHaveLength(FIRST_SYNC_GAMES);
    expect(res.analyzedCount).toBe(FIRST_SYNC_GAMES);
    expect(phases[0]).toBe('fetching');
    expect(phases.at(-1)).toBe('done');
  });

  it('a slim first import under the default filters takes bullet and casual games too', async () => {
    // 5 rated non-bullet games, 40 bullet or casual ones.
    site.games = makeGames(45).map((g, i) => ({ ...g, bullet: i >= 5 && i % 2 === 0, rated: !(i >= 5 && i % 2 === 1) }));
    const defaults = { ratedOnly: true, timeControls: ['blitz', 'rapid', 'classical'] as const };
    const res = await syncProvider('lichess', 'magnus', null, { ...defaults, timeControls: [...defaults.timeControls], widenIfSlim: true }, () => {});
    expect(res.widened).toBe(true);
    expect(fetchFilters[0]).toEqual({ ratedOnly: true, timeControls: ['blitz', 'rapid', 'classical'] });
    // The wide fetch, then the rest of the first import: no filters.
    expect(fetchFilters.slice(1)).toEqual([
      { ratedOnly: false, timeControls: [] },
      { ratedOnly: false, timeControls: [] },
    ]);
    expect(res.inserted).toHaveLength(45);
  });

  it('a first import with plenty of rated non-bullet games stays filtered', async () => {
    site.games = makeGames(60).map((g, i) => ({ ...g, bullet: i % 3 === 0 }));
    const res = await syncProvider('lichess', 'magnus', null, { ratedOnly: true, timeControls: ['blitz', 'rapid', 'classical'], widenIfSlim: true }, () => {});
    expect(res.widened).toBe(false);
    expect(fetchFilters.every((f) => f.ratedOnly && f.timeControls.length === 3)).toBe(true);
    expect(res.inserted).toHaveLength(40);
  });

  it('filters the player chose themselves are never widened', async () => {
    site.games = makeGames(10).map((g) => ({ ...g, bullet: true }));
    const res = await syncProvider('lichess', 'magnus', null, { ratedOnly: true, timeControls: ['rapid'] }, () => {});
    expect(res.widened).toBe(false);
    expect(fetchCalls).toEqual([FIRST_BATCH_GAMES]);
    expect(res.inserted).toHaveLength(0);
  });

  it('a first import of a small account fetches once', async () => {
    site.games = makeGames(7);
    const res = await syncProvider('lichess', 'magnus', null, {}, () => {});
    expect(fetchCalls).toEqual([FIRST_BATCH_GAMES]);
    expect(res.analyzedCount).toBe(7);
  });

  it('an incremental sync fetches once and analyzes once', async () => {
    site.games = makeGames(3);
    const res = await syncProvider('lichess', 'magnus', new Date('2026-11-01'), {}, () => {});
    expect(fetchCalls).toEqual([FIRST_SYNC_GAMES]);
    expect(analyzedBatches).toHaveLength(1);
    expect(res.analyzedCount).toBe(3);
  });
});
