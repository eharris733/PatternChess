import { describe, expect, it } from 'vitest';
import { defaultFocusForTable, openingTable, type OpeningGameRow } from './openingTable';
import { openingKey } from './openingFocus';

let n = 0;
const g = (
  family: string | null,
  color: 'white' | 'black',
  outcome: 'win' | 'loss' | 'draw' | null,
  category: OpeningGameRow['category'] = 'rapid',
  day = n,
): OpeningGameRow => ({
  id: `g${n++}`,
  family,
  color,
  outcome,
  category,
  playedAt: new Date(Date.UTC(2026, 0, 1 + day)).toISOString(),
});

describe('openingTable', () => {
  it('groups by family and colour, most played first, with W/L/D', () => {
    const t = openingTable(
      [
        g('Caro-Kann Defense', 'black', 'loss'),
        g('Caro-Kann Defense', 'black', 'win'),
        g('Caro-Kann Defense', 'black', 'draw'),
        g('Caro-Kann Defense', 'white', 'win'),
        g('Vienna Game', 'white', 'win'),
        g('Vienna Game', 'white', 'win'),
        g(null, 'white', 'win'),
        g('Vienna Game', 'white', null),
      ],
      [],
    );
    expect(t.timeControls).toBeNull();
    expect(t.rows.map((r) => [r.key, r.games, r.wins, r.draws, r.losses])).toEqual([
      ['Caro-Kann Defense|b', 3, 1, 1, 1],
      ['Vienna Game|w', 2, 2, 0, 0],
      ['Caro-Kann Defense|w', 1, 1, 0, 0],
    ]);
  });

  it('keeps the last ten results, oldest first', () => {
    const games = Array.from({ length: 12 }, (_, i) => g('Sicilian Defense', 'black', i < 2 ? 'draw' : i % 2 ? 'win' : 'loss', 'rapid', 30 - i));
    const [row] = openingTable(games, []).rows;
    expect(row.recent).toHaveLength(10);
    // Day 30 - i: i = 0 is the newest game (a draw), so it ends the list.
    expect(row.recent[9]).toBe('D');
    expect(row.recent[8]).toBe('D');
  });

  it('narrows to the picked time controls, falling back to every game when none match', () => {
    const games = [g('A', 'white', 'win', 'blitz'), g('B', 'white', 'win', 'rapid'), g('B', 'white', 'loss', null)];
    const rapid = openingTable(games, ['rapid']);
    expect(rapid.timeControls).toEqual(['rapid']);
    expect(rapid.rows.map((r) => r.key)).toEqual(['B|w']);
    expect(openingTable(games, ['classical']).timeControls).toBeNull();
    expect(openingTable(games, ['bullet', 'blitz', 'rapid', 'classical']).timeControls).toBeNull();
  });
});

describe('defaultFocusForTable', () => {
  it('picks the lowest-scoring of the top four as Working on', () => {
    const rows = [
      ...Array.from({ length: 6 }, (_, i) => g('Vienna Game', 'white', i < 5 ? 'win' : 'loss')),
      ...Array.from({ length: 5 }, (_, i) => g('Caro-Kann Defense', 'black', i < 1 ? 'win' : 'loss')),
      ...Array.from({ length: 4 }, (_, i) => g('Sicilian Defense', 'black', i < 2 ? 'win' : 'loss')),
    ];
    expect(defaultFocusForTable(openingTable(rows, []))).toEqual({ working: [openingKey('Caro-Kann Defense', 'black')], out: [] });
  });

  it('is null with no table or no openings', () => {
    expect(defaultFocusForTable(null)).toBeNull();
    expect(defaultFocusForTable(openingTable([], []))).toBeNull();
  });
});
