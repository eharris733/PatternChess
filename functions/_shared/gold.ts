/**
 * Paying gold (2026-12-29, Baron phase 2). The rules are the pure
 * src/lib/gold.ts; this writes them to D1's `gold_ledger`. Every payout names
 * its event (`reason` + `ref`), and (user_id, reason, ref) is unique, so a
 * retried write never pays twice. Barons (`hasSupporterPerks`: a Stripe,
 * App Store or referral-grant subscription) get double. Worn gear raises
 * the payouts its perks name (`equipmentBonusPct`, src/lib/equipment.ts).
 * Spending (map jumps, the blacksmith) is a negative row written by
 * `spendGold`, guarded so the balance can never go below zero.
 *
 * Multipliers (2026-12-29, Baron round 2; rules in src/lib/gold.ts): every
 * multiplied payout but rent adds the streak bonus (`trustedStreakDays`), drill
 * payouts add the combo (`awardDrillGold`, profiles.gold_combo), and the row
 * keeps its parts (`gold_ledger.parts`).
 */
import { all, first, nowIso, run, scalar, uuid } from './db';
import { hasSupporterPerks } from './supporterGrants';
import {
  COMBO_REASONS,
  GOLD_RATES,
  STREAK_BONUS_DAYS,
  comboBonus,
  payoutBreakdown,
  streakApplies,
  streakBonus,
  type GoldBreakdown,
  type GoldReason,
} from '../../src/lib/gold';
import { goldBonusFor, itemById, perkTotals, type Owned, type PerkKind } from '../../src/lib/equipment';

/** The gear a player wears, at its levels (unknown ids are skipped). */
export async function wornItems(db: D1Database, userId: string): Promise<Owned[]> {
  const rows = await all<{ item_id: string; level: number }>(db, 'SELECT item_id, level FROM armory_items WHERE user_id = ? AND equipped = 1', [userId]);
  return rows.flatMap((r) => {
    const item = itemById(r.item_id);
    return item ? [{ item, level: Number(r.level) || 1 }] : [];
  });
}

/** Worn gear's bonus on one kind of payout, as a fraction (0..1). */
export async function equipmentBonusPct(db: D1Database, userId: string, reason: GoldReason): Promise<number> {
  return goldBonusFor(reason, perkTotals(await wornItems(db, userId)));
}

const DAY_MS = 86_400_000;
/** Missed days a streak can bridge (the streak-freeze cap, profiles.streak_freezes ≤ 2). */
const STREAK_GAP_DAYS = 2;
/** Payouts that show a day of real training (the streak's evidence). */
const ACTIVE_REASONS = [...COMBO_REASONS, 'course', 'bot_win', 'bot_repeat', 'daily_plan'];

/** YYYY-MM-DD of `at` in `tz` (an IANA zone; UTC when missing or unknown). */
export function localDay(at: Date, tz: string | null | undefined): string {
  if (tz) {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
    } catch {
      /* an unknown zone: UTC */
    }
  }
  return at.toISOString().slice(0, 10);
}

/** The calendar day `n` days before YYYY-MM-DD `day`. */
const daysBefore = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10);

/**
 * The streak the gold bonus counts, 0..STREAK_BONUS_DAYS. The stored streak
 * (`profiles.current_streak_days`) is client-written (recordStreakActivity),
 * so it is only an upper bound: the server walks back from today over the
 * days it has its own evidence of training on (gold it paid for a drill,
 * lesson or bot win, or a training session it opened), bridging at most two
 * missed days like the freezes do, and counts at most the stored streak + 1
 * (today). Faking a streak therefore takes real training on that many days.
 *
 * Days are the player's local days (`profiles.timezone`; a session's own
 * `local_date`), the same day boundary as the streak badge and the daily
 * limit, and today counts once the player has trained today, so the chip
 * names the badge's number. A brand-new account has no streak until its
 * first training (2026-12-30 audit: day 0 showed "Streak, 1 day +5%", and at
 * midnight UTC the chip said 2 days beside a 1-day badge).
 */
