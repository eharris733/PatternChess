import { describe, expect, it } from 'vitest';
import { PATH_RUNGS as APP_PATH_RUNGS } from '../../../../src/lib/progression';
import * as app from '../../../../src/lib/ratingPool';
import * as worker from './reportMath';
import {
  addDays,
  ratingTrend,
  motifSuccess,
  newlyMastered,
  parseMotifs,
  PATH_RUNGS,
  personalBests,
  rungProgress,
  rungsReached,
  signedChange,
  toughestPosition,
  weekStartOf,
  type DrilledRow,
  type WeekBlock,
} from './reportMath';

describe('PATH_RUNGS', () => {
  it('matches the app (src/lib/progression.ts)', () => {
    expect(PATH_RUNGS).toEqual(APP_PATH_RUNGS);
  });
});

describe('rating pools (copy of src/lib/ratingPool.ts)', () => {
  it('has the same constants', () => {
    for (const k of [
      'ESTIMATE_MOVES',
      'CHESSCOM_BLITZ_FROM',
      'CHESSCOM_RAPID_FROM',
      'LICHESS_BULLET_FROM',
      'LICHESS_BLITZ_FROM',
      'LICHESS_RAPID_FROM',
      'LICHESS_CLASSICAL_FROM',
      'SETTLED_SWING',
      'SETTLED_RUN',
      'MIN_SERIES_GAMES',
    ] as const) {
      expect(worker[k], k).toBe(app[k]);
    }
    expect(worker.RATING_POOLS).toEqual(app.RATING_POOLS);
  });

  it('gives the same pool and estimate for every kind of time control', () => {
    const tcs = ['-', '0+1', '15+0', '30+0', '60+3', '120+1', '180+2', '300+5', '480+0', '600', '900+15', '1800', '1/86400',
      '1 day per move', '10+0.1', '60+10', '', 'abc', null];
    for (const tc of tcs) {
      expect(worker.estimatedSeconds(tc), String(tc)).toBe(app.estimatedSeconds(tc));
      for (const p of ['lichess', 'chess.com', 'pgn', null]) expect(worker.ratingPool(p, tc), `${p} ${tc}`).toBe(app.ratingPool(p, tc));
    }
  });

  it('settles and counts series the same way', () => {
    const series = [
      [1500, 1652, 1741, 1705, 1760, 1731, 1745, 1752, 1740],
      [437, 512, 640, 794],
      [1500, 1505, 1510],
      [1000, 1200, 1210],
      [1500],
      [],
    ];
    for (const r of series) {
      expect(worker.settledStart(r)).toBe(app.settledStart(r));
      for (const w of [-1, 0, 1, 2]) for (const m of [2, 3]) expect(worker.countedRange(r, w, m)).toEqual(app.countedRange(r, w, m));
    }
  });
});

describe('ratingTrend', () => {
  const g = (user_rating: number, time_control = '180+2', platform = 'lichess', username = 'me') => ({
    rated: 1,
    user_rating,
    platform,
    time_control,
    username,
  });

  it('reads the most-played series inside one site pool', () => {
    // 5+5 is lichess rapid (500 s), so it never mixes with the 3+2 blitz games.
    expect(ratingTrend([g(1500), g(1510), g(1700, '300+5'), g(1520), g(1705, '300+5')])).toEqual({
      ratingNow: 1520,
      ratingWeekAgo: 1500,
      timeControl: 'blitz',
    });
    // chess.com Daily is its own rating, apart from 30-minute rapid.
    expect(ratingTrend([g(1168, '1800', 'chess.com'), g(1820, '1/86400', 'chess.com'), g(1830, '1/86400', 'chess.com')])).toEqual({
      ratingNow: 1830,
      ratingWeekAgo: 1820,
      timeControl: 'daily',
    });
  });

  it('skips a new account\'s provisional swings', () => {
    expect(ratingTrend([g(437), g(600), g(760), g(794), g(800), g(812)])).toEqual({ ratingNow: 812, ratingWeekAgo: 794, timeControl: 'blitz' });
    expect(ratingTrend([g(437), g(600), g(794)])).toEqual({ ratingNow: null, ratingWeekAgo: null, timeControl: null });
  });

  it('keeps two accounts apart', () => {
    expect(ratingTrend([g(400, '300', 'chess.com', 'Old'), g(1350, '300', 'chess.com', 'new'), g(1360, '300', 'chess.com', 'new')])).toMatchObject({
      ratingNow: 1360,
      ratingWeekAgo: 1350,
    });
  });
});

