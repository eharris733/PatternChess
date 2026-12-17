import { describe, expect, it } from 'vitest';
import {
  MAX_FOCUS_KEYS,
  defaultOpeningFocus,
  drillOpeningKey,
  focusStateOf,
  openingKey,
  planOpeningDrills,
  sanitizeOpeningFocus,
  withFocusState,
} from './openingFocus';

const WHITE = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1';
const BLACK = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const drill = (id: string, family: string | null, fen: string) => ({
  id,
  fen,
  sideToMove: 'white',
  drillData: { openingFamily: family, theoryMoves: [] },
});

describe('sanitizeOpeningFocus', () => {
  it('keeps valid keys, drops junk and duplicates', () => {
    expect(
      sanitizeOpeningFocus({ working: ['Caro-Kann Defense|b', 'Caro-Kann Defense|b', '|w', 'x|z', 'nobar', 3], out: ['Vienna Game|w'] }),
    ).toEqual({ working: ['Caro-Kann Defense|b'], out: ['Vienna Game|w'] });
  });

  it('a left-out opening is never also working on', () => {
    expect(sanitizeOpeningFocus({ working: ['A|w', 'B|b'], out: ['A|w'] })).toEqual({ working: ['B|b'], out: ['A|w'] });
  });

  it('caps each list and rejects non-objects', () => {
    const many = Array.from({ length: 100 }, (_, i) => `Opening ${i}|w`);
    expect(sanitizeOpeningFocus({ working: many, out: [] })!.working).toHaveLength(MAX_FOCUS_KEYS);
    expect(sanitizeOpeningFocus({ working: ['x'.repeat(200) + '|w'] })).toEqual({ working: [], out: [] });
    expect(sanitizeOpeningFocus(null)).toBeNull();
    expect(sanitizeOpeningFocus(['A|w'])).toBeNull();
    expect(sanitizeOpeningFocus('A|w')).toBeNull();
  });
});

describe('focus states', () => {
  it('moves one opening between working / in / out', () => {
    let f = withFocusState(null, 'A|w', 'working');
    expect(f).toEqual({ working: ['A|w'], out: [] });
    expect(focusStateOf(f, 'A|w')).toBe('working');
    f = withFocusState(f, 'A|w', 'out');
    expect(f).toEqual({ working: [], out: ['A|w'] });
    expect(focusStateOf(f, 'A|w')).toBe('out');
    f = withFocusState(f, 'A|w', 'in');
    expect(focusStateOf(f, 'A|w')).toBe('in');
    expect(focusStateOf(null, 'A|w')).toBe('in');
  });

  it('defaults to the lowest-scoring of the top openings', () => {
    expect(defaultOpeningFocus([{ key: 'A|w', score: 0.6 }, { key: 'B|b', score: 0.38 }, { key: 'C|b', score: 0.38 }])).toEqual({
      working: ['B|b'],
      out: [],
    });
    expect(defaultOpeningFocus([])).toBeNull();
  });
});

describe('planOpeningDrills', () => {
  it("keys a drill by its family and the FEN's side to move", () => {
    expect(drillOpeningKey(drill('1', 'Caro-Kann Defense', BLACK))).toBe(openingKey('Caro-Kann Defense', 'black'));
    expect(drillOpeningKey(drill('1', 'Vienna Game', WHITE))).toBe('Vienna Game|w');
    expect(drillOpeningKey(drill('1', null, WHITE))).toBeNull();
  });

  it('drops left-out openings and puts working-on openings first', () => {
    const list = [
      drill('vienna', 'Vienna Game', WHITE),
      drill('sicilian', 'Sicilian Defense', BLACK),
      drill('caro', 'Caro-Kann Defense', BLACK),
      drill('unknown', null, WHITE),
      drill('caro2', 'Caro-Kann Defense', BLACK),
    ];
    const focus = { working: ['Caro-Kann Defense|b'], out: ['Sicilian Defense|b'] };
    expect(planOpeningDrills(list, focus).map((d) => d.id)).toEqual(['caro', 'caro2', 'vienna', 'unknown']);
  });

  it('leaves the list alone with no focus, and a white key never matches a black drill', () => {
    const list = [drill('a', 'Sicilian Defense', BLACK), drill('b', 'Vienna Game', WHITE)];
    expect(planOpeningDrills(list, null).map((d) => d.id)).toEqual(['a', 'b']);
    expect(planOpeningDrills(list, { working: [], out: ['Sicilian Defense|w'] }).map((d) => d.id)).toEqual(['a', 'b']);
  });
});
