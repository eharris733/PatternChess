import { beforeEach, describe, expect, it } from 'vitest';
import { STORY_BOTS } from '../bots/pathways';
import { BOTS } from '../bots/roster';
import {
  defaultEndgameOpponent,
  endgameOpponent,
  endgameBotMover,
  nearestRosterBot,
  rivals,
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

  it('offers Stockfish and every character, the story ones around your rating', () => {
    const all = rivals(1500);
    expect(all[0]).toMatchObject({ rival: { id: 'stockfish' }, elo: null });
    expect(all).toHaveLength(1 + BOTS.length + STORY_BOTS.length);
    expect(all.find((r) => r.rival.id === 'malluk')?.elo).toBe(1700);
    expect(endgameOpponent(1500, 'stockfish')).toMatchObject({ elo: null, isDefault: false });
  });

  it('Stockfish leaves the reply to the engine', async () => {
    expect(await endgameBotMover(endgameOpponent(1500, 'stockfish'))([], null as never)).toBe('');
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