describe('rung math', () => {
  it('counts a rung reached exactly at its threshold', () => {
    expect(rungsReached(9)).toBe(0);
    expect(rungsReached(10)).toBe(1);
    expect(rungsReached(24)).toBe(1);
    expect(rungsReached(25)).toBe(2);
    expect(rungsReached(1000)).toBe(PATH_RUNGS.length);
    expect(rungsReached(5000)).toBe(PATH_RUNGS.length);
  });

  it('climbed = rungs after - rungs before, with the next rung and distance', () => {
    expect(rungProgress(9, 10)).toEqual({ climbed: 1, nextAt: 25, toNext: 15 });
    expect(rungProgress(10, 24)).toEqual({ climbed: 0, nextAt: 25, toNext: 1 });
    expect(rungProgress(8, 60)).toEqual({ climbed: 3, nextAt: 100, toNext: 40 });
    expect(rungProgress(0, 0)).toEqual({ climbed: 0, nextAt: 10, toNext: 10 });
  });

  it('has no next rung at the top', () => {
    expect(rungProgress(990, 1000)).toEqual({ climbed: 1, nextAt: null, toNext: null });
    expect(rungProgress(1200, 1300)).toEqual({ climbed: 0, nextAt: null, toNext: null });
  });
});

const wk = (n: number, over: Partial<WeekBlock> = {}): WeekBlock => ({ wk: n, attempted: 10, solved: 8, minutes: 30, activeDays: 3, ...over });

describe('personalBests', () => {
  it('beats every earlier week', () => {
    const weeks = [wk(0, { solved: 20, activeDays: 6, minutes: 90 }), wk(1, { solved: 19 }), wk(2), wk(5, { activeDays: 5 })];
    expect(personalBests(weeks)).toEqual(['most-solved-week', 'most-active-days', 'most-minutes-week']);
  });

  it('a tie is not a record', () => {
    expect(personalBests([wk(0, { solved: 19 }), wk(1, { solved: 19 }), wk(2)])).not.toContain('most-solved-week');
  });

  it('needs two earlier weeks with training', () => {
    expect(personalBests([wk(0, { solved: 50 }), wk(1)])).toEqual([]);
    expect(personalBests([wk(0, { solved: 50 }), wk(1), wk(2, { attempted: 0, solved: 0 })])).toEqual([]);
  });

  it('ignores records below the floor', () => {
    const weeks = [wk(0, { solved: 4, activeDays: 1, minutes: 9 }), wk(1, { solved: 1, activeDays: 0, minutes: 2 }), wk(2, { solved: 0, activeDays: 0, minutes: 0 })];
    expect(personalBests(weeks)).toEqual([]);
  });

  it('nothing without a session this week', () => {
    expect(personalBests([wk(1), wk(2), wk(3)])).toEqual([]);
  });
});

let id = 0;
const pos = (over: Partial<DrilledRow> = {}): DrilledRow => ({
  id: `b${++id}`,
  fen: `fen ${id} w - - 0 1`,
  kind: 'tactic',
  motifs: ['missedFork'],
  wk: 0,
  lastDrillFailed: false,
  cycleNumber: 1,
  timesAttempted: 1,
  timesCorrect: 1,
  retired: false,
  lastDrilledAt: '2026-11-28T10:00:00.000Z',
  ...over,
});

