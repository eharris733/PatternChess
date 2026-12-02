import { describe, expect, it } from 'vitest';
import type { CandidateFacts } from '../facts/types';
import { rungCandidate, streakCandidate } from '../facts/milestones';
import { decide, ruleContext } from './index';
import { milestoneRule } from './milestone';
import { streakSavedRule } from './streak_saved';
import type { DecisionExtras } from './types';

// Features 7 and 11: the milestone and streak_saved rules.

// Thursday 2026-12-03 18:00 in New York.
const NOW = new Date('2026-12-03T23:00:00.000Z');
// Sunday 2026-12-06 18:00 in New York.
const SUNDAY = new Date('2026-12-06T23:00:00.000Z');

function facts(over: Partial<CandidateFacts> = {}): CandidateFacts {
  return {
    id: 'u1',
    created_at: '2026-09-01T00:00:00.000Z',
    email_reminders: 'daily',
    email_reports: 'weekly',
    email_hour: 18,
    email_hour_source: 'default',
    email_unsub_token: 'tok',
    current_streak_days: 10,
    last_drill_local_date: '2026-12-02',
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
    due_now: 8,
    live_total: 40,
    last_trained: '2026-12-02T20:00:00.000Z',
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

const saved = (on: string, days = 1): DecisionExtras => ({ streak: { freezeUsedOn: on, freezeDays: days }, sentKeys: new Set() });

describe('streak_saved', () => {
  it('goes out the day after freezes were spent, once, with the day in the key', () => {
    expect(decide(facts(), NOW, saved('2026-12-02'))).toMatchObject({
      kind: 'streak_saved',
      dedupeKey: 'streak_saved:2026-12-02',
      meta: { freezeUsedOn: '2026-12-02', freezeDays: 1 },
    });
    const done = { ...saved('2026-12-02'), sentKeys: new Set(['streak_saved:2026-12-02']) };
    expect(decide(facts(), NOW, done).kind).toBe('streak_at_risk');
  });

  it('a day late is fine (another email took the first day), later is not', () => {
    // Spent Dec 1, trained again Dec 2: the notice may still go on Dec 3.
    expect(decide(facts(), NOW, saved('2026-12-01')).kind).toBe('streak_saved');
    expect(decide(facts(), NOW, saved('2026-11-30')).kind).toBe('streak_at_risk');
    // Not on the day it was spent (they just saw it in the app).
    expect(streakSavedRule.check(ruleContext(facts({ last_drill_local_date: '2026-12-03' }), NOW, saved('2026-12-03')))).toBeNull();
  });

  it('only while the streak is alive, with reminders on, and with its facts', () => {
    expect(decide(facts({ last_drill_local_date: '2026-11-30' }), NOW, saved('2026-12-01')).kind).not.toBe('streak_saved');
    expect(decide(facts({ email_reminders: 'off' }), NOW, saved('2026-12-02')).kind).toBeNull();
    expect(streakSavedRule.check(ruleContext(facts(), NOW, {}))).toBeNull();
  });

  it('even when they already trained today', () => {
    expect(decide(facts({ last_drill_local_date: '2026-12-03' }), NOW, saved('2026-12-02')).kind).toBe('streak_saved');
  });
});

describe('milestone', () => {
  const list = (...ms: ReturnType<typeof streakCandidate>[]): DecisionExtras => ({ milestones: ms, sentKeys: new Set() });

  it('sends the first one not yet sent, once each', () => {
    const extras = list(streakCandidate(30, null), rungCandidate(100));
    expect(decide(facts(), NOW, extras)).toMatchObject({ kind: 'milestone', dedupeKey: 'milestone:streak-30', meta: { milestone: 'streak-30' } });
    const after = { ...extras, sentKeys: new Set(['milestone:streak-30']) };
    expect(decide(facts(), NOW, after)).toMatchObject({ dedupeKey: 'milestone:path-rung-100' });
    const both = { ...extras, sentKeys: new Set(['milestone:streak-30', 'milestone:path-rung-100']) };
    expect(decide(facts(), NOW, both).kind).not.toBe('milestone');
  });

  it('goes to the holdout group too (not a reminder), but not to players with every email kind off', () => {
    const extras = list(streakCandidate(7, null));
    expect(decide(facts({ email_reminders: 'off' }), NOW, extras).kind).toBe('milestone');
    expect(decide(facts({ email_reports: 'off' }), NOW, extras).kind).toBe('milestone');
    expect(decide(facts({ email_reminders: 'off', email_reports: 'off' }), NOW, extras).kind).toBeNull();
  });

  it('lets the weekly report have its Sunday', () => {
    const extras = list(streakCandidate(7, null));
    const sunday = facts({ last_drill_local_date: '2026-12-05', last_trained: '2026-12-05T20:00:00.000Z' });
    expect(decide(sunday, SUNDAY, extras).kind).toBe('weekly_report');
    expect(decide({ ...sunday, email_reports: 'off' }, SUNDAY, extras).kind).toBe('milestone');
  });

  it('never fires without its facts', () => {
    expect(milestoneRule.check(ruleContext(facts(), NOW, {}))).toBeNull();
    expect(milestoneRule.check(ruleContext(facts(), NOW, { milestones: [] }))).toBeNull();
  });
});