export async function trustedStreakDays(db: D1Database, userId: string, now: Date = new Date()): Promise<{ counted: number; days: number; today: boolean }> {
  // A day of margin either side of the window for zones far from UTC.
  const since = new Date(now.getTime() - 15 * DAY_MS).toISOString();
  const [rows, profile] = await Promise.all([
    all<{ at: string | null; day: string | null }>(
      db,
      `SELECT DISTINCT substr(created_at, 1, 16) AS at, NULL AS day FROM gold_ledger
        WHERE user_id = ?1 AND created_at >= ?2 AND amount > 0 AND reason IN (${ACTIVE_REASONS.map(() => '?').join(', ')})
       UNION
       SELECT DISTINCT NULL AS at, local_date AS day FROM training_sessions
        WHERE user_id = ?1 AND started_at >= ?2 AND blunders_attempted > 0 AND local_date IS NOT NULL`,
      [userId, since, ...ACTIVE_REASONS],
    ),
    first<{ current_streak_days: number | null; timezone: string | null }>(db, 'SELECT current_streak_days, timezone FROM profiles WHERE id = ?', [userId]),
  ]);
  const stored = Number(profile?.current_streak_days ?? 0) || 0;
  const tz = profile?.timezone ?? null;
  const active = new Set(rows.map((r) => r.day ?? (r.at ? localDay(new Date(`${r.at}:00.000Z`), tz) : '')).filter(Boolean));
  const today = localDay(now, tz);
  let run = 0;
  let gaps = 0;
  // Today isn't over: not training yet today is no missed day.
  for (let i = active.has(today) ? 0 : 1; i < 15 && run < STREAK_BONUS_DAYS; i++) {
    if (active.has(daysBefore(today, i))) run += 1;
    else if (++gaps > STREAK_GAP_DAYS) break;
  }
  const counted = Math.max(0, Math.min(stored + 1, run, STREAK_BONUS_DAYS));
  // What the popover names: the counted days, or the real streak once it is past the cap.
  // `today`: trained today already, so the next day that adds to it is tomorrow.
  return { counted, days: counted < STREAK_BONUS_DAYS ? counted : Math.max(counted, stored), today: active.has(today) };
}

/** The player's combo (first-try drill solves in a row). */
export async function goldCombo(db: D1Database, userId: string): Promise<number> {
  return Number((await scalar<number>(db, 'SELECT gold_combo FROM profiles WHERE id = ?', [userId])) ?? 0) || 0;
}

/** A first-try miss: the combo starts over. */
export async function breakCombo(db: D1Database, userId: string): Promise<void> {
  await run(db, 'UPDATE profiles SET gold_combo = 0 WHERE id = ? AND gold_combo <> 0', [userId]);
}

/** Today's multiplier, part by part (gold.multiplier; the HUD chip). */
export interface MultiplierState {
  baron: boolean;
  /** Worn gear's perk totals (src/lib/equipment.ts perkTotals), for per-payout gear bonuses. */
  perks: Record<PerkKind, number>;
  /** Gear on a solved position, as a fraction. */
  gear: number;
  streak: { days: number; counted: number; bonus: number; today: boolean };
  combo: { count: number; bonus: number };
}

export async function multiplierState(db: D1Database, userId: string): Promise<MultiplierState> {
  const [baron, worn, streak, combo] = await Promise.all([
    hasSupporterPerks(db, userId),
    wornItems(db, userId),
    trustedStreakDays(db, userId),
    goldCombo(db, userId),
  ]);
  const perks = perkTotals(worn);
  return {
    baron,
    perks,
    gear: goldBonusFor('position', perks),
    streak: { ...streak, bonus: streakBonus(streak.counted) },
    combo: { count: combo, bonus: comboBonus(combo) },
  };
}

/**
 * Spends `cost` gold for one event, once, only if the balance covers it (one
 * statement, so two jumps at once can't both spend the same coins). A cost of
 * 0 still writes its row, so every claim has one. Returns whether it was paid
 * now; false when the balance is short or this event was already paid.
 */
export async function spendGold(db: D1Database, userId: string, event: { reason: GoldReason; ref: string; cost: number }): Promise<boolean> {
  const cost = Math.max(0, Math.round(event.cost));
  const res = await run(
    db,
    `INSERT INTO gold_ledger (id, user_id, amount, base, reason, ref, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ?
     WHERE (SELECT coalesce(sum(amount), 0) FROM gold_ledger WHERE user_id = ?) >= ?
     ON CONFLICT (user_id, reason, ref) DO NOTHING`,
    [uuid(), userId, -cost, cost, event.reason, event.ref, nowIso(), userId, cost],
  );
  return (res.changes ?? 0) > 0;
}

export interface GoldPaid {
  /** Gold that landed (0 when this event had already paid). */
  amount: number;
  reason: GoldReason;
  /** What it was made of (null when nothing landed, or for an unmultiplied payout). */
  breakdown: GoldBreakdown | null;
}

/**
 * Pays `base` gold for one event, once. `multiply: false` pays the base as is
 * (back-pay and rank purses aren't doubled). A multiplied payout adds gear,
 * the streak and (`combo`, drills only) the combo bonus, then the Baron's
 * double. `dailyCap` pays only while fewer than `max` rows of this reason
 * have a ref starting with `prefix` (checked in the same statement). Returns
 * what landed.
 */
