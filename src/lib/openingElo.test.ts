import { describe, expect, it } from 'vitest';
import { bestScoreByColor, eloForScore, openingEloAtStake, openingScore, type OpeningResults } from './openingElo';

const op = (key: string, color: 'white' | 'black', wins: number, draws: number, losses: number): OpeningResults => ({
  key,
  color,
  games: wins + draws + losses,
  wins,
  draws,
  losses,
});

describe('openingScore / eloForScore', () => {
  it('scores a draw as half a point', () => {
    expect(openingScore({ games: 4, wins: 1, draws: 2 })).toBe(0.5);
    expect(openingScore({ games: 0, wins: 0, draws: 0 })).toBe(0);
  });

  it('is the logistic Elo difference, 0 at an even score', () => {
    expect(eloForScore(0.5)).toBe(0);
    expect(eloForScore(0.75)).toBeCloseTo(190.85, 1);
    expect(eloForScore(0.25)).toBeCloseTo(-190.85, 1);
  });

  it('clamps S away from 0 and 1', () => {
    expect(Number.isFinite(eloForScore(1))).toBe(true);
    expect(Number.isFinite(eloForScore(0))).toBe(true);
    expect(eloForScore(1)).toBe(eloForScore(0.99));
  });
});

describe('bestScoreByColor', () => {
  it('ignores openings with fewer than 5 games', () => {
    const best = bestScoreByColor([op('a|w', 'white', 4, 0, 0), op('b|w', 'white', 3, 0, 3), op('c|b', 'black', 1, 0, 1)]);
    expect(best.white).toBe(0.5);
    expect(best.black).toBeNull();
  });
});

describe('openingEloAtStake', () => {
  it('re-scores an opening at the best same-colour score', () => {
    // White: Vienna 8/10, London 4/10. Black: Caro 3/10. Overall 15/30 = 0.5.
    const ops = [op('vienna|w', 'white', 8, 0, 2), op('london|w', 'white', 4, 0, 6), op('caro|b', 'black', 3, 0, 7)];
    const { perOpening, total } = openingEloAtStake(ops);
    // London at 0.8: +4 points → 19/30.
    expect(perOpening.get('london|w')).toBe(Math.round(eloForScore(19 / 30)));
    // The best opening has nothing at stake, and so does a colour's only opening.
    expect(perOpening.get('vienna|w')).toBe(0);
    expect(perOpening.get('caro|b')).toBe(0);
    expect(total).toBe(perOpening.get('london|w'));
  });

  it('the total re-scores every opening at once', () => {
    const ops = [
      op('a|w', 'white', 6, 0, 4),
      op('b|w', 'white', 3, 2, 5),
      op('c|b', 'black', 5, 0, 5),
      op('d|b', 'black', 1, 0, 5),
    ];
    const { perOpening, total } = openingEloAtStake(ops);
    // b: 0.4 → 0.6 (+2), d: 1/6 → 0.5 (+2). Overall 16/36 → 20/36.
    const base = eloForScore(16 / 36);
    expect(perOpening.get('b|w')).toBe(Math.round(eloForScore(18 / 36) - base));
    expect(perOpening.get('d|b')).toBe(Math.round(eloForScore(18 / 36) - base));
    expect(total).toBe(Math.round(eloForScore(20 / 36) - base));
    expect(total).toBeGreaterThan(perOpening.get('b|w')!);
  });

  it('leaves openings with no leak at 0 and out of the total', () => {
    const ops = [
      op('a|w', 'white', 6, 0, 4),
      op('b|w', 'white', 3, 2, 5),
      op('c|b', 'black', 5, 0, 5),
      op('d|b', 'black', 1, 0, 5),
    ];
    const { perOpening, total } = openingEloAtStake(ops, (o) => o.key !== 'b|w');
    const base = eloForScore(16 / 36);
    expect(perOpening.get('b|w')).toBe(0);
    expect(total).toBe(Math.round(eloForScore(18 / 36) - base));
    expect(total).toBe(perOpening.get('d|b'));
  });

  it('is zero with no games', () => {
    expect(openingEloAtStake([])).toEqual({ perOpening: new Map(), total: 0 });
  });
});
