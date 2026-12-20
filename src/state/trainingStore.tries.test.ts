import { beforeEach, describe, expect, it, vi } from 'vitest';

// Every write is a no-op; the engine is unavailable, so a wrong move is a plain miss.
vi.mock('../services/supabaseService', () => ({
  supabaseService: new Proxy({}, { get: () => async () => undefined }),
}));
vi.mock('../hooks/useStockfish', () => ({
  getStockfish: () => Promise.reject(new Error('no engine in tests')),
}));

import { blunderFromJson, type Blunder } from '../models/blunder';
import { DRILL_TRIES, missesLeft, useTrainingStore } from './trainingStore';

const PAST = new Date(Date.now() - 86_400_000).toISOString();
// White to play: gxh5 wins the queen.
const FREE_QUEEN = '4k3/8/8/7q/6P1/8/8/4K3 w - - 0 1';

function makeBlunder(over: Record<string, unknown> = {}): Blunder {
  return blunderFromJson({
    id: 'b1',
    game_id: null,
    fen: FREE_QUEEN,
    move_number: 1,
    played_move: 'e1d1',
    correct_moves: [{ move: 'g4h5', eval: 900 }],
    eval_before: 900,
    eval_after: -800,
    eval_swing: 1700,
    side_to_move: 'white',
    cycle_number: 2,
    last_drilled_at: PAST,
    next_drill_at: PAST,
    times_correct: 2,
    times_attempted: 2,
    last_drill_failed: false,
    created_at: PAST,
    phase: 'middlegame',
    kind: 'tactic',
    ...over,
  });
}

const store = () => useTrainingStore.getState();
const hasGreenArrow = () => store().shapes.some((s) => s.brush === 'green');

async function start(b: Blunder) {
  store().reset();
  useTrainingStore.setState({ blunders: [b], currentIndex: 0, phase: 'loading' });
  await store().loadCurrentBlunder();
  expect(store().phase).toBe('solving');
}

/** Ke2: legal, leaves the queen. */
async function miss() {
  await store().processMove({ from: 'e1', to: 'e2' });
  expect(store().phase).toBe('incorrect');
  store().retry();
  await vi.waitFor(() => expect(['solving', 'revealed']).toContain(store().phase));
}

describe('trainingStore: three tries, then the answer', () => {
  beforeEach(() => store().reset());

  it('shows nothing after misses 1 and 2, the answer after miss 3, and counts only the first', async () => {
    const b = makeBlunder();
    await start(b);

    for (let i = 1; i < DRILL_TRIES; i++) {
      await miss();
      expect(store().phase).toBe('solving');
      expect(store().missStreak).toBe(i);
      expect(store().fen).toBe(FREE_QUEEN);
      expect(hasGreenArrow()).toBe(false);
      expect(store().movableFor).toBe('white');
    }

    await miss();
    expect(store().phase).toBe('revealed');
    expect(store().fen).toBe(FREE_QUEEN);
    // The answer is played out on the board before Next.
    expect(store().movableFor).toBe('white');
    expect(store().answerPlayed).toBe(false);
    expect(store().shapes).toEqual([{ orig: 'g4', dest: 'h5', brush: 'green' }]);
    expect(store().solutionMoves[0]?.san).toBe('gxh5');

    // SR (applyDrillResult, unchanged): the first miss reset the ladder;
    // retries add attempts but never move it.
    expect(b.timesAttempted).toBe(2 + DRILL_TRIES);
    expect(b.cycleNumber).toBe(0);
    expect(b.lastDrillFailed).toBe(true);
    expect(store().sessionLog).toEqual([false]);
    expect(store().totalAttempted).toBe(1);
    expect(store().totalCorrect).toBe(0);

    // Next waits for the answer; any other move is refused.
    store().advance();
    expect(store().phase).toBe('revealed');
    store().playRevealedAnswer({ from: 'g4', to: 'g5' });
    expect(store().answerPlayed).toBe(false);
    expect(store().fen).toBe(FREE_QUEEN);
    store().playRevealedAnswer({ from: 'g4', to: 'h5' });
    expect(store().answerPlayed).toBe(true);
    expect(store().movableFor).toBeNull();
    expect(store().fen).not.toBe(FREE_QUEEN);

    // Next brings it back (it was the only one): the session ends once it's solved.
    store().advance();
    await vi.waitFor(() => expect(store().phase).toBe('solving'));
    expect(store().missStreak).toBe(0);
    await store().processMove({ from: 'g4', to: 'h5' });
    expect(store().phase).toBe('correct');
    expect(store().sessionLog).toEqual([false]);
    expect([store().totalAttempted, store().totalCorrect]).toEqual([1, 0]);
    store().advance();
    expect(store().phase).toBe('complete');
  });

  it('a position solved only after a miss comes back once more, then counts as solved', async () => {
    await start(makeBlunder());
    await miss();
    await store().processMove({ from: 'g4', to: 'h5' });
    expect(missesLeft(store())).toBe(1);
    store().advance();
    await vi.waitFor(() => expect(store().phase).toBe('solving'));
    await store().processMove({ from: 'g4', to: 'h5' });
    expect(missesLeft(store())).toBe(0);
    store().advance();
    expect(store().phase).toBe('complete');
  });

  it('a solve on the third try is still a solve (no reveal)', async () => {
    await start(makeBlunder());
    await miss();
    await miss();
    await store().processMove({ from: 'g4', to: 'h5' });
    expect(store().phase).toBe('correct');
    expect(store().sessionLog).toEqual([false]);
  });

  it('counts the mastery boxes a session fills: a clean solve climbs, a solve after a miss does not', async () => {
    await start(makeBlunder({ cycle_number: 3 }));
    await store().processMove({ from: 'g4', to: 'h5' });
    expect([store().boxesUp, store().newlyMastered]).toEqual([1, 1]);

    store().reset();
    expect([store().boxesUp, store().newlyMastered]).toEqual([0, 0]);
    await start(makeBlunder());
    await miss();
    await store().processMove({ from: 'g4', to: 'h5' });
    expect([store().boxesUp, store().newlyMastered]).toEqual([0, 0]);
  });

  it('opening drills reveal the theory move as their verdict', async () => {
    await start(
      makeBlunder({
        kind: 'opening',
        drill_data: {
          v: 2,
          source: 'book',
          openingFamily: 'Test Opening',
          openingName: null,
          positionGames: 20,
          theoryMoves: [{ uci: 'g4h5', san: 'gxh5', games: 12, share: 60, moverWinPct: 55, tier: 'otb' }],
        },
      }),
    );
    for (let i = 0; i < DRILL_TRIES; i++) await miss();
    expect(store().phase).toBe('revealed');
    expect(store().openingVerdict).toMatchObject({ kind: 'book', san: 'gxh5', uci: 'g4h5' });
  });
});
