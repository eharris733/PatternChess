import { beforeEach, describe, expect, it } from 'vitest';
import { BOTS } from '../bots/roster';
import {
  defaultEndgameOpponent,
  endgameOpponent,
  nearestRosterBot,
  readEndgameBot,
  writeEndgameBot,
} from './endgameBot';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  globalThis.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  } as Storage;
});

describe('endgame bot choice', () => {
  it('names the roster villain nearest rating + 200, playing at rating + 200', () => {
    const opp = defaultEndgameOpponent(1520);
    expect(opp.elo).toBe(1720);
    expect(opp.bot.id).toBe('smothered-mate'); // 1800 beats 1600
    expect(opp.isDefault).toBe(true);
    expect(defaultEndgameOpponent(1000).bot.id).toBe('rookler'); // 1200
    expect(defaultEndgameOpponent(2400).bot.id).toBe('clown-with-the-crown');
    expect(defaultEndgameOpponent(2400).elo).toBe(2600);
  });

  it('breaks a tie toward the stronger villain', () => {
    expect(nearestRosterBot(1700).elo).toBe(1800);
    expect(nearestRosterBot(100).id).toBe(BOTS[0].id);
  });

  it('a saved villain plays at its own rating; the default one is no override', () => {
    const pick = endgameOpponent(1520, 'two-knights');
    expect(pick).toMatchObject({ elo: 1400, isDefault: false });
    expect(pick.bot.id).toBe('two-knights');
    expect(endgameOpponent(1520, 'smothered-mate')).toMatchObject({ elo: 1720, isDefault: true });
    expect(endgameOpponent(1520, 'no-such-bot').isDefault).toBe(true);
  });

  it('remembers the pick per user', () => {
    writeEndgameBot('u1', 'two-knights');
    expect(readEndgameBot('u1')).toBe('two-knights');
    expect(readEndgameBot('u2')).toBeNull();
    writeEndgameBot('u1', null);
    expect(readEndgameBot('u1')).toBeNull();
    store.set('pc:endgame-bot:u1', 'gone');
    expect(readEndgameBot('u1')).toBeNull();
    expect(readEndgameBot(null)).toBeNull();
  });
});
