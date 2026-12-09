import { detectMotifs } from '../chess/motifs';
import { getAnalysisStockfish } from '../hooks/useStockfish';
import { derivePhase } from '../models/blunder';
import type {
  BlunderCandidate,
  StockfishWorkerClient,
} from '../stockfish/stockfishWorkerClient';
import {
  extractHeaders,
  parseGame,
  parsePgnMetadata,
  type ParsedPosition,
} from './pgnParserService';
import { supabaseService } from './supabaseService';
import { upsertBrilliancies } from './db/brilliancies';
import { findAnalysisBrilliancies, type PositionScore } from '../review/brilliancies';
import type { BrillianceInsert } from '../models/brilliance';
import { scanFeed } from '../state/scanFeedStore';

/**
 * Depth of the fast first-pass sync analysis. Deliberately shallow — it sits
 * on the onboarding critical path. The dashboard maintenance worker later
 * re-analyzes every row with a fixed thinking-time budget, so this is only an
 * initial estimate.
 */
export const INITIAL_ANALYSIS_DEPTH = 12;

export interface AnalysisProgress {
  gameIndex: number;
  gamesTotal: number;
  positionIndex: number;
  positionsTotal: number;
  blundersFound: number;
}

export interface PgnAnalysisResult {
  blunders: BlunderCandidate[];
  positions: ParsedPosition[];
  headers: ReturnType<typeof extractHeaders>;
  playerSide: 'white' | 'black' | null;
  /** Every position's eval (side to move), for brilliant-move detection. */
  evals: PositionScore[];
}

/**
 * Canonical per-PGN blunder analysis. Both the signed-in sync path
 * (`analyzeGames`) and the public landing-page demo route through this so the
 * pipeline (PGN → parse → playerSide → Stockfish depth-12 → 15% threshold)
 * stays bit-identical. The caller supplies the engine handle so the UI engine
 * and the background analysis engine can each be used in the right context.
 */
export async function analyzePgn(
  sf: StockfishWorkerClient,
  pgn: string,
  username: string | null,
  opts: {
    onProgress?: (current: number, total: number) => void;
    maxPlies?: number;
    /**
     * Side to analyze when the username doesn't match the White/Black headers
     * (e.g. an upload-time color override). Without it, unmatched games get
     * both sides' blunders.
     */
    playerSideFallback?: 'white' | 'black' | null;
    /** The position being evaluated, with the move that led to it (UCI). */
    onPosition?: (fen: string, lastMove: string | null) => void;
  } = {},
): Promise<PgnAnalysisResult> {
  const headers = extractHeaders(pgn);
  const allPositions = parseGame(pgn);
  const positions =
    opts.maxPlies != null
      ? allPositions.slice(0, opts.maxPlies + 1)
      : allPositions;
  const lower = username?.toLowerCase();
  const playerSide: 'white' | 'black' | null =
    (lower && headers.White?.toLowerCase() === lower
      ? 'white'
      : lower && headers.Black?.toLowerCase() === lower
        ? 'black'
        : null) ?? opts.playerSideFallback ?? null;
  const onPosition = opts.onPosition;
  let evals: PositionScore[] = [];
  const blunders = await sf.analyzeGame(positions, {
    depth: INITIAL_ANALYSIS_DEPTH,
    playerSide,
    onEvaluated: (all) => {
      evals = all.map((e) => ({ scoreCp: e.scoreCp, bestMove: e.bestMove ?? null }));
    },
    onProgress:
      opts.onProgress || onPosition
        ? (cur, total) => {
            opts.onProgress?.(cur, total);
            const p = positions[cur];
            if (onPosition && p) onPosition(p.fen, positions[cur - 1]?.uciMove ?? null);
          }
        : undefined,
  });
  return { blunders, positions, headers, playerSide, evals };
}

