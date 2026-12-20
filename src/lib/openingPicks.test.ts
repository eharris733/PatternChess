import { describe, expect, it } from 'vitest';
import type { Blunder } from '../models/blunder';
import type { OpeningRow } from './openingTable';
import { OPENING_SESSION_SIZE, openingPicks, openingSession, sessionOpeningKey } from './openingPicks';

const drill = (id: string, family: string | null, turn: 'w' | 'b', due = 0): Blunder =>
  ({
    id,
    kind: 'opening',
    fen: `rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR ${turn} KQkq - 0 1`,
    sideToMove: turn,
    drillData: family ? { openingFamily: family } : null,
    nextDrillAt: new Date(due),
  }) as unknown as Blunder;

const row = (key: string, games: number) => ({ key, games, wins: games / 2 }) as OpeningRow;

describe('sessionOpeningKey', () => {
  it('names the opening when the whole session was one', () => {
    expect(sessionOpeningKey([drill('a', 'French Defense', 'b'), drill('b', 'French Defense', 'b')])).toBe('French Defense|b');
  });
  it('is null for a mix, for both colours, for an unknown opening and for nothing', () => {
    expect(sessionOpeningKey([drill('a', 'French Defense', 'b'), drill('b', 'English Opening', 'w')])).toBeNull();
    expect(sessionOpeningKey([drill('a', 'French Defense', 'b'), drill('b', 'French Defense', 'w')])).toBeNull();
    expect(sessionOpeningKey([drill('a', null, 'b')])).toBeNull();
    expect(sessionOpeningKey([])).toBeNull();
  });
});

describe('openingPicks', () => {
  it('lists openings with drills, most played first', () => {
    const drills = [drill('a', 'English Opening', 'w'), drill('b', 'French Defense', 'b'), drill('c', 'French Defense', 'b')];
    const picks = openingPicks(drills, [row('French Defense|b', 22), row('English Opening|w', 17), row('Scotch Game|w', 40)]);
    expect(picks).toEqual([
      { key: 'French Defense|b', family: 'French Defense', color: 'black', games: 22, wonPct: 50, drills: 2 },
      { key: 'English Opening|w', family: 'English Opening', color: 'white', games: 17, wonPct: 50, drills: 1 },
    ]);
  });
  it('still lists an opening the games table has no row for, last', () => {
    expect(openingPicks([drill('a', 'Bird Opening', 'w'), drill('b', 'French Defense', 'b')], [row('French Defense|b', 3)]).map((p) => p.key)).toEqual([
      'French Defense|b',
      'Bird Opening|w',
    ]);
  });
});

describe('openingSession', () => {
  it('stays on the opening: unplayed positions first, then the soonest due', () => {
    const drills = [
      drill('played', 'French Defense', 'b', 1),
      drill('late', 'French Defense', 'b', 50),
      drill('soon', 'French Defense', 'b', 10),
      drill('other', 'English Opening', 'w', 0),
    ];
    expect(openingSession(drills, 'French Defense|b', 'French Defense', new Set(['played']))).toEqual({
      blunderIds: ['soon', 'late', 'played'],
      focusLabel: 'French Defense',
      returnTo: '/openings',
    });
  });
  it('caps a session and is null with no drills', () => {
    const many = Array.from({ length: 30 }, (_, i) => drill(`d${i}`, 'French Defense', 'b', i));
    expect(openingSession(many, 'French Defense|b', 'x', new Set())?.blunderIds).toHaveLength(OPENING_SESSION_SIZE);
    expect(openingSession(many, 'English Opening|w', 'x', new Set())).toBeNull();
  });
});
