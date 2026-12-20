import { describe, expect, it } from 'vitest';
import { endgameFacts } from './endgameRecord';

const rows = (endgame: string | null, outcomes: string) =>
  [...outcomes].map((c) => ({ endgame, outcome: c === 'W' ? ('win' as const) : c === 'L' ? ('loss' as const) : ('draw' as const) }));

describe('endgameFacts', () => {
  it('says how many level endings were lost', () => {
    expect(endgameFacts(rows('rook:level', 'LLLLLLLLWWWDDDD')).get('rook')).toEqual({ kind: 'levelLost', type: 'rook', n: 8, of: 15, pct: 53 });
  });
  it('falls back to the better endings not won', () => {
    expect(endgameFacts([...rows('pawn:level', 'LL'), ...rows('pawn:ahead', 'WWWWLD')]).get('pawn')).toEqual({ kind: 'aheadMissed', type: 'pawn', n: 2, of: 6, pct: 33 });
  });
  it('stays quiet with too few games', () => {
    expect(endgameFacts([...rows('rook:level', 'LLLL'), ...rows('none', 'LLLLLLL'), ...rows(null, 'LLLLLLL')]).size).toBe(0);
  });
});
