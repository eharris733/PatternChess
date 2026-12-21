import { beforeEach, describe, expect, it, vi } from 'vitest';

// Every write is a no-op; the engine is unavailable.
vi.mock('../services/supabaseService', () => ({
  supabaseService: new Proxy({}, { get: () => async () => undefined }),
}));
vi.mock('../hooks/useStockfish', () => ({
  getStockfish: () => Promise.reject(new Error('no engine in tests')),
}));

import { blunderFromJson, type Blunder } from '../models/blunder';
import { useTrainingStore } from './trainingStore';

const PAST = new Date(Date.now() - 86_400_000).toISOString();
// White to play: 1.Rxd8+ Qxd8 2.Qxd8#.
const TWO_MOVES = '3r2k1/4qppp/8/8/8/8/3R1PPP/3Q2K1 w - - 0 1';

function makeBlunder(over: Record<string, unknown> = {}): Blunder {
  return blunderFromJson({
    id: 'b2',
    game_id: null,
    fen: TWO_MOVES,
    move_number: 1,
    played_move: 'h2h3',
    correct_moves: [{ move: 'd2d8', eval: 900 }],
    solution_line: { pv: ['d2d8', 'e7d8', 'd1d8'], playedPv: [], v: 1 },
    eval_before: 900,
    eval_after: 0,
    eval_swing: 900,
    side_to_move: 'white',
    cycle_number: 1,
    last_drilled_at: PAST,
    next_drill_at: PAST,
    times_correct: 1,
    times_attempted: 1,
    last_drill_failed: false,
    created_at: PAST,
    phase: 'middlegame',
    kind: 'tactic',
    ...over,
  });
}

const store = () => useTrainingStore.getState();

async function start(b: Blunder) {
  store().reset();
  useTrainingStore.setState({ blunders: [b], currentIndex: 0, phase: 'loading' });
  await store().loadCurrentBlunder();
  expect(store().phase).toBe('solving');
}

describe('trainingStore: multi-move lines', () => {
  beforeEach(() => store().reset());

  it("plays the opponent's reply after a correct first move, then asks for the next", async () => {
    await start(makeBlunder());
    expect(store().drillPlies).toEqual(['d2d8', 'e7d8', 'd1d8']);
    await store().processMove({ from: 'd2', to: 'd8' });
    expect(store().stepFeedback).not.toBeNull();
    await vi.waitFor(() => expect(store().drillPly).toBe(2), { timeout: 2000 });
    expect(store().lastMove).toEqual(['e7', 'd8']);
    expect(store().phase).toBe('solving');
    await store().processMove({ from: 'd1', to: 'd8' });
    expect(store().phase).toBe('correct');
  });

  it("solves at once on a stored alternative first move (the line's replies belong to the other move)", async () => {
    await start(
      makeBlunder({ correct_moves: [{ move: 'd2d8', eval: 900 }, { move: 'd2d7', eval: 880 }] }),
    );
    await store().processMove({ from: 'd2', to: 'd7' });
    expect(store().phase).toBe('correct');
  });
});
