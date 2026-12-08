import { describe, expect, it } from 'vitest';
import { nextWinbackStep, winbackDecisionFor, winbackStepFor } from '../facts/winback';
import type { CandidateFacts } from '../facts/types';
import { REMINDER_KINDS, decide, ruleContext } from './index';
import { isLapsed, winbackRule } from './winback';
import type { DecisionExtras } from './types';

// Feature 4: the win-back sequence and how it shares a lapsed player's inbox
// with daily_plan / streak_at_risk / weekly_report.

const H = 3_600_000;
const D = 24 * H;
// 18:00 in New York (EST) on a given local date.
const at = (ymd: string) => new Date(`${ymd}T23:00:00.000Z`);

function facts(over: Partial<CandidateFacts> = {}): CandidateFacts {
  return {
    id: 'u1',
    created_at: '2026-09-01T00:00:00.000Z',
    email_reminders: 'daily',
    email_reports: 'off',
    email_hour: 18,
    email_hour_source: 'default',
    email_unsub_token: 'tok',
    current_streak_days: 5,
    last_drill_local_date: '2026-11-02',
    contact_email: null,
    contact_email_verified_at: null,
    streak_freezes: 0,
    positions_goal: 10,
    games_goal: 1,
    auth_email: 'ada@example.com',
    display_name: 'Ada',
    lichess_username: null,
    chesscom_username: null,
    timezone: 'America/New_York',
    locale: null,
    events_state: null,
    events_country: null,
    due_now: 12,
    live_total: 40,
    last_trained: '2026-11-02T22:00:00.000Z',
    last_any: null,
    last_reminder: null,
    last_report: null,
    last_confirm: null,
    ready_sent: 1,
    welcome_sent: 1,
    unanswered: 0,
    fresh_blunders: 0,
    ...over,
  };
}

function extrasFor(f: CandidateFacts, now: Date, sentKeys: Set<string> = new Set()): DecisionExtras {
  const w = winbackDecisionFor(f, now);
  return { sentKeys, ...(w.lastTrainedLocal ? { winback: w } : {}) };
}

const kindOn = (ymd: string, over: Partial<CandidateFacts> = {}, sent?: Set<string>) => {
  const f = facts(over);
  return decide(f, at(ymd), extrasFor(f, at(ymd), sent));
};

describe('winbackStepFor', () => {
  it('maps days away to steps 1–4 and nothing outside the sequence', () => {
    const steps = Array.from({ length: 31 }, (_, d) => winbackStepFor(d));
    expect(steps.slice(0, 2)).toEqual([null, null]);
    expect(steps.slice(2, 5)).toEqual([1, 1, 1]);
    expect(steps.slice(5, 10)).toEqual([2, 2, 2, 2, 2]);
    expect(steps.slice(10, 21).every((s) => s === 3)).toBe(true);
    expect(steps.slice(21, 28).every((s) => s === 4)).toBe(true);
    expect(steps.slice(28)).toEqual([null, null, null]);
    expect(winbackStepFor(null)).toBeNull();
  });
});

describe('winbackDecisionFor', () => {
  it('takes the later of the streak date and the last drilled position, in local time', () => {
    // 2026-11-03 02:00 UTC = 2026-11-02 21:00 in New York.
    expect(winbackDecisionFor(facts({ last_drill_local_date: '2026-10-30', last_trained: '2026-11-03T02:00:00.000Z' }), at('2026-11-07'))).toEqual({
      lastTrainedLocal: '2026-11-02',
      daysAway: 5,
    });
    expect(winbackDecisionFor(facts({ last_drill_local_date: '2026-11-04', last_trained: '2026-11-01T12:00:00.000Z' }), at('2026-11-07'))).toEqual({
      lastTrainedLocal: '2026-11-04',
      daysAway: 3,
    });
    expect(winbackDecisionFor(facts({ last_drill_local_date: null, last_trained: null }), at('2026-11-07'))).toEqual({
      lastTrainedLocal: null,
      daysAway: null,
    });
  });
});

