import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PRACTICE_POSITIONS } from '../services/practiceEndgames';
import { easiestFirst, groupByTheme, NAMED_THEMES, THEME_TYPE, themeFor, themeLessonSlug } from './endgameThemes';
import { classifyEndgameType } from '../chess/endgameType';

const theme = (startFen: string, userColor: 'white' | 'black', deservedResult: 'win' | 'draw' = 'win') =>
  themeFor({ startFen, userColor, deservedResult });

describe('themeFor', () => {
  it('puts a game under the ending that explains it', () => {
    // The bridge: pawn one step away, own king in front, the other cut off.
    expect(theme('1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1', 'white')).toBe('lucena');
    expect(theme('1K6/1P1k4/8/8/8/8/r7/2R5 w - - 0 1', 'white')).toBe('lucena');
    // Any other rook ending is just a rook ending.
    expect(theme('8/5pk1/6p1/1P6/8/6P1/r4PK1/1R6 w - - 0 40', 'white')).toBe('rook');
    expect(theme('8/5pk1/6p1/1P6/8/6P1/r4PK1/1R6 w - - 0 40', 'black', 'draw')).toBe('rook');
    expect(theme('8/8/8/4k3/4p3/R7/4K3/r7 w - - 0 40', 'white', 'draw')).toBe('philidor');
    expect(theme('8/8/8/4k3/7p/R7/4K3/r7 w - - 0 40', 'white', 'draw')).toBe('vancura');
    expect(theme('8/8/4k3/P7/8/5pp1/5P2/6K1 w - - 0 40', 'white')).toBe('outsidePawn');
    expect(theme('8/8/4k3/8/3PK3/8/8/8 w - - 0 40', 'white')).toBe('kingLeads');
    expect(theme('8/8/4k3/8/3PK3/8/8/8 w - - 0 40', 'black', 'draw')).toBe('kingInFront');
    expect(theme('8/8/4k3/4p3/3PP3/4K3/8/8 w - - 0 40', 'white')).toBe('pawn');
    expect(theme('3q4/5pk1/8/8/8/8/5PK1/3Q4 w - - 0 40', 'white')).toBe('queen');
    expect(theme('8/5p2/4kb2/8/8/3BK3/5PP1/8 w - - 0 40', 'white')).toBe('oppositeBishops');
    expect(theme('8/5p2/4kn2/8/8/3BK3/5PP1/8 w - - 0 40', 'white')).toBe('minor');
    expect(theme('8/5p2/4kn2/8/8/3RK3/5PP1/8 w - - 0 40', 'white')).toBe('rook-minor');
    expect(theme('8/8/4k3/8/8/3RK3/8/8 w - - 0 40', 'white')).toBe('rookMate');
    expect(theme('3qr3/5pk1/8/8/8/8/5PK1/3QR3 w - - 0 40', 'white')).toBe('mixed');
  });

  it('every named position is its own theme', () => {
    for (const p of PRACTICE_POSITIONS.filter((x) => x.name && x.name !== 'backRank')) {
      expect([p.name, theme(p.fen, p.color as 'white' | 'black', p.target as 'win' | 'draw')]).toEqual([p.name, p.name]);
    }
  });

  it('every named theme has its position, its type and its built lesson', () => {
    for (const name of NAMED_THEMES) {
      const p = PRACTICE_POSITIONS.find((x) => x.name === name);
      expect(p, name).toBeTruthy();
      expect(classifyEndgameType(p!.fen), name).toBe(THEME_TYPE[name]);
      expect(existsSync(`src/generated/endgame-lessons/${themeLessonSlug(name)}.json`), name).toBe(true);
    }
  });
});

describe('groupByTheme', () => {
  const ROOK = '8/5pk1/6p1/1P6/8/6P1/r4PK1/1R6 w - - 0 1';
  const own = (startFen: string, verifyEvalCp: number) => ({ startFen, verifyEvalCp, userColor: 'white' as const, deservedResult: 'win' as const });
  it('lists the endings your games got away in first, the biggest advantage on top', () => {
    const games = [own(ROOK, 320), own('8/8/4k3/4p3/3PP3/4K3/8/8 w - - 0 1', 450), own(ROOK, 400)];
    const practice = PRACTICE_POSITIONS.map((p) => ({
      startFen: p.fen,
      userColor: p.color as 'white' | 'black',
      deservedResult: p.target as 'win' | 'draw',
      practice: { name: p.name ?? null },
    }));
    const out = groupByTheme<(typeof practice)[number] | (typeof games)[number]>(games, practice as never);
    expect(out.slice(0, 2).map((e) => [e.theme, e.own.length])).toEqual([['pawn', 1], ['rook', 2]]);
    expect((out[1].own[0] as (typeof games)[number]).verifyEvalCp).toBe(400);
    expect(out.flatMap((e) => e.own)).toHaveLength(3);
    expect(out.flatMap((e) => e.practice)).toHaveLength(PRACTICE_POSITIONS.length);
    expect(out.find((e) => e.theme === 'lucena')!.practice).toHaveLength(1);
  });
  it('puts the fewest pieces first between two that are both decided', () => {
    const big = own('8/5pk1/6p1/1P6/8/6P1/r4PK1/1R6 w - - 0 1', 1500);
    const small = own('8/5pk1/8/8/8/8/r4PK1/1R6 w - - 0 1', 1200);
    expect([big, small].sort(easiestFirst)[0]).toBe(small);
  });
});
