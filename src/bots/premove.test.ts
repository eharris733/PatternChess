import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { applyPremove } from './premove';

describe('applyPremove', () => {
  it('plays a premove that is legal after the bot replies', () => {
    const c = new Chess();
    c.move('e4');
    c.move('e5');
    const m = applyPremove(c, { from: 'g1', to: 'f3' }, 'white');
    expect(m?.san).toBe('Nf3');
    expect(c.history()).toEqual(['e4', 'e5', 'Nf3']);
  });

  it('drops a premove the reply made illegal and leaves the position alone', () => {
    const c = new Chess();
    c.move('e4');
    c.move('e5'); // blocks e4-e5
    const fen = c.fen();
    expect(applyPremove(c, { from: 'e4', to: 'e5' }, 'white')).toBeNull();
    expect(c.fen()).toBe(fen);
  });

  it('drops a premove from a square whose piece was captured', () => {
    const c = new Chess('rnbqkbnr/pppp1ppp/8/4p3/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 2');
    c.move('exd4');
    expect(applyPremove(c, { from: 'd4', to: 'd5' }, 'white')).toBeNull();
  });

  it('promotes a premoved pawn to a queen', () => {
    const c = new Chess('8/4P3/8/8/8/8/k7/4K3 b - - 0 1');
    c.move('Ka3');
    const m = applyPremove(c, { from: 'e7', to: 'e8' }, 'white');
    expect(m?.promotion).toBe('q');
    expect(c.get('e8')).toEqual({ type: 'q', color: 'w' });
  });

  it("never plays when it isn't the player's turn", () => {
    const c = new Chess();
    c.move('e4');
    expect(applyPremove(c, { from: 'd2', to: 'd4' }, 'white')).toBeNull();
    expect(c.history()).toEqual(['e4']);
  });
});
