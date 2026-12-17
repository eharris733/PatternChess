import { Chess } from 'chess.js';
import { detectMotifs } from '../chess/motifs';
import { CASTLING_NORMALIZE, parseUciMove } from '../chess/moveUtils';
import { winningChancesLost } from '../chess/winningChances';
import { getAnalysisStockfish } from '../hooks/useStockfish';
import { queryClient } from '../lib/queryClient';
import type { Blunder, CorrectMove } from '../models/blunder';
import { isAnySyncInFlight } from '../state/syncStore';
import type { PositionEval } from '../stockfish/stockfishWorkerClient';
import { isUnauthorizedError } from '../lib/api';
import { onSessionEnd } from '../lib/sessionEnd';
import { scanStoredGame, type PositionEvaluator } from '../review/brilliancyBackfill';
import { analyzeGames, INITIAL_ANALYSIS_DEPTH } from './analysisService';
import { getUnscannedBrillianceGames, markBrillianceScanned, upsertBrilliancies } from './db/brilliancies';
import { supabaseService } from './supabaseService';

export interface MaintenanceProgress {
  /** Legacy rows that got their first solution_line/motifs. */
  enriched: number;
  /** Rows re-analyzed with the timed budget. */
  deepened: number;
  remaining: number;
}

const BATCH_SIZE = 5;
/** Pause between rows so the tab stays responsive while the user reads the dashboard. */
const ROW_DELAY_MS = 1500;
/**
 * Thinking time per position for the background re-analysis. Time-based on
 * purpose: a fixed depth means very different search quality across phases
 * (depth 12 is far short of the horizon in an endgame), while a fixed budget
 * gives every position the same honest look. The depth actually reached is
 * recorded on the row as metadata.
 */
const DEEPEN_MOVETIME_MS = 3000;
/**
 * Smart-depth budget for the deepening pass: the time cap above, a depth cap
 * (nothing useful comes from searching a bare-kings ending to depth 60), and
 * an early stop once a decided score (|cp| ≥ 800) is reported at depth 16+.
 */
const DEEPEN_OPTS = {
  movetimeMs: DEEPEN_MOVETIME_MS,
  maxDepth: 30,
  decidedCp: 800,
  decidedMinDepth: 16,
  pvMoves: 10,
};
/**
 * Endgames get a longer, purely time-capped look: no decided-score stop (a
 * shallow "+8, done" is exactly where the horizon hides a fortress or a lost
 * pawn race) and a depth cap high enough that only trivial endings hit it.
 */
const ENDGAME_DEEPEN_OPTS = { movetimeMs: 5000, maxDepth: 50, pvMoves: 10 };

function deepenOptsFor(blunder: Blunder) {
  return blunder.kind === 'endgame' || blunder.phase === 'endgame' ? ENDGAME_DEEPEN_OPTS : DEEPEN_OPTS;
}
/** Longer pause after deepening rows — each one costs ~2×3s of engine time. */
const DEEPEN_ROW_DELAY_MS = 4000;
/** Minimum gap between motif-card refreshes while the worker runs. */
const MOTIF_REFRESH_MS = 2 * 60_000;
/**
 * Retire rows the deeper pass says weren't really blunders. Hysteresis below
 * the 15% trainable bar so borderline rows don't flap in and out of the queue.
 */
const RETIRE_THRESHOLD = 10;

let running = false;
// The live run; an older run's `finally` (unwinding after a quick remount)
// must not clear the flag of the run that replaced it.
let runToken: object | null = null;
/** Stops the live run (sign-out or an account switch, via onSessionEnd). */
let stopActive: (() => void) | null = null;
/** Games per brilliant-move backfill batch (each is a handful of depth-12 searches). */
const BRILLIANCY_BATCH = 5;

/** True while the maintenance worker holds the analysis engine. */
export function isMaintenanceRunning(): boolean {
  return running;
}

