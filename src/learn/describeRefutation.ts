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
const NAME: Record<PieceLetter, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen' };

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

/** "Black wins the queen." and the like; null when there's nothing plain to say. */
export function describeRefutation(f: RefutationFacts): string | null {
  const learner = side(f.fenBefore);
  const opponent = learner === 'white' ? 'black' : 'white';
  const opp = sideName(opponent);

  // The line itself ends the game.
  const last = f.line.at(-1)?.fen ?? f.wrong.fen;
  const end = new Chess(last);
  if (end.isCheckmate()) return side(last) === learner ? `${opp} mates.` : null;
  if (new Chess(f.wrong.fen).isStalemate()) return "That's stalemate: the win is gone.";

  if (f.evalAfter != null && f.evalAfter >= MATE_CP_THRESHOLD) {
    const n = 10000 - f.evalAfter;
    return `${opp} has ${mateInPhrase(Number.isInteger(n) && n >= 1 ? n : null)}.`;
  }
  if (f.evalBefore != null && f.evalBefore >= MATE_CP_THRESHOLD && (f.evalAfter == null || f.evalAfter > -MATE_CP_THRESHOLD)) {
    const n = 10000 - f.evalBefore;
    return `You had ${mateInPhrase(Number.isInteger(n) && n >= 1 ? n : null)}.`;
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
    if (theirs(b).q > theirs(a).q && theirs(b).p < theirs(a).p) return `${opp} gets a new queen.`;
    // The biggest piece the learner lost that the opponent didn't give back.
    const lost = (k: PieceLetter) => mine(a)[k] - mine(b)[k] - (theirs(a)[k] - theirs(b)[k]);
    const minor = lost('n') + lost('b');
    if (lost('q') > 0) return `${opp} wins the queen.`;
    if (lost('r') > 0) return `${opp} wins a rook.`;
    if (minor > 0) {
      const k: PieceLetter = lost('n') > 0 ? 'n' : 'b';
      return `${opp} wins a ${NAME[k]}.`;
    }
    if (net >= 3) return `${opp} wins material.`;
    return net >= 2 ? `${opp} wins two pawns.` : `${opp} wins a pawn.`;
  }

  if (f.evalBefore != null && f.evalAfter != null) {
    const lost = winningChancesLost(f.evalBefore, f.evalAfter);
    if (lost >= 5) return `That gives away ${Math.round(lost)}% of your winning chances.`;
  }
  return null;
}