describe('winback rule', () => {
  it('fires on step days with the lapse date and step in the key, in order', () => {
    const upTo = (n: number) => new Set(Array.from({ length: n }, (_, i) => `winback:2026-11-02:${i + 1}`));
    expect(kindOn('2026-11-04')).toMatchObject({ kind: 'winback', dedupeKey: 'winback:2026-11-02:1', meta: { step: 1 } });
    expect(kindOn('2026-11-07', {}, upTo(1))).toMatchObject({ kind: 'winback', dedupeKey: 'winback:2026-11-02:2', meta: { step: 2 } });
    expect(kindOn('2026-11-12', {}, upTo(2))).toMatchObject({ kind: 'winback', dedupeKey: 'winback:2026-11-02:3', meta: { step: 3 } });
    expect(kindOn('2026-11-23', {}, upTo(3))).toMatchObject({ kind: 'winback', dedupeKey: 'winback:2026-11-02:4', meta: { step: 4 } });
  });

  it('a late start begins at step 1, never in the middle (the 2026-12-02 backlog)', () => {
    // Nothing sent yet and already 10 or 20 days away: step 1, not 3 or 4.
    expect(kindOn('2026-11-12')).toMatchObject({ meta: { step: 1 } });
    expect(kindOn('2026-11-22')).toMatchObject({ meta: { step: 1 } });
    // Past day 27 with nothing sent: no sequence starts.
    expect(kindOn('2026-11-30').kind).toBeNull();
  });

  it('keeps WINBACK_MIN_GAP_DAYS between steps, and a started sequence finishes by day 45', () => {
    const now = at('2026-11-12').getTime();
    const w = { lastTrainedLocal: '2026-11-02', daysAway: 10, lastStep: 1 };
    // Step 1 went out yesterday (day 9): step 2 waits.
    expect(nextWinbackStep({ ...w, lastStepAt: new Date(now - D).toISOString() }, now)).toBeNull();
    expect(nextWinbackStep({ ...w, lastStepAt: new Date(now - 3 * D).toISOString() }, now)).toBe(2);
    // An hour or two of drift in the send hour still counts as 3 days.
    expect(nextWinbackStep({ ...w, lastStepAt: new Date(now - 3 * D + 2 * H).toISOString() }, now)).toBe(2);
    expect(nextWinbackStep({ ...w, daysAway: 40, lastStep: 3, lastStepAt: new Date(now - 5 * D).toISOString() }, now)).toBe(4);
    expect(nextWinbackStep({ ...w, daysAway: 46, lastStep: 3, lastStepAt: new Date(now - 5 * D).toISOString() }, now)).toBeNull();
    expect(nextWinbackStep({ ...w, lastStep: 4, lastStepAt: null }, now)).toBeNull();
  });

  it('a player who got step 2 or 3 before step 1 (launch backlog) carries on from there', () => {
    expect(kindOn('2026-11-15', {}, new Set(['winback:2026-11-02:2']))).toMatchObject({ meta: { step: 3 } });
    expect(kindOn('2026-11-25', {}, new Set(['winback:2026-11-02:3']))).toMatchObject({ meta: { step: 4 } });
  });

  it('sends each step once per lapse, and a late step inside its window', () => {
    const sent = new Set(['winback:2026-11-02:1']);
    expect(kindOn('2026-11-05', {}, sent).kind).toBeNull(); // step 1 done, step 2 not yet
    expect(kindOn('2026-11-04', {}, new Set()).kind).toBe('winback');
    expect(kindOn('2026-11-08', {}, sent)).toMatchObject({ meta: { step: 2 } }); // day 6: step 2 still
    expect(kindOn('2026-11-15', {}, sent)).toMatchObject({ meta: { step: 2 } }); // day 13: still step 2, never skipped
  });

  it('stops after step 4 until they train again, and a new lapse starts over', () => {
    const all = new Set([1, 2, 3, 4].map((s) => `winback:2026-11-02:${s}`));
    for (const day of ['2026-11-24', '2026-11-29', '2026-12-02']) expect(kindOn(day, {}, all).kind).toBeNull();
    // Trained on Dec 1: a fresh lapse, step 1 two days later.
    const back = { last_drill_local_date: '2026-12-01', last_trained: '2026-12-01T20:00:00.000Z' };
    expect(kindOn('2026-12-02', back, all).kind).toBe('streak_at_risk');
    expect(kindOn('2026-12-03', back, all)).toMatchObject({ kind: 'winback', dedupeKey: 'winback:2026-12-01:1' });
  });

  it('never for players who never trained, with reminders off, or with nothing due', () => {
    const ctx = (over: Partial<CandidateFacts>) => {
      const f = facts(over);
      return ruleContext(f, at('2026-11-04'), extrasFor(f, at('2026-11-04')));
    };
    expect(winbackRule.check(ctx({ last_drill_local_date: null, last_trained: null }))).toBeNull();
    expect(winbackRule.check(ctx({ email_reminders: 'off' }))).toBeNull();
    expect(winbackRule.check(ctx({ due_now: 0 }))).toBeNull();
    expect(winbackRule.check(ctx({ email_reminders: 'few_days' }))).not.toBeNull();
  });

  it('never fires without its facts', () => {
    expect(winbackRule.check(ruleContext(facts(), at('2026-11-04'), {}))).toBeNull();
  });
});

