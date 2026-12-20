import { classifyEndgameType, isOppositeColoredBishops, type EndgameType } from '../chess/endgameType';
import { pieceCounts, totalPieces } from '../chess/material';
import { startCp } from '../models/endgameScenario';
import { pieceCount } from './endgamesIntro';

/**
 * The /endgames page (2026-12-19): one entry per ending to know, with the
 * short lesson that explains it, positions to practice and the player's own
 * games where that kind of ending got away. Every endgame belongs to exactly
 * one theme, so nothing is listed twice.
 *
 * A named theme ("Lucena position") has a lesson in `content/endgames/` and a
 * practice position of the same name (services/practiceEndgames.ts). The type
 * themes at the end catch the endings no named one covers.
 */
export const NAMED_THEMES = [
  'lucena',
  'philidor',
  'vancura',
  'backRank',
  'kingLeads',
  'outsidePawn',
  'kingInFront',
  'cornerKing',
  'queenVsPawn',
  'oppositeBishops',
  'rookVsBishop',
  'queenMate',
  'rookMate',
  'twoBishops',
] as const;
export type NamedTheme = (typeof NAMED_THEMES)[number];
/** The catch-alls: "Rook endgames", for the ones no named ending covers. */
export type EndgameTheme = NamedTheme | EndgameType;

export const ENDGAME_THEMES: readonly EndgameTheme[] = [...NAMED_THEMES, 'rook', 'pawn', 'queen', 'minor', 'rook-minor', 'queen-minor', 'mixed'];

export function isNamedTheme(theme: string): theme is NamedTheme {
  return (NAMED_THEMES as readonly string[]).includes(theme);
}

export function parseTheme(value: string | null | undefined): EndgameTheme | null {
  return ENDGAME_THEMES.find((t) => t === value) ?? null;
}

/** The kind of endgame a theme is about. */
export const THEME_TYPE: Record<EndgameTheme, EndgameType> = {
  lucena: 'rook',
  philidor: 'rook',
  vancura: 'rook',
  backRank: 'rook',
  kingLeads: 'pawn',
  outsidePawn: 'pawn',
  kingInFront: 'pawn',
  cornerKing: 'pawn',
  queenVsPawn: 'queen',
  oppositeBishops: 'minor',
  rookVsBishop: 'rook-minor',
  queenMate: 'queen',
  rookMate: 'rook',
  twoBishops: 'minor',
  rook: 'rook',
  pawn: 'pawn',
  queen: 'queen',
  minor: 'minor',
  'rook-minor': 'rook-minor',
  'queen-minor': 'queen-minor',
  mixed: 'mixed',
};

/** The lesson's file in src/generated/endgame-lessons/, or null. */
export function themeLessonSlug(theme: EndgameTheme): string | null {
  return isNamedTheme(theme) ? `endgame-${theme.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}` : null;
}

interface Pawn {
  file: number;
  /** Ranks still to go before it queens. */
  toGo: number;
}

function pawns(fen: string): { white: Pawn[]; black: Pawn[] } {
  const out = { white: [] as Pawn[], black: [] as Pawn[] };
  (fen.split(' ')[0] ?? '').split('/').forEach((row, i) => {
    const rank = 8 - i;
    let file = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') {
        file += Number(ch);
        continue;
      }
      if (ch === 'P') out.white.push({ file, toGo: 8 - rank });
      if (ch === 'p') out.black.push({ file, toGo: rank - 1 });
      file += 1;
    }
  });
  return out;
}

/** A passed pawn at least three files from every other pawn: the far bait. */
function hasOutsidePasser(fen: string, color: 'white' | 'black'): boolean {
  const p = pawns(fen);
  const own = p[color];
  const all = [...p.white, ...p.black];
  return all.length >= 3 && own.some((x) => all.every((y) => y === x || Math.abs(y.file - x.file) >= 3));
}

function kingSquare(fen: string, color: 'white' | 'black'): { file: number; rank: number } {
  const rows = (fen.split(' ')[0] ?? '').split('/');
  for (let i = 0; i < rows.length; i++) {
    let file = 0;
    for (const ch of rows[i]) {
      if (ch === (color === 'white' ? 'K' : 'k')) return { file, rank: 8 - i };
      file += ch >= '1' && ch <= '8' ? Number(ch) : 1;
    }
  }
  return { file: 0, rank: 0 };
}

const isRookPawn = (p: Pawn) => p.file === 0 || p.file === 7;

/**
 * Rook and one pawn against a rook, the pawn a step or two from queening with
 * its own king in front of it and the other king cut off: a bridge wins it.
 */
