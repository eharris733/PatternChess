import { describe, expect, it } from 'vitest';
import { endgameOfFens, endgameOfPgn } from './endgameOfGame';

const fen = (board: string) => `${board} w - - 0 40`;
const rook = fen('8/5pk1/6p1/8/8/6P1/r4PK1/1R6');
const rookUp = fen('8/5pk1/6p1/1P6/8/6P1/r4PK1/1R6');
const middle = fen('r2q1rk1/ppp2ppp/2n5/8/8/2N5/PPP2PPP/R2Q1RK1');

describe('endgameOfFens', () => {
  it('names the first ending that lasts, from the player side', () => {
    expect(endgameOfFens([middle, ...Array(6).fill(rook)], 'white')).toBe('rook:level');
    expect(endgameOfFens([middle, ...Array(6).fill(rookUp)], 'white')).toBe('rook:ahead');
    expect(endgameOfFens([middle, ...Array(6).fill(rookUp)], 'black')).toBe('rook:behind');
  });
  it('is none while pieces are left or the ending is over at once', () => {
    expect(endgameOfFens(Array(10).fill(middle), 'white')).toBe('none');
    expect(endgameOfFens([middle, rook, rook], 'white')).toBe('none');
  });
});

describe('endgameOfPgn', () => {
  it('waits for the side and survives a bad PGN', () => {
    expect(endgameOfPgn('1. e4 e5', null)).toBeNull();
    expect(endgameOfPgn('1. e4 e5 *', 'white')).toBe('none');
    expect(endgameOfPgn('garbage (', 'white')).toBe('none');
  });
});