/**
 * Dashboard-only background maintenance over the user's blunder rows, two
 * phases per run (after finishing any games sync left unanalyzed, then
 * scanning games analyzed before 2026-12-09 for Brilliant moves):
 *
 * 1. Enrichment — legacy rows with no solution_line get PVs + motif tags.
 * 2. Deepening — every row's evals/PV started life as a fast depth-12 sync
 *    estimate (or an 800ms endgame-slip eval); re-analyze both positions at
 *    DEEPEN_MOVETIME_MS, rewrite the row, and stamp deepened_at. Rows whose
 *    deeper eval shows <RETIRE_THRESHOLD% chances lost are retired (hidden
 *    from the due queue, kept in Vault/stats).
 *
 * Runs only while the user sits on the dashboard and stops when they leave, so
 * the engine is never busy when training or review needs it, and exits while a
 * sync is analyzing games (both share the analysis singleton's command queue —
 * interleaving would slow onboarding).
 */
export function startBlunderMaintenance(
  onProgress?: (p: MaintenanceProgress) => void,
): () => void {
  if (running) return () => {};
  running = true;
  const token = {};
  runToken = token;
  let stopped = false;
  // The motif card's RPC aggregates every tactic row; refreshing it after each
  // 5-row batch re-ran it every ~40s for as long as the dashboard was open.
  // Refresh at most every MOTIF_REFRESH_MS while rows change, plus at the end.
  let motifsChanged = false;
  let lastMotifRefresh = Date.now();
  const refreshMotifs = (force = false) => {
    if (!motifsChanged) return;
    if (!force && Date.now() - lastMotifRefresh < MOTIF_REFRESH_MS) return;
    lastMotifRefresh = Date.now();
    motifsChanged = false;
    void queryClient.invalidateQueries({ queryKey: ['insights', 'motifs'] });
  };

  const stop = () => {
    stopped = true;
    running = false;
    if (stopActive === stop) stopActive = null;
  };
  stopActive = stop;

  void (async () => {
    try {
      const syncBusy = async () => (await supabaseService.countUnanalyzedGames()) > 0;

      // Phase 0 — leftover games. Sync only analyzes its own platform and
      // username, so PGN uploads, games under an old handle and runs cut short
      // by a closed tab stay unanalyzed forever — and every job gated on
      // syncBusy() below (this one, endgame verification, the openings
      // engine stages) never runs for that user. Finish them here, a game at a
      // time, yielding as soon as a sync in this tab wants the engine.
      if (isAnySyncInFlight()) return;
      if (await syncBusy()) {
        const done = new Set<string>();
        while (!stopped) {
          const ids = (await supabaseService.getLeftoverUnanalyzedGameIds(BATCH_SIZE)).filter(
            (id) => !done.has(id),
          );
          // Empty, or only ids we already stamped (an update that silently
          // didn't land) — either way, nothing left to do this visit.
          if (ids.length === 0) break;
          for (const id of ids) {
            if (stopped || isAnySyncInFlight()) return;
            await analyzeGames([id], null);
            done.add(id);
          }
          void queryClient.invalidateQueries({ queryKey: ['games'] });
          void queryClient.invalidateQueries({ queryKey: ['blunders'] });
        }
        if (stopped || (await syncBusy())) return;
      }

      // Brilliant moves in games analyzed before sync analysis looked for them.
      if (!(await backfillBrilliancies(() => stopped))) return;
      if (stopped || (await syncBusy())) return;

      let enriched = 0;
      let deepened = 0;
      // Per-session skip list for rows whose deepening keeps failing — their
      // existing data is still valid, so no DB tombstone; just don't let them
      // wedge the head of every batch until the next visit.
      const skip = new Set<string>();
      let remaining =
        (await supabaseService.countUnenrichedBlunders()) +
        (await supabaseService.countBlundersForDeepening());
      if (remaining === 0) return;
      const sf = await getAnalysisStockfish();

      // Phase 1 — enrichment.
      while (!stopped) {
        const batch = await supabaseService.getUnenrichedBlunders({ limit: BATCH_SIZE });
        if (batch.length === 0) break;

        for (const blunder of batch) {
          if (stopped) return;
          try {
            await enrichOne(sf, blunder);
            motifsChanged = true;
            enriched++;
            remaining--;
            onProgress?.({ enriched, deepened, remaining });
          } catch (err) {
            if (isUnauthorizedError(err)) throw err;
            console.warn('[maintenance] enrichment failed for blunder', blunder.id, err);
            // Tombstone the row (empty line parses back to null, keeping the
            // single-move drill) so it leaves the unenriched set instead of
            // stalling the backfill at the head of every future batch.
            try {
              await supabaseService.updateBlunderEnrichment(blunder.id, {
                solution_line: { pv: [], playedPv: [], v: 1 },
                motifs: [],
                deepened_at: new Date().toISOString(),
              });
              remaining--;
            } catch {
              return; // storage itself is failing — retry on a future visit
            }
          }
          await new Promise((r) => setTimeout(r, ROW_DELAY_MS));
        }
        refreshMotifs();
        if (await syncBusy()) return;
      }

      // Phase 2 — deepening.
      while (!stopped) {
        const batch = (
          await supabaseService.getBlundersForDeepening({ limit: BATCH_SIZE + skip.size })
        ).filter((b) => !skip.has(b.id));
        if (batch.length === 0) break;

        for (const blunder of batch.slice(0, BATCH_SIZE)) {
          if (stopped) return;
          try {
            await deepenOne(sf, blunder);
            motifsChanged = true;
            deepened++;
            remaining--;
            onProgress?.({ enriched, deepened, remaining });
          } catch (err) {
            if (isUnauthorizedError(err)) throw err;
            console.warn('[maintenance] deepening failed for blunder', blunder.id, err);
            skip.add(blunder.id);
            remaining--;
          }
          await new Promise((r) => setTimeout(r, DEEPEN_ROW_DELAY_MS));
        }
        refreshMotifs();
        if (await syncBusy()) return;
      }
    } catch (err) {
      console.warn('[maintenance] worker stopped', err);
    } finally {
      refreshMotifs(true);
      if (runToken === token) {
        running = false;
        runToken = null;
      }
    }
  })();

  return stop;
}

