import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { drillLines, findRepertoireExit, introLineTo, type LinePosition } from './openingLine';
import { buildRepertoireMap } from '../models/repertoire';
import { bookEpd } from './bookFormat';

function line(sans: string[]): LinePosition[] {
  const c = new Chess();
  const out: LinePosition[] = [];
  for (const san of sans) {
    const fen = c.fen();
    const side = c.turn() === 'w' ? 'white' : 'black';
    const m = c.move(san);
    out.push({ fen, uciMove: m.from + m.to + (m.promotion ?? ''), sanMove: m.san, sideToMove: side });
  }
  out.push({ fen: c.fen(), uciMove: null, sanMove: null, sideToMove: c.turn() === 'w' ? 'white' : 'black' });
  return out;
}

function fenAfter(sans: string[]): string {
  const c = new Chess();
  for (const s of sans) c.move(s);
  return c.fen();
}

describe('introLineTo', () => {
  it('replays up to the drill position', () => {
    const game = line(['e4', 'c5', 'Nf3', 'd6', 'd4']);
    const intro = introLineTo(game, fenAfter(['e4', 'c5', 'Nf3']));
    expect(intro?.fens).toHaveLength(4);
    expect(intro?.lastMoves[0]).toBeNull();
    expect(intro?.lastMoves[3]).toEqual(['g1', 'f3']);
  });

  it('finds the position through a transposition', () => {
    const game = line(['Nf3', 'c5', 'e4', 'd6']);
    const intro = introLineTo(game, fenAfter(['e4', 'c5', 'Nf3']));
    expect(intro?.fens).toHaveLength(4);
    expect(intro?.lastMoves[3]).toEqual(['e2', 'e4']);
  });

  it('returns null when the game never reaches it, or for the start position', () => {
    const game = line(['d4', 'd5']);
    expect(introLineTo(game, fenAfter(['e4']))).toBeNull();
    expect(introLineTo(game, new Chess().fen())).toBeNull();
    expect(introLineTo([], fenAfter(['e4']))).toBeNull();
  });
});

describe('drillLines', () => {
  it('lists the moves to the position, then the game after it', () => {
    const game = line(['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3', 'h6', 'Bd3', 'Bxd3', 'Qxd3', 'e6']);
    const lines = drillLines(game, fenAfter(['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3']), 4);
    expect(lines?.opening.map((m) => m.label)).toEqual(['1.e4', '1…c6', '2.d4', '2…d5', '3.e5', '3…Bf5', '4.Nf3']);
    expect(lines?.opening[6].fen).toBe(fenAfter(['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3']));
    expect(lines?.opening[0].lastMove).toEqual(['e2', 'e4']);
    expect(lines?.game.map((m) => m.label)).toEqual(['4…h6', '5.Bd3', '5…Bxd3', '6.Qxd3']);
  });

  it('stops at the end of the game, and is null when the game never reaches it', () => {
    const game = line(['e4', 'e5', 'Nf3']);
    expect(drillLines(game, fenAfter(['e4', 'e5']))?.game.map((m) => m.label)).toEqual(['2.Nf3']);
    expect(drillLines(game, fenAfter(['d4']))).toBeNull();
  });
});

describe('findRepertoireExit', () => {
  const rep = (color: 'white' | 'black', before: string[], san: string) => {
    const c = new Chess(fenAfter(before));
    const fen = c.fen();
    const m = c.move(san);
    return { id: san, color, epd: bookEpd(fen), uci: m.from + m.to, san: m.san, createdAt: new Date(0) };
  };

  it('flags the first move that differs from the repertoire', () => {
    const map = buildRepertoireMap([rep('black', ['e4'], 'c5'), rep('black', ['e4', 'c5', 'Nf3'], 'd6')]);
    const exit = findRepertoireExit(line(['e4', 'c5', 'Nf3', 'Nc6', 'd4']), 'black', map);
    expect(exit?.ply).toBe(3);
    expect(exit?.playedSan).toBe('Nc6');
    expect(exit?.expected.san).toBe('d6');
  });

  it('ignores the other colour and games that follow the repertoire', () => {
    const map = buildRepertoireMap([rep('white', [], 'e4')]);
    expect(findRepertoireExit(line(['e4', 'e5']), 'white', map)).toBeNull();
    expect(findRepertoireExit(line(['d4', 'd5']), 'black', map)).toBeNull();
    expect(findRepertoireExit(line(['d4', 'd5']), 'white', map)?.playedSan).toBe('d4');
  });
});
