import { describe, expect, it } from 'vitest';
import { blunderFact, openingFact, outcomeFor, type RecentGame } from './outreachFacts';

describe('blunderFact', () => {
  it('picks the most repeated motif and counts the ones from a winning position', () => {
    const rows = [
      { motifs: ['missedFork'], eval_before: 400 },
      { motifs: ['missedFork', 'missedFork'], eval_before: 20 },
      { motifs: ['missedFork'], eval_before: 350 },
      { motifs: ['leftPieceHanging'], eval_before: 0 },
      { motifs: ['leftPieceHanging'], eval_before: 0 },
    ];
    expect(blunderFact(rows)).toEqual({ kind: 'motif', motif: 'missedFork', count: 3, whileWinning: 2 });
  });

  it('says nothing when no motif repeats enough, or the ids are unknown', () => {
    expect(blunderFact([{ motifs: ['missedFork'], eval_before: 0 }, { motifs: ['missedFork'], eval_before: 0 }])).toBeNull();
    expect(blunderFact(Array.from({ length: 5 }, () => ({ motifs: ['madeUp'], eval_before: 0 })))).toBeNull();
    expect(blunderFact([])).toBeNull();
  });
});

describe('openingFact', () => {
  const g = (opening: string, color: 'white' | 'black', outcome: RecentGame['outcome']): RecentGame => ({
    opening,
    color,
    outcome,
  });

  it('finds the opening and colour that cost the most games', () => {
    const games = [
      ...Array.from({ length: 7 }, () => g('Caro-Kann Defense', 'black', 'loss')),
      ...Array.from({ length: 3 }, () => g('Caro-Kann Defense', 'black', 'win')),
      ...Array.from({ length: 6 }, () => g('Italian Game', 'white', 'win')),
      // Same opening as White is its own group.
      ...Array.from({ length: 2 }, () => g('Caro-Kann Defense', 'white', 'loss')),
    ];
    expect(openingFact(games)).toEqual({
      kind: 'opening',
      opening: 'Caro-Kann Defense',
      color: 'black',
      lost: 7,
      played: 10,
    });
  });

  it('needs enough games and at least half of them lost', () => {
    expect(openingFact(Array.from({ length: 4 }, () => g('Sicilian Defense', 'black', 'loss')))).toBeNull();
    expect(
      openingFact([
        ...Array.from({ length: 3 }, () => g('Sicilian Defense', 'black', 'loss')),
        ...Array.from({ length: 4 }, () => g('Sicilian Defense', 'black', 'win')),
      ]),
    ).toBeNull();
    expect(openingFact([g('Sicilian Defense', null as never, 'loss')])).toBeNull();
  });
});

describe('outcomeFor', () => {
  it('reads Lichess PGN results by colour', () => {
    expect(outcomeFor('1-0', 'white')).toBe('win');
    expect(outcomeFor('1-0', 'black')).toBe('loss');
    expect(outcomeFor('0-1', 'black')).toBe('win');
    expect(outcomeFor('1/2-1/2', 'white')).toBe('draw');
    expect(outcomeFor('*', 'white')).toBeNull();
  });

  it("reads chess.com's per-side result codes", () => {
    expect(outcomeFor('win', 'black')).toBe('win');
    expect(outcomeFor('resigned', 'white')).toBe('loss');
    expect(outcomeFor('timeout', 'white')).toBe('loss');
    expect(outcomeFor('repetition', 'white')).toBe('draw');
    expect(outcomeFor('timevsinsufficient', 'black')).toBe('draw');
  });

  it('is unknown without a colour or result', () => {
    expect(outcomeFor('win', null)).toBeNull();
    expect(outcomeFor(null, 'white')).toBeNull();
  });
});
