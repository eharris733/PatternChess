import { Blunder, SPACED_REPETITION_DAYS, intervalDaysForCycle } from '../../models/blunder';
import type { EndgameScenario } from '../../models/endgameScenario';
import { updatePracticeSr } from '../../services/practiceEndgames';
import { supabaseService } from '../../services/supabaseService';
import { drillGoldReason, type DrillGoldInput } from '../../lib/gold';
import { awardGold, useGoldStore, type GoldAwardToken } from '../goldStore';
import type { DrillGold } from '../../services/db/gold';

export interface DrillResultDeps {
  /** Bridge to the caller's pending-writes tracker (fire-and-forget + flushable). */
  trackWrite: (p: Promise<unknown>) => void;
}

/** The SR fields every trainable item carries (blunders and endgame scenarios). */
export interface SrState {
  cycleNumber: number;
  timesCorrect: number;
  timesAttempted: number;
  lastDrillFailed: boolean;
  lastDrilledAt: Date | null;
  /** When the item is next due; null = due now (never scheduled). */
  nextDrillAt: Date | null;
}

/** What one drill did to the ladder. */
export interface SrOutcome {
  /**
   * True when the item wasn't due yet and the drill left mastery alone: an
   * early drill, solved or missed, is practice (it still counts toward the
   * day's goal, never toward the ladder or recall stats).
   */
  practice: boolean;
}

/** Whether an item is due for review at `now` (null = never scheduled = due). */
export function isSrDue(item: Pick<SrState, 'nextDrillAt'>, now: Date = new Date()): boolean {
  return !item.nextDrillAt || item.nextDrillAt.getTime() <= now.getTime();
}

function scheduleFrom(now: Date, cycleNumber: number): Date {
  const next = new Date(now);
  next.setDate(next.getDate() + intervalDaysForCycle(cycleNumber));
  return next;
}

/**
 * The ladder step itself, pure apart from mutating `item` in place.
 *
 * - Only the session's FIRST attempt at an item moves the ladder; retries
 *   within the session (which only follow a miss) count attempts but leave it
 *   alone.
 * - Due item: success bumps `cycleNumber` (capped at mastery), failure resets
 *   it to 0 and flags `lastDrillFailed`; either way `nextDrillAt` is
 *   rescheduled from now.
 * - Not due yet (practice ahead, a Vault/Openings/Course drill, a replay):
 *   the first attempt is practice either way. A solve can't climb (drilling a
 *   position over and over never masters it) and a miss can't reset it (one
 *   slip while practising a long draw hold must not wipe the progress); only
 *   `lastDrilledAt` moves.
 * - `practice` (an /endgames play-out with a take-back): the same, due or not.
 */
export function advanceSr(
  item: SrState,
  opts: { success: boolean; isFirstAttempt: boolean; practice?: boolean },
  now: Date = new Date(),
): SrOutcome {
  const early = opts.isFirstAttempt && !isSrDue(item, now);
  item.lastDrilledAt = now;
  if (early || opts.practice) return { practice: true };
  if (opts.success) item.timesCorrect++;
  item.timesAttempted++;
  if (opts.isFirstAttempt) {
    if (opts.success) {
      item.cycleNumber = Math.min(item.cycleNumber + 1, SPACED_REPETITION_DAYS.length);
      item.lastDrillFailed = false;
    } else {
      item.cycleNumber = 0;
      item.lastDrillFailed = true;
    }
    item.nextDrillAt = scheduleFrom(now, item.cycleNumber);
  }
  return { practice: false };
}

/**
 * The gold a drill pays (src/lib/gold.ts), judged on the item BEFORE the
 * ladder moves; the server pays the same from its guarded write. Shows the
 * coin at once (goldStore) and returns what to tell the server: `solved` (a
 * first-try solve, which pays practice ahead) and `missed` (a first-try miss,
 * which resets the combo), plus the coin's token for settling it.
 */
interface DrillGoldPlan {
  solved: boolean;
  missed: boolean;
  token: GoldAwardToken | null;
}

function payDrillGold(
  item: SrState,
  input: Pick<DrillGoldInput, 'source' | 'kind'>,
  opts: { success: boolean; isFirstAttempt: boolean; noGold?: boolean },
): DrillGoldPlan {
  const solvedFirstTry = opts.success && opts.isFirstAttempt && !opts.noGold;
  const missed = opts.isFirstAttempt && !opts.success;
  const reason = drillGoldReason({
    ...input,
    due: isSrDue(item),
    solvedFirstTry,
    storedCycle: item.cycleNumber,
    storedFailed: item.lastDrillFailed,
  });
  const token = reason ? awardGold(reason) : null;
  if (missed) useGoldStore.getState().miss();
  return { solved: solvedFirstTry, missed, token };
}

/** The write answered: the tally takes the server's numbers, and the combo the server's count. */
function settleDrillGold(plan: DrillGoldPlan, gold: DrillGold | null): void {
  if (!gold) return;
  useGoldStore.getState().settle(plan.token, gold.breakdown, gold.combo);
}

/**
 * Canonical SR advancement for any blunder-backed drill kind. Mutates
 * `blunder` in place (matching the training store's optimistic-update style)
 * and schedules the Supabase write.
 */
export function applyDrillResult(
  blunder: Blunder,
  opts: { success: boolean; isFirstAttempt: boolean },
  deps: DrillResultDeps,
): SrOutcome {
  const plan = payDrillGold(blunder, { source: 'blunder', kind: blunder.kind }, opts);
  const outcome = advanceSr(blunder, opts);
  deps.trackWrite(
    supabaseService
      .updateBlunderAfterDrill(blunder, { solved: plan.solved, missed: plan.missed })
      .then((gold) => settleDrillGold(plan, gold))
      .catch((err) =>
        console.warn(
          `[training] updateBlunderAfterDrill (${opts.success ? 'correct' : 'incorrect'}) failed`,
          err,
        ),
      ),
  );
  return outcome;
}

/**
 * The same ladder for /endgames play-outs. Mutates `scenario` (SR fields plus
 * the play-out status/attempts) and returns the outcome plus the write, so the
 * caller can say "practice" and refresh its list once the write lands.
 */
export function applyScenarioResult(
  scenario: EndgameScenario,
  opts: { success: boolean; isFirstAttempt: boolean; tookBack?: boolean },
): { outcome: SrOutcome; write: Promise<void> } {
  // A play-out won or held with a take-back is practice: it never climbs the
  // ladder and never counts as a pass. A miss counts like any miss.
  const practice = !!opts.tookBack && opts.success;
  // A take-back is help: that play-out pays no gold.
  const plan = payDrillGold(scenario, { source: 'scenario' }, { ...opts, noGold: practice });
  const outcome = advanceSr(scenario, { success: opts.success, isFirstAttempt: opts.isFirstAttempt, practice });
  // A pass is sticky (the rescue achievement counts it); a later fail only
  // moves the ladder.
  if (!practice) scenario.status = opts.success || scenario.status === 'passed' ? 'passed' : 'failed';
  scenario.attempts += 1;
  scenario.lastPlayedAt = scenario.lastDrilledAt;
  const flags = { solved: plan.solved, missed: plan.missed };
  const write = scenario.practice ? updatePracticeSr(scenario, flags) : supabaseService.updateEndgameScenarioSr(scenario, flags);
  return {
    outcome,
    write: write.then((gold) => settleDrillGold(plan, gold)),
  };
}
