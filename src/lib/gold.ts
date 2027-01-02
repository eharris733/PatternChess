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
  // A win over a bot already beaten: a small purse, at most REPEAT_WINS_PER_DAY a day.
  | 'bot_repeat'
  | 'rank'
  | 'backpay'
  // The knight's journey (src/lib/journey.ts): a purse found on a square,
  // estate rent, the one-time Baron welcome, and spending on jumps and the blacksmith.
  | 'treasure'
  | 'rent'
  | 'baron_bonus'
  | 'jump'
  | 'upgrade'
  // 2026-12-30: an achievement's one-time purse (ACHIEVEMENT_TIER), and buying a cosmetic (src/lib/cosmeticShop.ts).
  | 'achievement'
  | 'cosmetic'
  // 2027-01-01: paid help in a campaign duel (DUEL_ASSIST_PRICES): a hint or a take-back.
  | 'duel_hint'
  | 'duel_takeback';

/** Base gold per reason, before equipment and the Baron doubling. The one source. */
export const GOLD_RATES: Record<Exclude<GoldReason, 'rank' | 'backpay' | 'treasure' | 'rent' | 'baron_bonus' | 'jump' | 'upgrade' | 'achievement' | 'cosmetic' | 'duel_hint' | 'duel_takeback'>, number> = {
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
  bot_repeat: 10,
};

/**
 * Help in a campaign duel (The Lord of the Board) costs gold: a hint shows the
 * engine's move, a take-back undoes your last move and the reply. Priced
 * against what a duel pays (a first win 100, a repeat win 10) and what a
 * position pays (5): a hint is three solved positions, a take-back five, so a
 * first win still pays after a few. Endgame drills keep their free hints.
 * bots.buyAssist charges these on the server.
 */
export const DUEL_ASSIST_PRICES = { hint: 15, takeBack: 25 } as const;
export type DuelAssist = keyof typeof DUEL_ASSIST_PRICES;

/** Paid repeat wins a player can collect in one local day (bots.recordGame enforces it). */
export const REPEAT_WINS_PER_DAY = 5;

/** Barons earn double. */
export const BARON_MULTIPLIER = 2;
/** Gear on its own can add at most +100% (src/lib/equipment.ts MAX_GOLD_BONUS_PCT). */
export const MAX_EQUIPMENT_BONUS = 1;

/**
 * Multipliers (2026-12-29, Baron round 2; no total cap since 2026-12-30):
 * gold you can see coming. Three parts, each with its own ceiling, so the
 * stack is bounded by design:
 * - Gear: the worn items' perks (src/lib/equipment.ts goldBonusFor), per kind
 *   of payout, up to +100% on any one payout.
 * - Streak: +5% a day of the current streak, up to +50% (10 days), on every
 *   multiplied payout but rent (`streakApplies`).
 * - Combo: first-try solves in a row across drills, on drill solves only
 *   (`COMBO_REASONS`); after the solve that makes it, 3+ in a row pays +20%,
 *   5+ +50%, 10+ +100%.
 * Gear + streak + combo add up (at most +250%); a Baron then doubles the lot.
 * The server keeps the combo (profiles.gold_combo) and judges the streak;
 * the client only mirrors them.
 */
export const STREAK_BONUS_PER_DAY = 0.05;
export const STREAK_BONUS_DAYS = 10;
export const MAX_STREAK_BONUS = STREAK_BONUS_PER_DAY * STREAK_BONUS_DAYS;
/** Combo thresholds, highest first. */
export const COMBO_LADDER: ReadonlyArray<{ at: number; bonus: number }> = [
  { at: 10, bonus: 1 },
  { at: 5, bonus: 0.5 },
  { at: 3, bonus: 0.2 },
];
/** The combo meter's length (the top rung). */
export const COMBO_METER = 10;
export const MAX_COMBO_BONUS = 1;

/** Payouts a combo raises (and a drill's first try moves): drills only. */
export const COMBO_REASONS: ReadonlySet<GoldReason> = new Set(['practice', 'opening', 'position', 'redemption', 'endgame', 'mastery', 'endgame_mastery']);

/** Estate rent is passive income with its own perk (cloaks): the streak doesn't raise it. */
export function streakApplies(reason: GoldReason): boolean {
  return reason !== 'rent';
}

export function streakBonus(days: number): number {
  const d = Math.max(0, Math.min(STREAK_BONUS_DAYS, Math.floor(days || 0)));
  return Math.round(d * STREAK_BONUS_PER_DAY * 100) / 100;
}

export function comboBonus(combo: number): number {
  return COMBO_LADDER.find((r) => combo >= r.at)?.bonus ?? 0;
}

/** The next combo rung above `combo` (null at the top): solves still needed and its bonus. */
export function nextComboRung(combo: number): { more: number; bonus: number } | null {
  const next = [...COMBO_LADDER].reverse().find((r) => combo < r.at);
  return next ? { more: next.at - Math.max(0, combo), bonus: next.bonus } : null;
}

/** Bonuses as fractions (0.18 = +18%). */
export interface GoldBonuses {
  gear?: number;
  streak?: number;
  combo?: number;
}

