import { describe, expect, it } from 'vitest';
import { goalLineFrom, type GoalLineRow } from './goalLine';

const NOW = Date.parse('2026-12-16T12:00:00Z');
const day = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const row = (rating: number, daysAgo: number, category: GoalLineRow['category'] = 'rapid', platform = 'lichess'): GoalLineRow => ({
  platform,
  category,
  rated: true,
  user_rating: rating,
  played_at: day(daysAgo),
});

describe('goalLineFrom', () => {
  it('reads the newest rating and the change since a week ago', () => {
    const line = goalLineFrom([row(1700, 10), row(1720, 8), row(1735, 3), row(1742, 1)], {
      target: { tc: 'rapid', rating: 1900 },
      now: NOW,
    });
    expect(line).toEqual({ tc: 'rapid', platform: 'lichess', current: 1742, target: 1900, weekChange: 22 });
  });

  it('has no weekly change without a game from before the week', () => {
    expect(goalLineFrom([row(1500, 2), row(1510, 1)], { now: NOW })?.weekChange).toBeNull();
  });

  it('uses the most-played time control when no target is set, preferring the picked ones', () => {
    const rows = [row(1500, 1, 'blitz'), row(1510, 2, 'blitz'), row(1800, 1, 'rapid')];
    expect(goalLineFrom(rows, { now: NOW })?.tc).toBe('blitz');
    expect(goalLineFrom(rows, { now: NOW, preferred: ['rapid'] })).toMatchObject({ tc: 'rapid', current: 1800, target: null });
  });

  it('follows the platform played most in that time control', () => {
    const rows = [row(900, 1, 'rapid', 'chess.com'), row(910, 2, 'rapid', 'chess.com'), row(1500, 1, 'rapid', 'lichess')];
    expect(goalLineFrom(rows, { now: NOW })).toMatchObject({ platform: 'chess.com', current: 900 });
  });

  it('skips unrated, unclassified and uploaded games', () => {
    expect(goalLineFrom([{ ...row(1500, 1), rated: false }, { ...row(1500, 1), platform: 'pgn' }, { ...row(1500, 1), category: null }], { now: NOW })).toBeNull();
  });

  it('compares ratings inside one site pool (lichess 8+0 is rapid, apart from 3+2 blitz)', () => {
    const rows = [
      { ...row(1500, 10, 'blitz'), pool: 'blitz' as const },
      { ...row(1700, 9, 'blitz'), pool: 'rapid' as const },
      { ...row(1510, 3, 'blitz'), pool: 'blitz' as const },
      { ...row(1520, 1, 'blitz'), pool: 'blitz' as const },
      { ...row(1705, 2, 'blitz'), pool: 'rapid' as const },
    ];
    expect(goalLineFrom(rows, { now: NOW })).toMatchObject({ tc: 'blitz', current: 1520, weekChange: 20 });
  });

  it('has no weekly change while a new account\'s rating is still provisional', () => {
    const rows = [row(1500, 12), row(1652, 10), row(1741, 9), row(1705, 3), row(1760, 1)];
    expect(goalLineFrom(rows, { now: NOW })).toMatchObject({ current: 1760, weekChange: null });
  });
});
