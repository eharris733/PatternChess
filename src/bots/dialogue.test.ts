import { describe, expect, it } from 'vitest';
import { createLineDeck } from './dialogue';
import { STORY_BOTS } from './pathways';

const quotes = { check: ['a', 'b', 'c'], greet: ['hi', 'hello'], draw: ['even', 'even'] };

describe('createLineDeck', () => {
  it('never says a line twice in one game, then says nothing', () => {
    const deck = createLineDeck(quotes, () => 0.5);
    const said = [deck.next('check'), deck.next('check'), deck.next('check')];
    expect(new Set(said)).toEqual(new Set(['a', 'b', 'c']));
    expect(deck.next('check')).toBeNull();
    expect(deck.next('botCapture')).toBeNull();
  });

  it('deals a duplicated source line once', () => {
    const deck = createLineDeck(quotes);
    expect(deck.next('draw')).toBe('even');
    expect(deck.next('draw')).toBeNull();
  });

  it('skips a line marked as said (the intro greeting)', () => {
    const deck = createLineDeck(quotes, () => 0);
    deck.mark('greet', 'hi');
    expect(deck.next('greet')).toBe('hello');
    expect(deck.next('greet')).toBeNull();
  });

  it('a rematch continues the deal: the first lines are the ones not heard last game', () => {
    const deck = createLineDeck(quotes, () => 0.3);
    const first = deck.next('check');
    deck.newGame();
    const second = deck.next('check');
    expect(second).not.toBe(first);
    expect(deck.next('check')).not.toBeNull();
    expect(deck.next('check')).toBe(first);
    expect(deck.next('check')).toBeNull();
  });

  it('answers a free-form line once a game', () => {
    const deck = createLineDeck(quotes);
    expect(deck.once('No deal.')).toBe(true);
    expect(deck.once('No deal.')).toBe(false);
    deck.newGame();
    expect(deck.once('No deal.')).toBe(true);
  });

  it('every challenger has no repeated line within a moment', () => {
    for (const bot of STORY_BOTS) {
      for (const [kind, lines] of Object.entries(bot.quotes)) {
        expect(new Set(lines).size, `${bot.id} ${kind}`).toBe(lines.length);
      }
    }
  });
});
