import type { BrillianceInsert } from '../models/brilliance';
import { extractHeaders, parseGame, type ParsedPosition } from '../services/pgnParserService';
import { analysisPly, brillianceRow, type PositionScore } from './brilliancies';
import { BRILLIANT_MAX_WIN_BEFORE, BRILLIANT_MIN_SACRIFICE, isBrilliant, materialSacrificed, SKIP_OPENING_PLIES } from './reviewLogic';
import { winPercent } from '../chess/winningChances';

/**
 * Brilliant-move backfill for games analyzed before sync analysis looked for
 * them (2026-12-09). Re-running the whole depth-12 pass would cost a full
 * game analysis each; instead the engine only sees the positions that could
 * be Brilliant at all.
 *
 * Sync analysis has no second-best search, so its Brilliant needs a sacrifice
 * of at least BRILLIANT_MIN_SACRIFICE pawns (the one-pawn "only move" case
 * needs isGreat, which needs that search). That check is pure, so the
 * player's own moves are filtered on it first, and only those positions
 * (before and after the move) are evaluated. Same evals in, same rows out as
 * findAnalysisBrilliancies.
 */

/** The side sync analysis would scan: a header match on the username, else the stored colour (analyzePgn's rule). */
export function backfillPlayerSide(
  pgn: string,
  username: string | null,
  userColor: 'white' | 'black' | null,
): 'white' | 'black' | null {
  const headers = extractHeaders(pgn);
  const lower = username?.toLowerCase();
  if (lower && headers.White?.toLowerCase() === lower) return 'white';
  if (lower && headers.Black?.toLowerCase() === lower) return 'black';
  return userColor ?? null;
}

/** Plies (position indexes) of the player's moves that give up enough material to be Brilliant. No engine. */
export function brilliancyCandidatePlies(positions: readonly ParsedPosition[], playerSide: 'white' | 'black' | null): number[] {
  if (!playerSide) return [];
  const out: number[] = [];
  for (let i = SKIP_OPENING_PLIES; i < positions.length - 1; i++) {
    const pos = positions[i];
    if (!pos.uciMove || !pos.sanMove || pos.sideToMove !== playerSide) continue;
    if (materialSacrificed(pos.fen, pos.uciMove) >= BRILLIANT_MIN_SACRIFICE) out.push(i);
  }
  return out;
}

/** One position's engine view, side to move (depth 12 like sync analysis). */
export type PositionEvaluator = (fen: string) => Promise<PositionScore>;

/**
 * Brilliant moves of the player's in one game, evaluating only the candidate
 * positions. `shouldStop` is checked between searches so a backfill yields
 * quickly; a stopped scan returns null (the game stays unscanned).
 */
export async function scanGameForBrilliancies(
  gameId: string,
  positions: readonly ParsedPosition[],
  playerSide: 'white' | 'black' | null,
  evaluate: PositionEvaluator,
  shouldStop: () => boolean = () => false,
): Promise<BrillianceInsert[] | null> {
  const cache = new Map<number, PositionScore>();
  const evalAt = async (i: number) => {
    const hit = cache.get(i);
    if (hit) return hit;
    const ev = await evaluate(positions[i].fen);
    cache.set(i, ev);
    return ev;
  };
  const out: BrillianceInsert[] = [];
  for (const i of brilliancyCandidatePlies(positions, playerSide)) {
    if (shouldStop()) return null;
    const before = await evalAt(i);
    // Already winning: never Brilliant, whatever comes after (skips a search).
    if (winPercent(before.scoreCp) >= BRILLIANT_MAX_WIN_BEFORE) continue;
    if (shouldStop()) return null;
    const after = await evalAt(i + 1);
    const p = analysisPly(positions, i, before, after);
    if (p && isBrilliant(p)) out.push(brillianceRow(gameId, p, 'brilliant', 'analysis'));
  }
  return out;
}

/** Parse + scan one stored game. */
export function scanStoredGame(
  game: { id: string; pgn: string; username: string | null; userColor: 'white' | 'black' | null },
  evaluate: PositionEvaluator,
  shouldStop?: () => boolean,
): Promise<BrillianceInsert[] | null> {
  const positions = parseGame(game.pgn);
  return scanGameForBrilliancies(game.id, positions, backfillPlayerSide(game.pgn, game.username, game.userColor), evaluate, shouldStop);
}