function isLucena(fen: string, color: 'white' | 'black'): boolean {
  const mine = pawns(fen)[color];
  if (mine.length !== 1 || isRookPawn(mine[0]) || mine[0].toGo > 2) return false;
  const toGo = (rank: number) => (color === 'white' ? 8 - rank : rank - 1);
  const king = kingSquare(fen, color);
  const other = kingSquare(fen, color === 'white' ? 'black' : 'white');
  return (
    Math.abs(king.file - mine[0].file) <= 1 && toGo(king.rank) < mine[0].toGo && Math.abs(other.file - mine[0].file) >= 2
  );
}

/**
 * The theme an ending belongs to, from its material, pawns and goal. A named
 * ending takes only positions that really are it (2026-12-20); every other
 * one goes under its kind ("Rook endgames").
 */
export function themeFor(s: { startFen: string; userColor: 'white' | 'black'; deservedResult: 'win' | 'draw' }): EndgameTheme {
  const { startFen: fen, userColor: color } = s;
  const win = s.deservedResult === 'win';
  const counts = pieceCounts(fen);
  const mine = counts[color];
  const theirs = counts[color === 'white' ? 'black' : 'white'];
  const theirPawns = pawns(fen)[color === 'white' ? 'black' : 'white'];
  // Only a king left on the other side: which mate it takes.
  if (win && totalPieces(theirs) === 0 && mine.p === 0) {
    if (mine.q > 0) return 'queenMate';
    if (mine.r > 0) return 'rookMate';
    if (mine.b >= 2) return 'twoBishops';
  }
  // One pawn left on the board, and it's theirs.
  const holdsOnePawn = !win && mine.p === 0 && theirPawns.length === 1;
  const type = classifyEndgameType(fen);
  switch (type) {
    case 'rook':
      if (mine.r !== 1 || theirs.r !== 1) return type;
      if (win) return theirs.p === 0 && isLucena(fen, color) ? 'lucena' : type;
      if (!holdsOnePawn) return type;
      return isRookPawn(theirPawns[0]) ? 'vancura' : 'philidor';
    case 'pawn':
      if (win) {
        if (hasOutsidePasser(fen, color)) return 'outsidePawn';
        return mine.p === 1 && theirs.p === 0 ? 'kingLeads' : type;
      }
      if (!holdsOnePawn) return type;
      return isRookPawn(theirPawns[0]) ? 'cornerKing' : 'kingInFront';
    case 'queen':
      return win && mine.q === 1 && theirs.q === 0 && theirs.p === 1 && mine.p === 0 ? 'queenVsPawn' : type;
    case 'minor':
      return isOppositeColoredBishops(fen) ? 'oppositeBishops' : type;
    case 'rook-minor':
      return !win && mine.b === 1 && mine.n === 0 && mine.r === 0 && mine.p === 0 && theirs.r === 1 && totalPieces(theirs) === 1
        ? 'rookVsBishop'
        : type;
    default:
      return type;
  }
}

/** Every decided position is as easy as the next: above this the eval says no more. */
const DECIDED_CP = 1000;

/** The biggest advantage first, then the fewest pieces: where an ending is easiest to start. */
export function easiestFirst(a: Item, z: Item): number {
  const cp = (s: Item) => Math.min(DECIDED_CP, startCp(s) ?? 0);
  return cp(z) - cp(a) || pieceCount(a.startFen) - pieceCount(z.startFen);
}

export interface ThemeEntry<T> {
  theme: EndgameTheme;
  /** From the player's games, the ones given. */
  own: T[];
  /** The named position first, then more of the same. */
  practice: T[];
}

type Item = {
  startFen: string;
  userColor: 'white' | 'black';
  deservedResult: 'win' | 'draw';
  practice?: { name: string | null } | undefined;
  verifyEvalCp?: number | null;
  startEvalCp?: number | null;
};

/**
 * Every theme with something in it: the ones the player's own games come from
 * first, the biggest advantage on top (`easiestFirst`, also the order inside
 * one), then the rest in teaching order.
 */
export function groupByTheme<T extends Item>(own: readonly T[], practice: readonly T[]): ThemeEntry<T>[] {
  const map = new Map<EndgameTheme, ThemeEntry<T>>(ENDGAME_THEMES.map((theme) => [theme, { theme, own: [], practice: [] }]));
  for (const s of own) map.get(themeFor(s))!.own.push(s);
  for (const s of practice) {
    const name = s.practice?.name;
    if (name && isNamedTheme(name)) map.get(name)!.practice.unshift(s);
    else map.get(themeFor(s))!.practice.push(s);
  }
  return [...map.values()]
    .filter((e) => e.own.length > 0 || e.practice.length > 0)
    .map((e) => ({ ...e, own: [...e.own].sort(easiestFirst) }))
    .sort((a, b) => (a.own.length && b.own.length ? easiestFirst(a.own[0], b.own[0]) : b.own.length - a.own.length));
}
