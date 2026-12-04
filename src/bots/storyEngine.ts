import type { Chess } from 'chess.js';
import { chooseBotMove, maiaPolicy, preloadNet } from './maiaEngine';
import { legalMovesFor } from './legalMoves';
import { botPolicy, rollSlip, sampleMove } from './maiaPolicy';
import { bookMove } from './openingBook';
import { engineFor, styleAt, vetMove } from './strength';
import type { StoryBot } from './pathways';
import { getOpponentStockfish } from '../hooks/useStockfish';

/**
 * A story challenger's move at `elo` (src/bots/strength.ts): its opening
 * line while the game matches one, then Maia with its style, vetted by a
 * short Stockfish MultiPV search above 2100. A slip skips the vet (Malluk is
 * stronger than he is smart). If the engine fails, Maia's own move stands.
 */
export async function chooseStoryMove(
  bot: StoryBot,
  elo: number,
  history: readonly string[],
  chess: Chess,
  rand: () => number = Math.random,
): Promise<string> {
  const san = bookMove(chess.history(), bot.openings, rand());
  if (san) {
    const probe = chess.moves({ verbose: true }).find((m) => m.san === san);
    if (probe) return probe.from + probe.to + (probe.promotion ?? '');
  }
  const cfg = engineFor(elo);
  const style = styleAt(bot.style, cfg);
  if (!cfg.vet) return chooseBotMove(cfg.net, style, history, chess, rand);

  const policy = await maiaPolicy(cfg.net, history, chess);
  const moves = legalMovesFor(chess);
  const slip = rollSlip(style, rand());
  const dist = botPolicy(policy, moves, style, { slip });
  if (slip) return sampleMove(dist, rand());
  try {
    const sf = await getOpponentStockfish();
    const lines = await sf.searchMultiPv(chess.fen(), { movetimeMs: cfg.vet.movetimeMs, multiPv: cfg.vet.multiPv });
    const legal = new Set(moves.map((m) => m.uci));
    const vetted = vetMove(dist, lines.filter((l) => legal.has(l.move)), cfg.vet.tolCp, rand());
    if (vetted) return vetted;
  } catch (err) {
    console.warn('[story] engine vet failed; playing the net move', err);
  }
  return sampleMove(dist, rand());
}

/** Fetch the net this rating needs while the intro is on screen. */
export function preloadStoryEngine(elo: number): void {
  void preloadNet(engineFor(elo).net).catch(() => {});
  if (engineFor(elo).vet) void getOpponentStockfish().catch(() => {});
}
