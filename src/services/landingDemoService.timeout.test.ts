import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The demo's engine time limits (2026-12-01): a Stockfish that never starts,
 * or a game whose analysis never ends, must end the run instead of leaving
 * the visitor on a spinner. Engine and analysis are mocked; timers are fake.
 */

const engine = { stop: vi.fn() };
const getStockfish = vi.fn(() => Promise.resolve(engine));
const analyzePgn = vi.fn();

vi.mock('../hooks/useStockfish', () => ({ getStockfish: () => getStockfish() }));
vi.mock('./analysisService', () => ({ analyzePgn: (...args: unknown[]) => analyzePgn(...args) }));
vi.mock('../chess/openingClassifier', () => ({
  loadOpeningBook: () => Promise.reject(new Error('no book in tests')),
  classifyMoves: () => null,
  movesFromPgn: () => null,
}));

const { runDemoAnalysis } = await import('./landingDemoService');

const PGN = (n: number) =>
  `[Event "Rated"]\n[Site "https://lichess.org/g${n}"]\n[White "someone"]\n[Black "other"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 1-0\n`;

beforeEach(() => {
  vi.useFakeTimers();
  engine.stop.mockClear();
  getStockfish.mockImplementation(() => Promise.resolve(engine));
  analyzePgn.mockReset();
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(`${PGN(1)}\n\n${PGN(2)}`, { status: 200 }))),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const run = () =>
  runDemoAnalysis({ platform: 'lichess', username: 'someone', onProgress: () => {}, signal: new AbortController().signal });

describe('runDemoAnalysis time limits', () => {
  it('ends as engine-failed when Stockfish never starts', async () => {
    getStockfish.mockImplementation(() => new Promise(() => {}));
    const result = run();
    const check = expect(result).rejects.toMatchObject({ code: 'engine-failed' });
    await vi.advanceTimersByTimeAsync(21_000);
    await check;
  });

  it('ends as engine-failed when the first game never finishes', async () => {
    analyzePgn.mockImplementation(() => new Promise(() => {}));
    const result = run();
    const check = expect(result).rejects.toMatchObject({ code: 'engine-failed' });
    await vi.advanceTimersByTimeAsync(41_000);
    await check;
    expect(engine.stop).toHaveBeenCalled();
  });

  it('builds the plan from the games done when a later game hangs', async () => {
    analyzePgn
      .mockImplementationOnce(() => Promise.resolve({ blunders: [], positions: [{}, {}, {}] }))
      .mockImplementationOnce(() => new Promise(() => {}));
    const result = run();
    await vi.advanceTimersByTimeAsync(60_000);
    const r = await result;
    expect(r.partial).toBe(true);
    expect(r.gamesAnalyzed).toBe(1);
    expect(r.positionsAnalyzed).toBe(3);
  });
});
