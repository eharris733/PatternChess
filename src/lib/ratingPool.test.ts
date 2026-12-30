import { describe, expect, it } from 'vitest';
import { countedRange, estimatedSeconds, ratingPool, seriesChange, settledStart } from './ratingPool';

describe('estimatedSeconds', () => {
  it('is base + 40 × increment', () => {
    expect(estimatedSeconds('300+5')).toBe(500);
    expect(estimatedSeconds('600')).toBe(600);
    expect(estimatedSeconds('0+1')).toBe(40);
    expect(estimatedSeconds('10+0.1')).toBe(14);
  });
  it('is null for anything that is not a live control', () => {
    for (const tc of [null, undefined, '', '-', 'abc', '1/86400'.slice(1)]) expect(estimatedSeconds(tc)).toBeNull();
  });
});

describe('ratingPool: chess.com (estimated length; bullet < 3 min ≤ blitz < 10 min ≤ rapid; Daily apart)', () => {
  // The table in chess.com's help article "Why are there different ratings in live chess?".
  it.each([
    ['300', 'blitz'], // 5 | 0
    ['600', 'rapid'], // 10 | 0
    ['120+12', 'rapid'], // 2 | 12 = 10 min
    ['180', 'blitz'], // 3 | 0
    ['240+4', 'blitz'], // 4 | 4 = 6.5 min
    ['900+10', 'rapid'], // 15 | 10 = 22 min
    ['60+5', 'blitz'], // 1 | 5 = 4.3 min
    ['60', 'bullet'], // 1 | 0
  ])('help-article example %s is %s', (tc, pool) => {
    expect(ratingPool('chess.com', tc)).toBe(pool);
  });

  it.each([
    // Every chess.com control in production (2026-12-30).
    ['30', 'bullet'],
    ['10+0.1', 'bullet'],
    ['20+1', 'bullet'], // 60 s
    ['60+1', 'bullet'], // 100 s
    ['120', 'bullet'],
    ['120+1', 'bullet'], // 160 s
    ['60+10', 'blitz'], // 460 s: bullet by base, blitz on chess.com
    ['180+1', 'blitz'],
    ['180+2', 'blitz'],
    ['180+3', 'blitz'],
    ['300+1', 'blitz'],
    ['300+2', 'blitz'],
    ['300+3', 'blitz'],
    ['300+5', 'blitz'], // 500 s
    ['600+2', 'rapid'],
    ['600+5', 'rapid'],
    ['600+6', 'rapid'],
    ['600+10', 'rapid'],
    ['900', 'rapid'],
    ['900+3', 'rapid'],
    ['1200', 'rapid'],
    ['1800', 'rapid'], // 30 min: time_category says classical, chess.com rates it rapid
    ['1810', 'rapid'],
    ['3600', 'rapid'],
    ['3600+60', 'rapid'],
    ['7200', 'rapid'],
    ['1/86400', 'daily'],
    ['1/259200', 'daily'],
    ['1/432000', 'daily'],
    ['1/604800', 'daily'],
    ['1/1209600', 'daily'],
    ['1 day per move', 'daily'],
  ])('%s is %s', (tc, pool) => {
    expect(ratingPool('chess.com', tc)).toBe(pool);
  });
});

describe('ratingPool: lichess (chess.Speed by estimated length; correspondence apart)', () => {
  it.each([
    ['15+0', 'ultrabullet'], // ¼+0
    ['29+0', 'ultrabullet'],
    ['0+1', 'bullet'], // 40 s
    ['15+1', 'bullet'], // 55 s
    ['30+0', 'bullet'], // ½+0: 30 s is bullet
    ['45+0', 'bullet'],
    ['60+0', 'bullet'],
    ['90+2', 'bullet'], // 170 s
    ['120+1', 'bullet'], // 160 s
    ['60+3', 'blitz'], // 180 s: bullet by base, blitz on lichess
    ['120+2', 'blitz'], // 200 s
    ['0+5', 'blitz'], // 200 s
    ['180+0', 'blitz'],
    ['180+2', 'blitz'], // 260 s
    ['300+0', 'blitz'],
    ['300+3', 'blitz'], // 420 s
    ['300+5', 'rapid'], // 500 s: blitz by base, rapid on lichess
    ['420+2', 'rapid'], // 500 s
    ['420+3', 'rapid'],
    ['480+0', 'rapid'], // 8+0 is rapid
    ['600+0', 'rapid'],
    ['600+5', 'rapid'],
    ['900+10', 'rapid'], // 1300 s
    ['1200+0', 'rapid'],
    ['900+15', 'classical'], // 1500 s: rapid by base, classical on lichess
    ['1200+10', 'classical'], // 1600 s
    ['15+60', 'classical'], // 2415 s
    ['1500+0', 'classical'], // 25+0
    ['1800+0', 'classical'],
    ['2700+45', 'classical'],
    ['-', 'correspondence'], // the PGN export's correspondence TimeControl
    ['1 day per move', 'correspondence'],
    ['3 days per move', 'correspondence'],
  ])('%s is %s', (tc, pool) => {
    expect(ratingPool('lichess', tc)).toBe(pool);
  });

  it('puts the boundaries where lichess does (29 s ultrabullet, 179 bullet, 479 blitz, 1499 rapid)', () => {
    expect(ratingPool('lichess', '29+0')).toBe('ultrabullet');
    expect(ratingPool('lichess', '179+0')).toBe('bullet');
    expect(ratingPool('lichess', '479+0')).toBe('blitz');
    expect(ratingPool('lichess', '1499+0')).toBe('rapid');
  });
});