export async function awardGold(
  db: D1Database,
  userId: string,
  event: { reason: GoldReason; ref: string; base?: number; multiply?: boolean; combo?: number; dailyCap?: { prefix: string; max: number } },
): Promise<GoldPaid> {
  const base = event.base ?? GOLD_RATES[event.reason as keyof typeof GOLD_RATES] ?? 0;
  if (base <= 0) return { amount: 0, reason: event.reason, breakdown: null };
  let breakdown: GoldBreakdown | null = null;
  if (event.multiply !== false) {
    const [baron, gear, streak] = await Promise.all([
      hasSupporterPerks(db, userId),
      equipmentBonusPct(db, userId, event.reason),
      streakApplies(event.reason) ? trustedStreakDays(db, userId) : Promise.resolve({ counted: 0, days: 0, today: false }),
    ]);
    const combo = event.combo != null && COMBO_REASONS.has(event.reason) ? comboBonus(event.combo) : 0;
    breakdown = payoutBreakdown(base, { baron, gear, streak: streakBonus(streak.counted), combo });
  }
  const amount = breakdown ? breakdown.total : base;
  const id = uuid();
  const params = [id, userId, amount, base, event.reason, event.ref, breakdown ? JSON.stringify(breakdown) : null, nowIso()];
  const row = event.dailyCap
    ? await first<{ amount: number }>(
        db,
        `INSERT INTO gold_ledger (id, user_id, amount, base, reason, ref, parts, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?
         WHERE (SELECT count(*) FROM gold_ledger WHERE user_id = ? AND reason = ? AND substr(ref, 1, ?) = ?) < ?
         ON CONFLICT (user_id, reason, ref) DO NOTHING
         RETURNING amount`,
        [...params, userId, event.reason, event.dailyCap.prefix.length, event.dailyCap.prefix, event.dailyCap.max],
      )
    : await first<{ amount: number }>(
        db,
        `INSERT INTO gold_ledger (id, user_id, amount, base, reason, ref, parts, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, reason, ref) DO NOTHING
         RETURNING amount`,
        params,
      );
  if (!row) return { amount: 0, reason: event.reason, breakdown: null };
  return { amount: row.amount, reason: event.reason, breakdown };
}

/** What a drill RPC returns as `gold`. */
export interface DrillGold {
  earned: number;
  reason: GoldReason | null;
  breakdown: GoldBreakdown | null;
  /** The combo after this drill. */
  combo: number;
}

/**
 * A drill's gold and its combo, judged by the RPC that validated the drill:
 * - a paid first-try solve raises the combo by one, and pays the combo bonus
 *   of the new count (3 in a row pays +20% on the third);
 * - a write that pays nothing (already paid: a retry, the same practice item
 *   twice in a day) leaves the combo alone, so a combo can't be forged by
 *   replaying a write;
 * - `missed` (a first-try miss) resets it to 0.
 */
export async function awardDrillGold(
  db: D1Database,
  userId: string,
  event: { reason: GoldReason; ref: string } | null,
  missed: boolean,
): Promise<DrillGold> {
  // The drill is already saved: a failed payout is logged, never an error the player sees.
  return payOrSkip(() => drillGold(db, userId, event, missed), { earned: 0, reason: null, breakdown: null, combo: 0 });
}

/** Runs a payout that rides on another write; a failure is logged and `fallback` returned. */
export async function payOrSkip<T>(pay: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await pay();
  } catch (e) {
    console.error('[gold] payout failed', e instanceof Error ? e.message : e);
    return fallback;
  }
}

async function drillGold(
  db: D1Database,
  userId: string,
  event: { reason: GoldReason; ref: string } | null,
  missed: boolean,
): Promise<DrillGold> {
  if (!event) {
    if (missed) await breakCombo(db, userId);
    return { earned: 0, reason: null, breakdown: null, combo: missed ? 0 : await goldCombo(db, userId) };
  }
  const before = await goldCombo(db, userId);
  const paid = await awardGold(db, userId, { ...event, combo: before + 1 });
  if (paid.amount <= 0) return { earned: 0, reason: event.reason, breakdown: null, combo: before };
  const combo = await scalar<number>(db, 'UPDATE profiles SET gold_combo = gold_combo + 1 WHERE id = ? RETURNING gold_combo', [userId]);
  return { earned: paid.amount, reason: event.reason, breakdown: paid.breakdown, combo: Number(combo ?? before + 1) };
}

/** The player's gold: the sum of their ledger. */
export async function goldBalance(db: D1Database, userId: string): Promise<number> {
  return Number((await scalar<number>(db, 'SELECT coalesce(sum(amount), 0) FROM gold_ledger WHERE user_id = ?', [userId])) ?? 0);
}
