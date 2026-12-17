import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrillianceInsert } from '../models/brilliance';

/**
 * The brilliant-move backfill inside startBlunderMaintenance: scans every
 * unscanned game, saves finds, stamps games, and yields to a sync or the end
 * of the session. The database, engine and sync state are in-memory fakes.
 */

// Legal's trap: 5.Nxe5! (ply 8) gives up the queen.
const LEGAL = '[White "me"]\n[Black "them"]\n\n1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 *';
const QUIET = '[White "me"]\n[Black "them"]\n\n1. d4 d5 2. c4 e6 3. Nc3 Nf6 *';
const NXE5_BEFORE = 'rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5';

const db = vi.hoisted(() => ({
  games: [] as Array<{ id: string; pgn: string; username: string | null; userColor: 'white' | 'black' | null }>,
  saved: [] as BrillianceInsert[],
  stamped: [] as string[],
  searches: 0,
  signedOut: false,
}));
const sync = vi.hoisted(() => ({ inFlight: false, onSearch: null as null | (() => void) }));

vi.mock('./supabaseService', () => ({
  supabaseService: {
    countUnanalyzedGames: async () => 0,
    getLeftoverUnanalyzedGameIds: async () => [],
    countUnenrichedBlunders: async () => 0,
    countBlundersForDeepening: async () => 0,
  },
}));
vi.mock('./db/brilliancies', () => ({
  getUnscannedBrillianceGames: async (limit: number) => {
    if (db.signedOut) throw new ApiError(401, 'unauthorized', 'Sign in required');
    return db.games.filter((g) => !db.stamped.includes(g.id)).slice(0, limit);
  },
  upsertBrilliancies: async (rows: BrillianceInsert[]) => {
    db.saved.push(...rows);
  },
  markBrillianceScanned: async (ids: string[]) => {
    db.stamped.push(...ids);
  },
}));
vi.mock('../hooks/useStockfish', () => ({
  getAnalysisStockfish: async () => ({
    evaluatePositionFull: async (fen: string) => {
      db.searches++;
      sync.onSearch?.();
      if (fen === NXE5_BEFORE) return { scoreCp: 222, bestMove: 'f3e5', principalVariation: [], depth: 12 };
      return { scoreCp: -235, bestMove: 'g4d1', principalVariation: [], depth: 12 };
    },
  }),
}));
vi.mock('./analysisService', () => ({ analyzeGames: async () => ({ blundersFound: 0 }), INITIAL_ANALYSIS_DEPTH: 12 }));
vi.mock('../state/syncStore', () => ({ isAnySyncInFlight: () => sync.inFlight }));
const invalidated = vi.hoisted(() => [] as unknown[]);
vi.mock('../lib/queryClient', () => ({
  queryClient: {
    invalidateQueries: async (q: unknown) => {
      invalidated.push(q);
    },
  },
}));

const { ApiError } = await import('../lib/api');
const { runSessionEndHooks } = await import('../lib/sessionEnd');
const { startBlunderMaintenance, isMaintenanceRunning } = await import('./blunderEnrichmentBackfill');

async function settle() {
  for (let i = 0; i < 50 && isMaintenanceRunning(); i++) await new Promise((r) => setTimeout(r, 5));
}

beforeEach(() => {
  db.games = [
    { id: 'g-legal', pgn: LEGAL, username: 'me', userColor: null },
    { id: 'g-quiet', pgn: QUIET, username: 'me', userColor: 'white' },
  ];
  db.saved = [];
  db.stamped = [];
  db.searches = 0;
  db.signedOut = false;
  sync.inFlight = false;
  sync.onSearch = null;
  invalidated.length = 0;
});

describe('brilliant-move backfill', () => {
  it('saves the finds, stamps every game and refreshes the Vault', async () => {
    startBlunderMaintenance();
    await settle();
    expect(db.saved).toEqual([expect.objectContaining({ game_id: 'g-legal', ply: 8, played_san: 'Nxe5', source: 'analysis' })]);
    expect(db.stamped.sort()).toEqual(['g-legal', 'g-quiet']);
    // Only the sacrifice was searched (before and after); the quiet game cost nothing.
    expect(db.searches).toBe(2);
    expect(invalidated).toContainEqual({ queryKey: ['brilliancies'] });
  });

  it('yields to a sync mid-game without stamping it', async () => {
    sync.onSearch = () => {
      sync.inFlight = true;
    };
    startBlunderMaintenance();
    await settle();
    expect(db.saved).toEqual([]);
    expect(db.stamped).toEqual([]);
  });

  it('stops at the end of the session', async () => {
    sync.onSearch = () => runSessionEndHooks();
    startBlunderMaintenance();
    await settle();
    expect(isMaintenanceRunning()).toBe(false);
    expect(db.stamped).toEqual([]);
  });

  it('ends the pass when the session is gone', async () => {
    db.signedOut = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    startBlunderMaintenance();
    await settle();
    expect(isMaintenanceRunning()).toBe(false);
    expect(db.stamped).toEqual([]);
    warn.mockRestore();
  });
});
