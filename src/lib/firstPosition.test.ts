import { describe, expect, it } from 'vitest';
import { FIRST_POSITION_GATE, firstPositionReady } from './firstPosition';

const base = { positions: 1, maxSwing: 20, gamesAnalyzed: 1, importDone: false, msSinceFirst: 0 };

describe('firstPositionReady', () => {
  it('never starts without a position', () => {
    expect(firstPositionReady({ ...base, positions: 0, importDone: true })).toBe(false);
  });

  it('waits briefly for a bigger position early in the import', () => {
    expect(firstPositionReady(base)).toBe(false);
  });

  it('starts on a big position, after a few games, after the wait, or when the import is over', () => {
    expect(firstPositionReady({ ...base, maxSwing: FIRST_POSITION_GATE.bigSwing })).toBe(true);
    expect(firstPositionReady({ ...base, gamesAnalyzed: FIRST_POSITION_GATE.minGamesAnalyzed })).toBe(true);
    expect(firstPositionReady({ ...base, msSinceFirst: FIRST_POSITION_GATE.maxWaitMs })).toBe(true);
    expect(firstPositionReady({ ...base, importDone: true })).toBe(true);
  });
});