onSessionEnd(() => stopActive?.());

/**
 * Phase 0.5: scan analyzed games that predate brilliant-move detection
 * (`brilliancy_scanned_at` NULL; sync analysis stamps every game it analyzes
 * via games.markAnalyzed). Only the player's sacrifices are searched, at sync
 * analysis's depth (scanStoredGame), so a game costs a few searches instead of
 * a full pass. Finds go in as `analysis` rows (a review row still wins).
 * Returns false when it yielded (stopped, or a sync wants the engine).
 */
async function backfillBrilliancies(isStopped: () => boolean): Promise<boolean> {
  const yieldNow = () => isStopped() || isAnySyncInFlight();
  let sf: Awaited<ReturnType<typeof getAnalysisStockfish>> | null = null;
  const evaluate: PositionEvaluator = async (fen) => {
    sf ??= await getAnalysisStockfish();
    const ev = await sf.evaluatePositionFull(fen, INITIAL_ANALYSIS_DEPTH);
    return { scoreCp: ev.scoreCp, bestMove: ev.bestMove || null };
  };
  // Games whose scan threw this visit (engine hiccup): left unstamped for the
  // next visit, skipped here so they can't wedge the head of every batch.
  const failed = new Set<string>();
  let scanned = 0;
  try {
    while (!isStopped()) {
      const games = (await getUnscannedBrillianceGames(BRILLIANCY_BATCH + failed.size)).filter((g) => !failed.has(g.id));
      if (games.length === 0) return true;
      for (const game of games.slice(0, BRILLIANCY_BATCH)) {
        if (yieldNow()) return false;
        let rows;
        try {
          rows = await scanStoredGame(game, evaluate, yieldNow);
        } catch (err) {
          if (isUnauthorizedError(err)) throw err;
          console.warn('[maintenance] brilliant-move scan failed for game', game.id, err);
          failed.add(game.id);
          // An engine that keeps failing: stop here, try again next visit.
          if (failed.size >= 10) return false;
          continue;
        }
        if (rows === null) return false;
        if (rows.length > 0) await upsertBrilliancies(rows);
        await markBrillianceScanned([game.id]);
        scanned++;
      }
      if ((await supabaseService.countUnanalyzedGames()) > 0) return false;
    }
    return false;
  } finally {
    // New rows, and the Vault's "Checking your older games…" count, both read under ['brilliancies'].
    if (scanned > 0) void queryClient.invalidateQueries({ queryKey: ['brilliancies'] });
  }
}

