/**
 * admin.upgrades: the paid-conversion goal (2026-12-29). The target is 4% of
 * new accounts paying within 14 days of sign-up, measured on rolling 60-day
 * cohorts because ~185 accounts a month means a handful of payers either way.
 *
 * "Paid" = the first Stripe payment (`supporters.first_supported_at`, set by
 * the webhook) or the first App Store subscription. Referral grants are free
 * months and never count. "Opened checkout" = the `supporters` row, which
 * checkout.ts writes before the player pays, or an App Store purchase.
 * Pure (computeUpgrades) so the rules are tested without D1.
 */

export const UPGRADE_TARGET = 0.04;
export const UPGRADE_WINDOW_DAYS = 14;
/** Rolling cohort: accounts that signed up in these days, ending UPGRADE_WINDOW_DAYS ago. */
export const UPGRADE_COHORT_DAYS = 60;
const MONTHS_SHOWN = 6;
const DAY_MS = 86_400_000;

export interface UpgradeInput {
  /** Real accounts (owner and guests excluded), ISO sign-up time. */
  users: readonly { id: string; created_at: string }[];
  /** First time each account opened checkout (ISO). */
  checkouts: readonly { user_id: string; at: string }[];
  /** First payment per account (ISO) and where it came from. */
  payments: readonly { user_id: string; at: string; source: 'stripe' | 'apple' }[];
  /** Accounts paying right now (a perk-status Stripe subscription or a live App Store one). */
  payingNow: number;
  now: Date;
}

export interface UpgradeCount {
  signups: number;
  checkout: number;
  paid: number;
}

export interface UpgradeMonth extends UpgradeCount {
  /** `YYYY-MM` (UTC sign-up month). */
  cohort: string;
  /** Accounts at least UPGRADE_WINDOW_DAYS old, the ones checkout/paid are counted for. */
  matured: number;
  /** Paid at any time so far. */
  paidEver: number;
}

export interface UpgradeReport {
  target: number;
  windowDays: number;
  cohortDays: number;
  /** Signed up between `from` and `to` (both ISO days); paid/checkout within the window. */
  rolling: UpgradeCount & { from: string; to: string };
  months: UpgradeMonth[];
  payingNow: number;
  paidEver: number;
  /** One row per payer, newest first: how long sign-up to payment took. */
  payers: { cohort: string; daysToPay: number; source: 'stripe' | 'apple' }[];
}

const ms = (iso: string) => Date.parse(iso);

export function computeUpgrades({ users, checkouts, payments, payingNow, now }: UpgradeInput): UpgradeReport {
  const firstAt = (rows: readonly { user_id: string; at: string }[]) => {
    const m = new Map<string, number>();
    for (const r of rows) {
      const t = ms(r.at);
      if (Number.isNaN(t)) continue;
      const prev = m.get(r.user_id);
      if (prev === undefined || t < prev) m.set(r.user_id, t);
    }
    return m;
  };
  const checkoutAt = firstAt(checkouts);
  const paidAt = firstAt(payments);
  const sourceOf = new Map<string, 'stripe' | 'apple'>();
  for (const p of [...payments].sort((a, b) => ms(a.at) - ms(b.at))) {
    if (!sourceOf.has(p.user_id)) sourceOf.set(p.user_id, p.source);
  }
  // A payment always implies a checkout, even if the row predates the checkout log.
  for (const [id, t] of paidAt) if (!checkoutAt.has(id) || checkoutAt.get(id)! > t) checkoutAt.set(id, t);

  const nowMs = now.getTime();
  const window = UPGRADE_WINDOW_DAYS * DAY_MS;
  const within = (map: Map<string, number>, id: string, signup: number) => {
    const t = map.get(id);
    return t !== undefined && t - signup <= window;
  };

  const toMs = nowMs - window;
  const fromMs = toMs - UPGRADE_COHORT_DAYS * DAY_MS;
  const rolling = { signups: 0, checkout: 0, paid: 0 };
  const months = new Map<string, UpgradeMonth>();
  const known = new Set<string>();

  for (const u of users) {
    const signup = ms(u.created_at);
    if (Number.isNaN(signup)) continue;
    known.add(u.id);
    if (signup >= fromMs && signup < toMs) {
      rolling.signups++;
      if (within(checkoutAt, u.id, signup)) rolling.checkout++;
      if (within(paidAt, u.id, signup)) rolling.paid++;
    }
    const cohort = u.created_at.slice(0, 7);
    const m = months.get(cohort) ?? { cohort, signups: 0, matured: 0, checkout: 0, paid: 0, paidEver: 0 };
    m.signups++;
    if (paidAt.has(u.id)) m.paidEver++;
    if (nowMs - signup >= window) {
      m.matured++;
      if (within(checkoutAt, u.id, signup)) m.checkout++;
      if (within(paidAt, u.id, signup)) m.paid++;
    }
    months.set(cohort, m);
  }

  const signupOf = new Map(users.map((u) => [u.id, u.created_at]));
  const payers = [...paidAt]
    .filter(([id]) => known.has(id))
    .sort((a, b) => b[1] - a[1])
    .map(([id, t]) => {
      const created = signupOf.get(id)!;
      return {
        cohort: created.slice(0, 7),
        daysToPay: Math.max(0, Math.floor((t - ms(created)) / DAY_MS)),
        source: sourceOf.get(id) ?? 'stripe',
      };
    });

  return {
    target: UPGRADE_TARGET,
    windowDays: UPGRADE_WINDOW_DAYS,
    cohortDays: UPGRADE_COHORT_DAYS,
    rolling: {
      ...rolling,
      from: new Date(fromMs).toISOString().slice(0, 10),
      to: new Date(toMs).toISOString().slice(0, 10),
    },
    months: [...months.values()].sort((a, b) => b.cohort.localeCompare(a.cohort)).slice(0, MONTHS_SHOWN),
    payingNow,
    paidEver: payers.length,
    payers,
  };
}