export async function analyzeGames(
  gameIds: string[],
  fallbackUsername: string | null,
  onProgress?: (p: AnalysisProgress) => void,
): Promise<{ blundersFound: number }> {
  if (gameIds.length === 0) return { blundersFound: 0 };
  const sf = await getAnalysisStockfish();
  let blundersFound = 0;

  for (let i = 0; i < gameIds.length; i++) {
    const game = await supabaseService.getGame(gameIds[i]);
    const username = game.username || fallbackUsername || null;

    let blunders: Awaited<ReturnType<typeof analyzePgn>>['blunders'];
    let brilliancies: BrillianceInsert[] = [];
    try {
      let analyzed: PgnAnalysisResult;
      ({ blunders } = analyzed = await analyzePgn(sf, game.pgn, username, {
        // The stored color is authoritative when name matching fails — it carries
        // the upload-time override (and a header match set it at insert anyway).
        playerSideFallback: game.userColor,
        onPosition: scanFeed.position,
        onProgress: (cur, total) =>
          onProgress?.({
            gameIndex: i,
            gamesTotal: gameIds.length,
            positionIndex: cur,
            positionsTotal: total,
            blundersFound,
          }),
      }));
      try {
        brilliancies = findAnalysisBrilliancies(game.id, analyzed.positions, analyzed.evals, analyzed.playerSide);
      } catch (err) {
        console.warn('[analysis] brilliant-move scan failed', game.id, err);
      }
    } catch (err) {
      // One unparseable game must not abort the rest of the batch, nor sit at
      // the head of the unanalyzed queue forever: stamp it and move on.
      // Storage errors below still throw — those deserve a retry.
      console.warn('[analysis] skipping game that failed to analyze', game.id, err);
      blunders = [];
    }

    if (blunders.length > 0) {
      await supabaseService.insertBlunders(
        blunders.map((b) => ({
          game_id: game.id,
          fen: b.fen,
          move_number: b.moveNumber,
          played_move: b.playedMove,
          correct_moves: b.correctMoves,
          eval_before: b.evalBefore,
          eval_after: b.evalAfter,
          eval_swing: b.evalSwing,
          side_to_move: b.sideToMove,
          phase: derivePhase(b.moveNumber, b.fen),
          analysis_depth: INITIAL_ANALYSIS_DEPTH,
          solution_line: { pv: b.solutionPv, playedPv: b.playedRefutationPv, v: 1 },
          motifs: detectMotifs({
            fen: b.fen,
            playedMove: b.playedMove,
            solutionPv: b.solutionPv,
            playedRefutationPv: b.playedRefutationPv,
            evalBefore: b.evalBefore,
            evalAfter: b.evalAfter,
          }),
        })),
      );
      blundersFound += blunders.length;
      scanFeed.addBlunders(
        blunders.map((b) => ({
          key: `${b.fen}|${b.playedMove}`,
          fen: b.fen,
          playedMove: b.playedMove,
          bestMove: b.correctMoves[0]?.move ?? null,
          moveNumber: b.moveNumber,
          swing: b.evalSwing,
          side: b.sideToMove === 'black' ? 'black' : 'white',
        })),
      );
    }

    if (brilliancies.length > 0) {
      // Best-effort: a missed brilliancy must never hold up the blunder pipeline.
      await upsertBrilliancies(brilliancies).catch((err) => console.warn('[analysis] saving brilliancies failed', err));
    }

    // Stamp PGN-derived metadata if we haven't already (cheap, runs once per game).
    if (!game.parsedMetadataAt) {
      const { eco, openingName, ...rest } = parsePgnMetadata(
        game.pgn,
        game.username || fallbackUsername,
        game.userColor,
      );
      // The position-based classifier owns eco/opening_name once it has run —
      // the PGN headers are only a fallback for games it hasn't reached.
      const meta = game.openingClassifiedAt ? rest : { ...rest, eco, openingName };
      try {
        await supabaseService.updateGameMetadata(game.id, meta);
      } catch {
        /* metadata enrichment is best-effort */
      }
    }

    await supabaseService.markGameAnalyzed(game.id);
  }

  onProgress?.({
    gameIndex: gameIds.length,
    gamesTotal: gameIds.length,
    positionIndex: 0,
    positionsTotal: 0,
    blundersFound,
  });

  return { blundersFound };
}