describe('daily_plan leaves lapsed players to win-back', () => {
  it('skips a player 2+ days away, with or without a win-back step that day', () => {
    expect(isLapsed({ extras: extrasFor(facts(), at('2026-11-04')) })).toBe(true);
    const all = new Set([1, 2, 3, 4].map((s) => `winback:2026-11-02:${s}`));
    expect(kindOn('2026-11-06', {}, new Set(['winback:2026-11-02:1'])).kind).toBeNull(); // day 4: no daily_plan
    expect(kindOn('2026-11-30', {}, all).kind).toBeNull(); // day 28: nothing at all
  });

  it('still reminds the day after training, and players who never trained', () => {
    expect(kindOn('2026-11-03', { current_streak_days: 1 }).kind).toBe('daily_plan');
    expect(kindOn('2026-11-04', { last_drill_local_date: null, last_trained: null }).kind).toBe('daily_plan');
  });

  it('keeps the old rule when the win-back facts are missing', () => {
    expect(decide(facts(), at('2026-11-06'), {}).kind).toBe('daily_plan');
  });
});

describe('a lapsed player, day by day', () => {
  /**
   * Last trained Monday 2026-11-02 (5-day streak). Runs the send hour of each
   * of the next 30 local days, logging what goes out the way email_sends
   * would (last_any, last_reminder, unanswered, dedupe keys).
   */
  function simulate(over: Partial<CandidateFacts>, days = 30): Array<[number, string]> {
    let f = facts(over);
    const sent = new Set<string>();
    const out: Array<[number, string]> = [];
    for (let day = 1; day <= days; day++) {
      const now = new Date(at('2026-11-02').getTime() + day * D);
      const d = decide(f, now, extrasFor(f, now, sent));
      if (!d.kind) continue;
      out.push([day, d.kind === 'winback' ? `${d.kind}:${(d.meta as { step: number }).step}` : d.kind]);
      if (d.dedupeKey) sent.add(d.dedupeKey);
      const iso = now.toISOString();
      f = {
        ...f,
        last_any: iso,
        ...((REMINDER_KINDS as readonly string[]).includes(d.kind) ? { last_reminder: iso, unanswered: f.unanswered + 1 } : {}),
        ...(d.kind === 'weekly_report' ? { last_report: iso } : {}),
      };
    }
    return out;
  }

  it('gets the streak nudge, then the four win-back steps, and nothing else', () => {
    expect(simulate({})).toEqual([
      [1, 'streak_at_risk'],
      [2, 'winback:1'],
      [5, 'winback:2'],
      [10, 'winback:3'],
      [21, 'winback:4'],
    ]);
  });

  it('with Sunday reports on, a step that lands on a Sunday moves to Monday', () => {
    // Nov 8, 15, 22, 29 are Sundays (days 6, 13, 20, 27).
    expect(simulate({ email_reports: 'weekly' })).toEqual([
      [1, 'streak_at_risk'],
      [2, 'winback:1'],
      [5, 'winback:2'],
      [6, 'weekly_report'],
      [10, 'winback:3'],
      [13, 'weekly_report'],
      [20, 'weekly_report'],
      [21, 'winback:4'],
      [27, 'weekly_report'],
    ]);
  });

  it('after "should I stop emailing you?" the Sunday reports stop too (28-day cap)', () => {
    // Sundays at days 34 and 41 are past REPORT_RECENT_DAYS: nothing goes out.
    const log = simulate({ email_reports: 'weekly' }, 45);
    expect(log.filter(([day]) => day > 27)).toEqual([]);
    expect(log.at(-1)).toEqual([27, 'weekly_report']);
  });

  it('before win-back the same player got a daily plan most days', () => {
    // The old rule (no win-back facts): daily for 3 days, then weekly up to 6.
    let f = facts({ current_streak_days: 1 });
    const days: number[] = [];
    for (let day = 1; day <= 30; day++) {
      const now = new Date(at('2026-11-02').getTime() + day * D);
      const d = decide(f, now, {});
      if (!d.kind) continue;
      days.push(day);
      f = { ...f, last_any: now.toISOString(), last_reminder: now.toISOString(), unanswered: f.unanswered + 1 };
    }
    expect(days).toEqual([1, 2, 3, 10, 17, 24]);
  });
});
