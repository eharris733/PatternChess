import { Chess } from 'chess.js';
import { MATE_CP_THRESHOLD, mateInPhrase } from '../chess/formatEval';
import { pieceCounts, type PieceCounts, type PieceLetter } from '../chess/material';
import { winningChancesLost } from '../chess/winningChances';

/**
 * One plain sentence on why a lesson move was wrong, from the engine's line
 * after it: "Black has mate in 2.", "Black wins the queen.", "You had mate in
 * 1." Shown under the engine line in the lesson player, labelled "Engine", so
 * it never reads as the creator's words. Pure.
 */

export interface LineMove {
  san: string;
  uci: string;
  /** Position after the move. */
  fen: string;
}

/** Plays `uciList` from `fen`, stopping at the first illegal move. */
export function lineFromUci(fen: string, uciList: string[]): LineMove[] {
  const c = new Chess(fen);
  const out: LineMove[] = [];
  for (const uci of uciList) {
    try {
      const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      out.push({ san: m.san, uci, fen: c.fen() });
    } catch {
      break;
    }
  }
  return out;
}

const VALUE: Record<PieceLetter, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };

function side(fen: string): 'white' | 'black' {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

function sideName(s: 'white' | 'black'): string {
  return s === 'white' ? 'White' : 'Black';
}

function value(c: PieceCounts): number {
  return (Object.keys(VALUE) as PieceLetter[]).reduce((n, k) => n + c[k] * VALUE[k], 0);
}

export interface RefutationFacts {
  /** Position the learner moved from. */
  fenBefore: string;
  /** The learner's wrong move, then the reply line. */
  wrong: LineMove;
  line: LineMove[];
  /** Engine score of `fenBefore` for the learner (side to move), if known. */
  evalBefore?: number | null;
  /** Engine score after the wrong move, for the opponent (side to move), if known. */
  evalAfter?: number | null;
}

/** What the line after a wrong move does, as data (translated by the caller; describeRefutation says it in English). */
export type RefutationFact =
  | { kind: 'mates'; by: 'white' | 'black' }
  | { kind: 'stalemate' }
  | { kind: 'mateIn'; by: 'white' | 'black'; n: number | null }
  | { kind: 'hadMate'; n: number | null }
  | { kind: 'promotes'; by: 'white' | 'black' }
  | { kind: 'wins'; by: 'white' | 'black'; what: 'queen' | 'rook' | 'knight' | 'bishop' | 'material' | 'twoPawns' | 'pawn' }
  | { kind: 'chances'; pct: number };

/** The fact behind describeRefutation; null when there's nothing plain to say. */
export function refutationFact(f: RefutationFacts): RefutationFact | null {
  const learner = side(f.fenBefore);
  const opponent = learner === 'white' ? 'black' : 'white';

  // The line itself ends the game.
  const last = f.line.at(-1)?.fen ?? f.wrong.fen;
  const end = new Chess(last);
  if (end.isCheckmate()) return side(last) === learner ? { kind: 'mates', by: opponent } : null;
  if (new Chess(f.wrong.fen).isStalemate()) return { kind: 'stalemate' };

  if (f.evalAfter != null && f.evalAfter >= MATE_CP_THRESHOLD) {
    const n = 10000 - f.evalAfter;
    return { kind: 'mateIn', by: opponent, n: Number.isInteger(n) && n >= 1 ? n : null };
  }
  if (f.evalBefore != null && f.evalBefore >= MATE_CP_THRESHOLD && (f.evalAfter == null || f.evalAfter > -MATE_CP_THRESHOLD)) {
    const n = 10000 - f.evalBefore;
    return { kind: 'hadMate', n: Number.isInteger(n) && n >= 1 ? n : null };
  }

  // Material at the end of the line, cut so the learner's recapture is in.
  const replies = f.line.length % 2 === 0 ? f.line : f.line.slice(0, -1);
  const endFen = replies.at(-1)?.fen ?? f.wrong.fen;
  const a = pieceCounts(f.fenBefore);
  const b = pieceCounts(endFen);
  const mine = (x: typeof a) => (learner === 'white' ? x.white : x.black);
  const theirs = (x: typeof a) => (learner === 'white' ? x.black : x.white);
  const net = value(mine(a)) - value(theirs(a)) - (value(mine(b)) - value(theirs(b)));
  if (net >= 1) {
    if (theirs(b).q > theirs(a).q && theirs(b).p < theirs(a).p) return { kind: 'promotes', by: opponent };
    // The biggest piece the learner lost that the opponent didn't give back.
    const lost = (k: PieceLetter) => mine(a)[k] - mine(b)[k] - (theirs(a)[k] - theirs(b)[k]);
    const minor = lost('n') + lost('b');
    if (lost('q') > 0) return { kind: 'wins', by: opponent, what: 'queen' };
    if (lost('r') > 0) return { kind: 'wins', by: opponent, what: 'rook' };
    if (minor > 0) return { kind: 'wins', by: opponent, what: lost('n') > 0 ? 'knight' : 'bishop' };
    if (net >= 3) return { kind: 'wins', by: opponent, what: 'material' };
    return { kind: 'wins', by: opponent, what: net >= 2 ? 'twoPawns' : 'pawn' };
  }

  if (f.evalBefore != null && f.evalAfter != null) {
    const lost = winningChancesLost(f.evalBefore, f.evalAfter);
    if (lost >= 5) return { kind: 'chances', pct: Math.round(lost) };
  }
  return null;
}

/**
 * What the right line wins for the side to move at `fenBefore` (the drill's
 * answer, "It wins the queen."): mate, a new queen or the material at the end
 * of `line`, cut after the opponent's reply so a recapture is counted. Null
 * when it wins nothing plain (a positional answer).
 */
export function answerFact(fenBefore: string, line: LineMove[]): RefutationFact | null {
  if (line.length === 0) return null;
  const learner = side(fenBefore);
  const last = line.at(-1)!.fen;
  if (new Chess(last).isCheckmate()) return side(last) !== learner ? { kind: 'mates', by: learner } : null;
  const cut = line.length % 2 === 0 ? line : line.length > 1 ? line.slice(0, -1) : line;
  const endFen = cut.at(-1)!.fen;
  const a = pieceCounts(fenBefore);
  const b = pieceCounts(endFen);
  const mine = (x: typeof a) => (learner === 'white' ? x.white : x.black);
  const theirs = (x: typeof a) => (learner === 'white' ? x.black : x.white);
  const net = value(mine(b)) - value(theirs(b)) - (value(mine(a)) - value(theirs(a)));
  if (net < 1) return null;
  if (mine(b).q > mine(a).q && mine(b).p < mine(a).p) return { kind: 'promotes', by: learner };
  const won = (k: PieceLetter) => theirs(a)[k] - theirs(b)[k] - (mine(a)[k] - mine(b)[k]);
  if (won('q') > 0) return { kind: 'wins', by: learner, what: 'queen' };
  if (won('r') > 0) return { kind: 'wins', by: learner, what: 'rook' };
  if (won('n') + won('b') > 0) return { kind: 'wins', by: learner, what: won('n') > 0 ? 'knight' : 'bishop' };
  if (net >= 3) return { kind: 'wins', by: learner, what: 'material' };
  return { kind: 'wins', by: learner, what: net >= 2 ? 'twoPawns' : 'pawn' };
}

/** "Black wins the queen." and the like; null when there's nothing plain to say. */
export function describeRefutation(f: RefutationFacts): string | null {
  const fact = refutationFact(f);
  if (!fact) return null;
  switch (fact.kind) {
    case 'mates':
      return `${sideName(fact.by)} mates.`;
    case 'stalemate':
      return "That's stalemate: the win is gone.";
    case 'mateIn':
      return `${sideName(fact.by)} has ${mateInPhrase(fact.n)}.`;
    case 'hadMate':
      return `You had ${mateInPhrase(fact.n)}.`;
    case 'promotes':
      return `${sideName(fact.by)} gets a new queen.`;
    case 'wins': {
      const who = sideName(fact.by);
      if (fact.what === 'queen') return `${who} wins the queen.`;
      if (fact.what === 'material') return `${who} wins material.`;
      if (fact.what === 'twoPawns') return `${who} wins two pawns.`;
      return `${who} wins a ${fact.what}.`;
    }
    case 'chances':
      return `That gives away ${fact.pct}% of your winning chances.`;
  }
}