describe('motifSuccess', () => {
  it('picks the motif drilled most this week, with first-try solves', () => {
    const rows = [
      pos(),
      pos({ lastDrillFailed: true }),
      pos({ motifs: ['missedFork', 'missedPin'] }),
      pos({ motifs: ['missedPin'] }),
      pos({ wk: 1 }),
      pos({ wk: 1, lastDrillFailed: true }),
      pos({ kind: 'endgame' }),
    ];
    expect(motifSuccess(rows)).toEqual({ motif: 'missedFork', solved: 2, attempted: 3, prevSolved: 1, prevAttempted: 2 });
  });

  it('needs three positions and a known motif', () => {
    expect(motifSuccess([pos(), pos()])).toBeNull();
    expect(motifSuccess([pos(), pos(), pos()], (m) => m !== 'missedFork')).toBeNull();
  });
});

describe('toughestPosition', () => {
  it('most lifetime misses among positions failed this week', () => {
    const a = pos({ lastDrillFailed: true, timesAttempted: 5, timesCorrect: 2 });
    const rows = [
      a,
      pos({ lastDrillFailed: true, timesAttempted: 4, timesCorrect: 2 }),
      pos({ lastDrillFailed: false, timesAttempted: 9, timesCorrect: 1 }), // solved last time
      pos({ lastDrillFailed: true, timesAttempted: 9, timesCorrect: 0, wk: 1 }), // last week
      pos({ lastDrillFailed: true, timesAttempted: 9, timesCorrect: 0, retired: true }),
      pos({ lastDrillFailed: true, timesAttempted: 9, timesCorrect: 0, kind: 'opening' }),
    ];
    expect(toughestPosition(rows)).toEqual({ blunderId: a.id, fen: a.fen, misses: 3 });
  });

  it('ties go to the latest drilled; one miss is not "toughest"', () => {
    const early = pos({ lastDrillFailed: true, timesAttempted: 3, timesCorrect: 1, lastDrilledAt: '2026-11-25T00:00:00.000Z' });
    const late = pos({ lastDrillFailed: true, timesAttempted: 2, timesCorrect: 0, lastDrilledAt: '2026-11-27T00:00:00.000Z' });
    expect(toughestPosition([early, late])?.blunderId).toBe(late.id);
    expect(toughestPosition([pos({ lastDrillFailed: true, timesAttempted: 1, timesCorrect: 0 })])).toBeNull();
  });
});

describe('helpers', () => {
  it('newlyMastered = cycle 4 and passed, per week', () => {
    const rows = [pos({ cycleNumber: 4 }), pos({ cycleNumber: 4, lastDrillFailed: true }), pos({ cycleNumber: 4, wk: 1 }), pos({ cycleNumber: 3 })];
    expect(newlyMastered(rows, 0)).toBe(1);
    expect(newlyMastered(rows, 1)).toBe(1);
  });

  it('parseMotifs tolerates junk', () => {
    expect(parseMotifs('["missedFork","missedPin"]')).toEqual(['missedFork', 'missedPin']);
    expect(parseMotifs('nope')).toEqual([]);
    expect(parseMotifs(null)).toEqual([]);
    expect(parseMotifs(['a', 1])).toEqual(['a']);
  });

  it('signedChange', () => {
    expect(signedChange(6, 4)).toBe('+2');
    expect(signedChange(9, 11)).toBe('-2');
    expect(signedChange(3, 3)).toBe('');
  });

  it('weekStartOf = the local Monday', () => {
    expect(weekStartOf('2026-11-29', 7)).toBe('2026-11-23'); // Sunday
    expect(weekStartOf('2026-11-28', 6)).toBe('2026-11-23'); // Saturday
    expect(weekStartOf('2026-11-23', 1)).toBe('2026-11-23'); // Monday
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});
