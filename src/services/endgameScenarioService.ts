import { Blunder } from '../models/blunder';
import { GameRecord, resolveOutcome } from '../models/gameRecord';
import {
  EndgameScenario,
  EndgameScenarioWithSeverity,
  TRAINABLE_MIN_START_CP,
} from '../models/endgameScenario';
import { roundedChancesLost } from '../chess/winningChances';
import { supabaseService } from './supabaseService';

export interface ScenarioCandidate {
  gameId: string;
  blunderId: string;
  startFen: string;
  userColor: 'white' | 'black';
  deservedResult: 'win' | 'draw';
  actualResult: 'loss' | 'draw';
}

/** From this eval (cp, user's side) a position deserved the win. */
export const DESERVED_WIN_CP = 300;

/**
 * Cross the user's endgame-phase analysis blunders with game results to find
 * dropped points — no engine work, existing data only:
 *
 * - dropped win:  a blunder made at +3.00 or better in a game that ended in a
 *   loss or draw
 * - dropped draw: a blunder made between +1.00 and +3.00 in a game that ended
 *   in a loss (the half point was there; a draw from there missed nothing sure)
 *
 * - level and lost (2026-12-20): a blunder made within a pawn of level in a
 *   game that ended in a loss, when the game has none of the above
 *
 * One scenario per game — the FIRST qualifying blunder in move order, since
 * that's where the deserved result was still on the board. `eval_before` is
 * from the user's perspective (analysis only records the user's moves).
 */
function deservedOf(evalBefore: number, outcome: 'loss' | 'draw'): 'win' | 'draw' | null {
  if (evalBefore >= DESERVED_WIN_CP) return 'win';
  return evalBefore > TRAINABLE_MIN_START_CP && outcome === 'loss' ? 'draw' : null;
}

/** The game fields scenario derivation reads. */
export type ScenarioGame = Pick<GameRecord, 'id' | 'platform' | 'result' | 'userColor'>;

export function deriveScenarioCandidates(
  games: ScenarioGame[],
  endgameBlunders: Blunder[],
): ScenarioCandidate[] {
  const byGame = new Map<string, Blunder[]>();
  for (const b of endgameBlunders) {
    if (!b.gameId) continue;
    const list = byGame.get(b.gameId);
    if (list) list.push(b);
    else byGame.set(b.gameId, [b]);
  }

  const out: ScenarioCandidate[] = [];
  for (const game of games) {
    if (!game.userColor) continue;
    const outcome = resolveOutcome(game.platform, game.result, game.userColor);
    if (outcome !== 'loss' && outcome !== 'draw') continue;
    const blunders = byGame.get(game.id);
    if (!blunders) continue;

    const inOrder = [...blunders].sort((a, z) => a.moveNumber - z.moveNumber);
    const level = inOrder.find((b) => outcome === 'loss' && Math.abs(b.evalBefore) <= TRAINABLE_MIN_START_CP);
    const better = inOrder.find((b) => deservedOf(b.evalBefore, outcome));
    const b = better ?? level;
    if (!b) continue;
    out.push({
      gameId: game.id,
      blunderId: b.id,
      startFen: b.fen,
      userColor: game.userColor,
      deservedResult: deservedOf(b.evalBefore, outcome) ?? 'draw',
      actualResult: outcome,
    });
  }
  return out;
}

/** Winning chances lost (percent) by a blunder, preferring the stored swing. */
function blunderSeverity(b: Blunder): number {
  return b.evalSwing || roundedChancesLost(b.evalBefore, b.evalAfter);
}

/**
 * Attach the source blunder's chances-lost severity to each scenario so the
 * list can sort by egregiousness — a client-side join, no schema change.
 */
export function attachSeverity(
  scenarios: EndgameScenario[],
  endgameBlunders: Blunder[],
): EndgameScenarioWithSeverity[] {
  const byId = new Map(endgameBlunders.map((b) => [b.id, b]));
  return scenarios.map((s) => {
    const b = s.blunderId ? byId.get(s.blunderId) : undefined;
    return { ...s, severity: b ? blunderSeverity(b) : null, startEvalCp: b ? b.evalBefore : null };
  });
}

// Candidates already upserted this session (by source blunder). The scan
// reruns on every invalidation (each finished play-out, each verifier batch);
// re-sending hundreds of unchanged rows each time slowed /endgames down for
// big libraries, so only new candidates go to the database.
const upsertedBlunderIds = new Set<string>();

/**
 * Derive scenarios from the user's endgame blunders and their games, persist
 * any new ones (first write wins — statuses survive re-scans), and return the
 * fresh full list with severity attached.
 */
export async function scanForScenarios(): Promise<EndgameScenarioWithSeverity[]> {
  const endgameBlunders = await supabaseService.getEndgameCandidateBlunders();
  // Only the games those blunders came from — never the whole library, so the
  // dashboard's endgame card doesn't wait on the full games list.
  const gameIds = [...new Set(endgameBlunders.map((b) => b.gameId).filter((id): id is string => !!id))];
  const games = await supabaseService.getScenarioGames(gameIds);
  const candidates = deriveScenarioCandidates(games, endgameBlunders).filter(
    (c) => !upsertedBlunderIds.has(c.blunderId),
  );
  if (candidates.length > 0) {
    await supabaseService.upsertEndgameScenarios(
      candidates.map((c) => ({
        game_id: c.gameId,
        blunder_id: c.blunderId,
        start_fen: c.startFen,
        user_color: c.userColor,
        deserved_result: c.deservedResult,
        actual_result: c.actualResult,
      })),
    );
    for (const c of candidates) upsertedBlunderIds.add(c.blunderId);
  }
  return attachSeverity(await supabaseService.getEndgameScenarios(), endgameBlunders);
}
