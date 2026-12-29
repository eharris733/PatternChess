import { describe, expect, it } from 'vitest';
import { computeUpgrades, UPGRADE_COHORT_DAYS, UPGRADE_WINDOW_DAYS } from './upgrades';

const NOW = new Date('2026-12-29T12:00:00.000Z');
const daysAgo = (d: number, h = 0) => new Date(NOW.getTime() - d * 86_400_000 + h * 3_600_000).toISOString();
const plus = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString();

describe('computeUpgrades', () => {
  it('counts payers within 14 days of sign-up in the rolling 60-day cohort that ended 14 days ago', () => {
    const inCohort = daysAgo(30);
    const users = [
      { id: 'quick', created_at: inCohort },
      { id: 'late', created_at: inCohort },
      { id: 'browsed', created_at: inCohort },
      { id: 'never', created_at: inCohort },
      // Too young: its 14 days haven't passed, so it's outside the rolling cohort.
      { id: 'young', created_at: daysAgo(5) },
      // Too old: signed up before the 60-day cohort started.
      { id: 'old', created_at: daysAgo(UPGRADE_WINDOW_DAYS + UPGRADE_COHORT_DAYS + 3) },
    ];
    const r = computeUpgrades({
      users,
      checkouts: [
        { user_id: 'browsed', at: plus(inCohort, 2) },
        { user_id: 'quick', at: plus(inCohort, 1) },
      ],
      payments: [
        { user_id: 'quick', at: plus(inCohort, 1), source: 'stripe' },
        { user_id: 'late', at: plus(inCohort, 20), source: 'apple' },
        { user_id: 'young', at: daysAgo(4), source: 'stripe' },
      ],
      payingNow: 2,
      now: NOW,
    });
    expect(r.rolling).toMatchObject({ signups: 4, paid: 1, checkout: 2 });
    expect(r.target).toBe(0.04);
    expect(r.payingNow).toBe(2);
    expect(r.paidEver).toBe(3);
    // Newest payment first; the App Store payer keeps its source.
    expect(r.payers).toEqual([
      { cohort: '2026-12', daysToPay: 1, source: 'stripe' },
      { cohort: '2026-11', daysToPay: 20, source: 'apple' },
      { cohort: '2026-11', daysToPay: 1, source: 'stripe' },
    ]);
  });

  it('a payment counts as opening checkout, even without a supporters row (App Store)', () => {
    const at = daysAgo(40);
    const r = computeUpgrades({
      users: [{ id: 'ios', created_at: at }],
      checkouts: [],
      payments: [{ user_id: 'ios', at: plus(at, 3), source: 'apple' }],
      payingNow: 1,
      now: NOW,
    });
    expect(r.rolling).toMatchObject({ signups: 1, checkout: 1, paid: 1 });
  });

  it('monthly cohorts count only accounts old enough for the window, newest month first', () => {
    const r = computeUpgrades({
      users: [
        { id: 'a', created_at: '2026-12-02T10:00:00.000Z' },
        { id: 'b', created_at: '2026-12-27T10:00:00.000Z' },
        { id: 'c', created_at: '2026-11-03T10:00:00.000Z' },
      ],
      checkouts: [],
      payments: [
        { user_id: 'a', at: '2026-12-04T10:00:00.000Z', source: 'stripe' },
        { user_id: 'b', at: '2026-12-28T10:00:00.000Z', source: 'stripe' },
      ],
      payingNow: 2,
      now: NOW,
    });
    expect(r.months.map((m) => m.cohort)).toEqual(['2026-12', '2026-11']);
    // b paid but is 2 days old: in paidEver, not yet in the 14-day count.
    expect(r.months[0]).toMatchObject({ signups: 2, matured: 1, paid: 1, checkout: 1, paidEver: 2 });
    expect(r.months[1]).toMatchObject({ signups: 1, matured: 1, paid: 0, paidEver: 0 });
  });

  it('ignores payments from accounts it does not know (the owner, guests)', () => {
    const r = computeUpgrades({
      users: [],
      checkouts: [],
      payments: [{ user_id: 'owner', at: daysAgo(3), source: 'stripe' }],
      payingNow: 0,
      now: NOW,
    });
    expect(r.payers).toEqual([]);
    expect(r.paidEver).toBe(0);
  });
});
