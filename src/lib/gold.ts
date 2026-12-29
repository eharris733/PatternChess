/**
 * Gold (2026-12-29, Baron phase 2): the coin every training action pays.
 * Harder work pays more: a mastered position pays more than an endgame, and
 * an endgame pays more than one position. Pure and shared: the server
 * (functions/_shared/gold.ts) pays from the same rules after it has guarded
 * the SR write, and the client uses them to animate the coin the moment a
 * drill ends. The server's ledger is the balance; the client never writes it.
 */
export type GoldReason =
  | 'practice'
  | 'opening'
  | 'position'
  | 'redemption'
  | 'endgame'
  | 'daily_plan'
  | 'course'
  | 'mastery'
  | 'endgame_mastery'
  | 'bot_win'
  | 'rank'
  | 'backpay'
  // The knight's journey (src/lib/journey.ts): a purse found on a square,
  // estate rent, the one-time Baron welcome, and spending on jumps and the blacksmith.
  | 'treasure'
  | 'rent'
  | 'baron_bonus'
  | 'jump'
  | 'upgrade';

/** Base gold per reason, before equipment and the Baron doubling. The one source. */
export const GOLD_RATES: Record<Exclude<GoldReason, 'rank' | 'backpay' | 'treasure' | 'rent' | 'baron_bonus' | 'jump' | 'upgrade'>, number> = {
  practice: 1,
  opening: 3,
  position: 5,
  redemption: 8,
  endgame: 15,
  daily_plan: 25,
  course: 30,
  mastery: 40,
  endgame_mastery: 60,
  bot_win: 100,
};

/** Barons earn double. */
export const BARON_MULTIPLIER = 2;
/** Equipment can add at most +100% (phase 3 sets the bonus; 0 until then). */
export const MAX_EQUIPMENT_BONUS = 1;

/** The ladder rung that counts as mastered: SPACED_REPETITION_DAYS.length (gold.test.ts keeps them equal). */
export const MASTERED_CYCLE = 4;

export interface DrillGoldInput {
  /** A blunder-backed drill, or an endgame play-out scenario. */
  source: 'blunder' | 'scenario';
  /** The blunder's kind (scenarios are endgames). */
  kind?: 'tactic' | 'endgame' | 'opening';
  /** Whether the item was due before this drill (practice ahead isn't). */
  due: boolean;
  /** Solved on the session's first attempt. Retries never pay. */
  solvedFirstTry: boolean;
  /** Ladder state before the drill. */
  storedCycle: number;
  storedFailed: boolean;
}

/** What one drill pays for, or null when it pays nothing (a miss, a retry). */
export function drillGoldReason(d: DrillGoldInput): GoldReason | null {
  if (!d.solvedFirstTry) return null;
  if (!d.due) return 'practice';
  const endgame = d.source === 'scenario' || d.kind === 'endgame';
  if (d.storedCycle < MASTERED_CYCLE && d.storedCycle + 1 >= MASTERED_CYCLE) {
    return endgame ? 'endgame_mastery' : 'mastery';
  }
  if (endgame) return 'endgame';
  if (d.kind === 'opening') return 'opening';
  return d.storedFailed ? 'redemption' : 'position';
}

/** The gold a base amount pays this player: equipment bonus (capped), then ×2 for a Baron. */
export function payout(base: number, opts: { baron: boolean; bonusPct?: number }): number {
  const bonus = Math.max(0, Math.min(MAX_EQUIPMENT_BONUS, opts.bonusPct ?? 0));
  return Math.round(base * (1 + bonus)) * (opts.baron ? BARON_MULTIPLIER : 1);
}

/** The purse for reaching a rank (1-based rank number; Peasant, rank 1, pays nothing). */
/** Gold a new Baron gets once, to spend on the map straight away. */
export const BARON_WELCOME_GOLD = 500;

export function rankPurse(rankNumber: number): number {
  return rankNumber <= 1 ? 0 : 100 * rankNumber;
}

export interface LifetimeTraining {
  /** First-try solves of tactic positions. */
  positions: number;
  /** First-try solves of opening drills. */
  openings: number;
  /** Endgame drills and play-outs held. */
  endgames: number;
  /** Positions mastered (endgames included). */
  mastered: number;
}

/** One-time back-pay for training done before gold existed: half the base rates. */
export function backpay(t: LifetimeTraining): number {
  return Math.round(
    (t.positions * GOLD_RATES.position +
      t.openings * GOLD_RATES.opening +
      t.endgames * GOLD_RATES.endgame +
      t.mastered * GOLD_RATES.mastery) /
      2,
  );
}