const clamp = (v: number | undefined, max: number) => Math.max(0, Math.min(max, v ?? 0));

/** The stacked bonus: gear (≤ +100%) + streak (≤ +50%) + combo (≤ +100%). */
export function totalBonus(b: GoldBonuses): number {
  const raw = clamp(b.gear, MAX_EQUIPMENT_BONUS) + clamp(b.streak, MAX_STREAK_BONUS) + clamp(b.combo, MAX_COMBO_BONUS);
  return Math.round(raw * 1000) / 1000;
}

/** What one coin is worth: ×(1 + total bonus), then ×2 for a Baron. */
export function goldMultiplier(b: GoldBonuses, baron: boolean): number {
  return (1 + totalBonus(b)) * (baron ? BARON_MULTIPLIER : 1);
}

/** Two decimals, trailing zeros dropped: 1.7, 1.73, 2. */
export function formatMultiplier(m: number): string {
  return `×${Math.round(m * 100) / 100}`;
}

/**
 * One payout, part by part (whole gold, summing to `total`): the base, what
 * gear, the streak and the combo added, and the Baron's double.
 */
export interface GoldBreakdown {
  base: number;
  gear: number;
  streak: number;
  combo: number;
  baron: number;
  total: number;
}

export function payoutBreakdown(base: number, opts: GoldBonuses & { baron: boolean }): GoldBreakdown {
  const b = Math.max(0, Math.round(base));
  const parts = [clamp(opts.gear, MAX_EQUIPMENT_BONUS), clamp(opts.streak, MAX_STREAK_BONUS), clamp(opts.combo, MAX_COMBO_BONUS)];
  // A bonus the player can see is never worth 0: a nonzero bonus on a nonzero
  // base pays at least 1 gold (2026-12-30 audit: +4% on a 5-gold solve paid 0).
  const bonus = totalBonus(opts);
  const bonusGold = b > 0 && bonus > 0 ? Math.max(1, Math.round(b * (1 + bonus)) - b) : 0;
  // Largest remainder: whole gold per part that adds up to bonusGold.
  const exact = parts.map((p) => b * p);
  const whole = exact.map(Math.floor);
  let left = bonusGold - whole.reduce((a, x) => a + x, 0);
  const order = exact.map((e, i) => ({ i, f: e - Math.floor(e) })).sort((x, y) => y.f - x.f || x.i - y.i);
  for (const o of order) {
    if (left <= 0) break;
    whole[o.i] += 1;
    left -= 1;
  }
  const sub = b + bonusGold;
  const baron = opts.baron ? sub * (BARON_MULTIPLIER - 1) : 0;
  return { base: b, gear: whole[0], streak: whole[1], combo: whole[2], baron, total: sub + baron };
}

/** The gold a base amount pays this player (payoutBreakdown's total). `bonusPct` is gear's bonus. */
export function payout(base: number, opts: { baron: boolean; bonusPct?: number; streak?: number; combo?: number }): number {
  return payoutBreakdown(base, { baron: opts.baron, gear: opts.bonusPct, streak: opts.streak, combo: opts.combo }).total;
}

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

/** Gold a new Baron gets once, to spend on the map straight away. */
export const BARON_WELCOME_GOLD = 500;

/** The purse for reaching a rank (1-based rank number; Peasant, rank 1, pays nothing). */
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

/** A balance in at most four characters, for the collapsed sidebar: 31, 999, 1.2k, 12k, 1.2M. */
export function shortGold(n: number): string {
  const v = Math.max(0, Math.floor(n || 0));
  if (v < 1000) return String(v);
  const fmt = (x: number, unit: string) => {
    const one = Math.floor(x * 10) / 10;
    return (one < 10 ? String(one) : String(Math.floor(x))) + unit;
  };
  if (v < 1_000_000) return fmt(v / 1000, 'k');
  return fmt(v / 1_000_000, 'M');
}

/** What a player's usual day earns, by source (perkGoldPerDay's input). */
export interface TypicalDay {
  positions: number;
  openings: number;
  endgames: number;
  /** Estate rent a day, before any rent perk. */
  rent: number;
}

/**
 * A gear perk in gold a day for this player's usual day (2026-12-30 audit,
 * row 4.2: a Mill says "10 gold a day", a Cudgel only "+5%", so the first
 * jump's prizes couldn't be compared). Null for perks that aren't daily
 * (mastery, cheaper jumps). Never below 1 for a perk that pays anything.
 */
export function perkGoldPerDay(kind: 'positions' | 'endgames' | 'openings' | 'mastery' | 'all' | 'rent' | 'jumps', pct: number, day: TypicalDay): number | null {
  const positions = day.positions * GOLD_RATES.position;
  const openings = day.openings * GOLD_RATES.opening;
  const endgames = day.endgames * GOLD_RATES.endgame;
  const base =
    kind === 'positions'
      ? positions
      : kind === 'openings'
        ? openings
        : kind === 'endgames'
          ? endgames
          : kind === 'all'
            ? positions + openings + endgames
            : kind === 'rent'
              ? day.rent
              : null;
  if (base == null || !(base > 0) || !(pct > 0)) return null;
  return Math.max(1, Math.round((base * pct) / 100));
}
