import { beforeEach, describe, expect, it, vi } from 'vitest';
import { drillSide } from './drillSide';

// The store fetches each position's game before it puts the position on the
// board; the test holds those fetches open to reproduce a late, stale load.
const pendingGames = new Map<string, (g: null) => void>();
vi.mock('../../services/supabaseService', () => ({
  supabaseService: {
    getGame: (id: string) => new Promise<null>((resolve) => pendingGames.set(id, resolve)),
  },
}));
vi.mock('../../hooks/useStockfish', () => ({ getStockfish: async () => ({}) }));
vi.mock('../../lib/analytics', () => ({ track: () => {} }));

const { useTrainingStore } = await import('../trainingStore');
const { blunderFromJson } = await import('../../models/blunder');

// Black to move: 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.b4 — Black must answer.
const BLACK_FEN = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/1PB1P3/5N2/P1PP1PPP/RNBQK2R b KQkq - 0 4';
// White to move: the Italian before 4.b4.
const WHITE_FEN = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';

function row(id: string, fen: string, sideToMove: string, gameId: string) {
  return blunderFromJson({
    id,
    game_id: gameId,
    fen,
    move_number: 4,
    played_move: fen === BLACK_FEN ? 'c5b4' : 'b2b4',
    correct_moves: [],
    eval_before: 0,
    eval_after: -200,
    eval_swing: 200,
    side_to_move: sideToMove,
    cycle_number: 1,
    times_attempted: 1,
    times_correct: 1,
    created_at: '2026-11-01T00:00:00.000Z',
    kind: 'tactic',
  });
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('drillSide', () => {
  it('reads the side to move from the FEN', () => {
    expect(drillSide({ fen: BLACK_FEN, sideToMove: 'black' })).toBe('black');
    expect(drillSide({ fen: WHITE_FEN, sideToMove: 'white' })).toBe('white');
  });

  it('trusts the FEN over a stored side that disagrees', () => {
    expect(drillSide({ fen: BLACK_FEN, sideToMove: 'white' })).toBe('black');
    expect(drillSide({ fen: WHITE_FEN, sideToMove: 'black' })).toBe('white');
  });

  it('falls back to the stored side when the FEN has no side field', () => {
    expect(drillSide({ fen: '8/8/8/8/8/8/8/8', sideToMove: 'black' })).toBe('black');
  });
});

describe('trainingStore: the board and the prompt come from one position', () => {
  beforeEach(() => {
    pendingGames.clear();
    useTrainingStore.getState().reset();
  });

  it('orients the board for the side to move in a Black-to-move drill', async () => {
    const b = row('b1', BLACK_FEN, 'black', 'g-black');
    useTrainingStore.getState().setBlunders([b]);
    pendingGames.get('g-black')!(null);
    await flush();
    const s = useTrainingStore.getState();
    expect(s.phase).toBe('solving');
    expect(s.fen).toBe(BLACK_FEN);
    expect(s.orientation).toBe('black');
    expect(s.movableFor).toBe('black');
    expect(drillSide(s.blunders[s.currentIndex])).toBe(s.orientation);
  });

  it('a stale load that resolves late never paints over a newer queue', async () => {
    const black = row('b1', BLACK_FEN, 'black', 'g-black');
    const white = row('w1', WHITE_FEN, 'white', 'g-white');
    // The route sets the queue, then sets it again while the first load is
    // still fetching its game (today's counts or the profile settled).
    useTrainingStore.getState().setBlunders([black]);
    useTrainingStore.getState().setBlunders([white, black]);
    // The newer load finishes first, the older one afterwards.
    pendingGames.get('g-white')!(null);
    await flush();
    pendingGames.get('g-black')!(null);
    await flush();

    const s = useTrainingStore.getState();
    const current = s.blunders[s.currentIndex];
    expect(current.id).toBe('w1');
    expect(s.fen).toBe(WHITE_FEN);
    expect(s.orientation).toBe('white');
    expect(s.movableFor).toBe('white');
    expect(drillSide(current)).toBe(s.orientation);
  });
});