describe('ratingPool: no pool', () => {
  it('for uploads, unknown platforms and unreadable controls', () => {
    expect(ratingPool('pgn', '300+0')).toBeNull();
    expect(ratingPool(null, '300+0')).toBeNull();
    expect(ratingPool('lichess', null)).toBeNull();
    expect(ratingPool('lichess', '')).toBeNull();
    expect(ratingPool('chess.com', '-')).toBeNull();
    expect(ratingPool('chess.com', 'abc')).toBeNull();
  });
});

describe('settledStart', () => {
  it('is 0 for an established rating (changes of a few points)', () => {
    expect(settledStart([1500, 1508, 1501, 1493, 1500, 1510])).toBe(0);
  });

  it('skips a new account while its rating swings, from production shapes', () => {
    // lichess classical from the default 1500: +152, +89, −36, +55, −29, then calm.
    expect(settledStart([1500, 1652, 1741, 1705, 1760, 1731, 1745, 1752, 1740])).toBe(5);
    // chess.com account opened at 400 ("beginner") by a ~1300 player.
    expect(settledStart([370, 470, 566, 637, 700, 760, 812, 850, 880, 899, 910, 904, 915, 920])).toBe(8);
  });

  it('needs every one of the next three changes within 20 points', () => {
    expect(settledStart([1500, 1510, 1520, 1545, 1550, 1555, 1560])).toBe(3);
    expect(settledStart([1500, 1520, 1540, 1560])).toBe(0); // exactly 20 is settled
  });

  it('accepts a shorter run when the history ends (at least one change)', () => {
    expect(settledStart([1000, 1200, 1210])).toBe(1);
    expect(settledStart([1000, 1200])).toBeNull();
    expect(settledStart([1500])).toBeNull();
    expect(settledStart([])).toBeNull();
  });

  it('is null when the series never settles', () => {
    expect(settledStart([437, 512, 640, 794])).toBeNull();
  });
});

describe('countedRange / seriesChange', () => {
  it('counts from the first game in the window when the rating settled before it', () => {
    // Joined at index 2; settled at 0.
    expect(countedRange([1500, 1505, 1510, 1515, 1530], 2)).toEqual({ start: 2, end: 4 });
    expect(seriesChange([1500, 1505, 1510, 1515, 1530], 2)).toBe(20);
  });

  it('counts from the settled start when that is later than the window start', () => {
    // The 437 → 794 kind of start: provisional swings, then calm.
    const r = [437, 600, 760, 794, 800, 812, 805, 815];
    expect(countedRange(r, 0)).toEqual({ start: 3, end: 7 });
    expect(seriesChange(r, 0)).toBe(21);
  });

  it('needs MIN_SERIES_GAMES (3) counted games, or the given minimum', () => {
    expect(countedRange([1500, 1505, 1510, 1515], 2)).toBeNull();
    expect(countedRange([1500, 1505, 1510, 1515], 2, 2)).toEqual({ start: 2, end: 3 });
  });

  it('is null without a game in the window or a settled start', () => {
    expect(countedRange([1500, 1505, 1510], -1)).toBeNull();
    expect(countedRange([1500, 1505, 1510], 3)).toBeNull();
    expect(countedRange([437, 512, 640, 794], 0)).toBeNull();
  });
});