function afterPlayedFen(blunder: Blunder): string {
  const chess = new Chess(blunder.fen);
  const std = CASTLING_NORMALIZE[blunder.playedMove] ?? blunder.playedMove;
  const m = parseUciMove(std);
  chess.move({ from: m.from, to: m.to, promotion: m.promotion });
  return chess.fen();
}

/**
 * New best move first, existing entries after it minus duplicates. Preserves
 * user-accepted alternatives appended by the training accept rule while
 * keeping the `solution_line.pv[0] === correct_moves[0].move` invariant.
 * (Stale evals on retained alternatives are fine — drills check membership;
 * only `[0].eval` is used as the accept bar.)
 */
export function mergeCorrectMoves(
  newBest: CorrectMove,
  existing: CorrectMove[],
): CorrectMove[] {
  return [newBest, ...existing.filter((cm) => cm.move !== newBest.move)];
}

async function enrichOne(
  sf: Awaited<ReturnType<typeof getAnalysisStockfish>>,
  blunder: Blunder,
): Promise<void> {
  const opts = deepenOptsFor(blunder);
  const best = await sf.evaluateSmart(blunder.fen, opts);
  const played = await sf.evaluateSmart(afterPlayedFen(blunder), opts);

  const solution_line = {
    pv: best.principalVariation,
    playedPv: played.principalVariation,
    v: 1 as const,
  };
  const motifs = detectMotifs({
    fen: blunder.fen,
    playedMove: blunder.playedMove,
    solutionPv: best.principalVariation,
    playedRefutationPv: played.principalVariation,
    evalBefore: blunder.evalBefore,
    evalAfter: blunder.evalAfter,
  });
  await supabaseService.updateBlunderEnrichment(blunder.id, {
    solution_line,
    motifs,
    analysis_depth: achievedDepth(best, played),
    deepened_at: new Date().toISOString(),
  });
}

/**
 * The shallower of the two searches, or null if neither reported a usable
 * depth. Terminal positions (mate/stalemate on the board) report depth 0 —
 * meaningless, so they don't drag the stored depth down.
 */
function achievedDepth(best: PositionEval, played: PositionEval): number | null {
  const depths = [best.depth, played.depth].filter((d): d is number => d != null && d > 0);
  if (depths.length === 0) return null;
  return Math.min(...depths);
}

async function deepenOne(
  sf: Awaited<ReturnType<typeof getAnalysisStockfish>>,
  blunder: Blunder,
): Promise<void> {
  const opts = deepenOptsFor(blunder);
  const best = await sf.evaluateSmart(blunder.fen, opts);
  // A blunder position always has a legal move, so an empty bestMove means the
  // engine hiccuped — skip the row rather than storing a bogus correct move.
  if (!best.bestMove) throw new Error('engine returned no bestmove');
  const played = await sf.evaluateSmart(afterPlayedFen(blunder), opts);
  const chancesLost = winningChancesLost(best.scoreCp, played.scoreCp);

  await supabaseService.updateBlunderDeepening(blunder.id, {
    eval_before: best.scoreCp,
    eval_after: played.scoreCp,
    eval_swing: Math.round(chancesLost),
    correct_moves: mergeCorrectMoves(
      { move: best.bestMove, eval: best.scoreCp },
      blunder.correctMoves,
    ),
    solution_line: {
      pv: best.principalVariation,
      playedPv: played.principalVariation,
      v: 1,
    },
    motifs: detectMotifs({
      fen: blunder.fen,
      playedMove: blunder.playedMove,
      solutionPv: best.principalVariation,
      playedRefutationPv: played.principalVariation,
      evalBefore: best.scoreCp,
      evalAfter: played.scoreCp,
    }),
    analysis_depth: achievedDepth(best, played),
    deepened_at: new Date().toISOString(),
    retired_at: chancesLost < RETIRE_THRESHOLD ? new Date().toISOString() : null,
  });
}
