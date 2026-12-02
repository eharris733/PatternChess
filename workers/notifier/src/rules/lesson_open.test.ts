import { describe, expect, it } from 'vitest';
import type { CandidateFacts } from '../facts/types';
import { decide, ruleContext } from './index';
import { lessonOpenRule } from './lesson_open';
import type { DecisionExtras } from './types';

// Feature 12: the lesson_open rule (facts/lesson.ts decides which lesson is open).

const H = 3_600_000;
const D = 24 * H;
// Tuesday 2026-11-24 18:00 in New York (EST, UTC-5): the send hour below.
const NOW = new Date('2026-11-24T23:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

function facts(over: Partial<CandidateFacts> = {}): CandidateFacts {
  return {
    id: 'u1',
    created_at: ago(30 * D),
    email_reminders: 'daily',
    email_reports: 'weekly',
    email_hour: 18,
    email_hour_source: 'user',
    email_unsub_token: 'tok',
    current_streak_days: 0,
    last_drill_local_date: '2026-11-24', // trained today: no daily_plan / streak email competes
    contact_email: null,
    contact_email_verified_at: null,
    streak_freezes: 0,
    positions_goal: 10,
    games_goal: 1,
    auth_email: 'player@example.com',
    display_name: 'Ada Lovelace',
    lichess_username: null,
    chesscom_username: null,
    timezone: 'America/New_York',
    locale: null,
    events_state: null,
    events_country: null,
    due_now: 4,
    live_total: 20,
    last_trained: ago(2 * H),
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

const OPEN: DecisionExtras = {
  lessonOpen: { slug: 'caro-kann-foundations', day: 2, lastDoneLocalDate: '2026-11-22' },
  sentKeys: new Set(),
};

const check = (f: CandidateFacts, extras: DecisionExtras) => lessonOpenRule.check(ruleContext(f, NOW, extras));

describe('lesson_open', () => {
  it('fires once per lesson, with its dedupe key and meta', () => {
    expect(check(facts(), OPEN)).toEqual({
      kind: 'lesson_open',
      dedupeKey: 'lesson:caro-kann-foundations:2',
      meta: { slug: 'caro-kann-foundations', day: 2 },
    });
    expect(check(facts(), { ...OPEN, sentKeys: new Set(['lesson:caro-kann-foundations:2']) })).toBeNull();
    // The next lesson is a new key.
    expect(
      check(facts(), { lessonOpen: { ...OPEN.lessonOpen!, day: 3 }, sentKeys: new Set(['lesson:caro-kann-foundations:2']) })?.dedupeKey,
    ).toBe('lesson:caro-kann-foundations:3');
  });

  it('never fires without an open lesson (no course, hidden course, finished, supporter day for a free player)', () => {
    expect(check(facts(), {})).toBeNull();
    expect(check(facts(), { sentKeys: new Set() })).toBeNull();
  });

  it('waits when a lesson was finished today', () => {
    expect(check(facts(), { ...OPEN, lessonOpen: { ...OPEN.lessonOpen!, lastDoneLocalDate: '2026-11-24' } })).toBeNull();
    // Yesterday's lesson: today's reminder goes.
    expect(check(facts(), { ...OPEN, lessonOpen: { ...OPEN.lessonOpen!, lastDoneLocalDate: '2026-11-23' } })).not.toBeNull();
  });

  it('respects reminders off and the unanswered cap', () => {
    expect(check(facts({ email_reminders: 'off' }), OPEN)).toBeNull();
    expect(check(facts({ unanswered: 6 }), OPEN)).toBeNull();
    expect(check(facts({ unanswered: 5 }), OPEN)).not.toBeNull();
  });

  it('needs course activity (a lesson or training) in the last 14 local days', () => {
    const lesson = (lastDoneLocalDate: string | null): DecisionExtras => ({ ...OPEN, lessonOpen: { ...OPEN.lessonOpen!, lastDoneLocalDate } });
    const neverTrained = facts({ last_drill_local_date: null, last_trained: null });
    // Today is 2026-11-24.
    expect(check(neverTrained, lesson('2026-11-10'))).not.toBeNull(); // 14 days
    expect(check(neverTrained, lesson('2026-11-09'))).toBeNull(); // 15 days: a long-gone follower, no backlog on deploy
    expect(check(neverTrained, lesson(null))).toBeNull();
    // Training counts too: trained 10 days ago, no lesson finished yet.
    const trained10 = facts({ last_drill_local_date: '2026-11-14', last_trained: ago(10 * D) });
    expect(check(trained10, lesson(null))).not.toBeNull();
    // Trained 20 days ago (inside the win-back window) and the last lesson as old: nothing.
    const trained20 = facts({ last_drill_local_date: '2026-11-04', last_trained: ago(20 * D) });
    expect(check(trained20, lesson('2026-11-04'))).toBeNull();
    expect(check(trained20, lesson('2026-11-21'))).not.toBeNull(); // a recent lesson keeps them in
  });

  it('never reaches players past the win-back sequence, whatever their lessons', () => {
    // Last training 28 local days ago (> WINBACK_LAST_DAY = 27): nothing until they train again.
    const gone = facts({ last_drill_local_date: '2026-10-27', last_trained: ago(28 * D) });
    expect(check(gone, { ...OPEN, lessonOpen: { ...OPEN.lessonOpen!, lastDoneLocalDate: '2026-11-22' } })).toBeNull();
    // Day 27 is still inside it.
    const day27 = facts({ last_drill_local_date: '2026-10-28', last_trained: ago(27 * D) });
    expect(check(day27, { ...OPEN, lessonOpen: { ...OPEN.lessonOpen!, lastDoneLocalDate: '2026-11-22' } })).not.toBeNull();
  });

  it('goes out at the send hour only, through decide()', () => {
    const d = decide(facts(), NOW, OPEN);
    expect(d.kind).toBe('lesson_open');
    expect(d.dedupeKey).toBe('lesson:caro-kann-foundations:2');
    expect(d.meta).toEqual({ slug: 'caro-kann-foundations', day: 2 });
    expect(decide(facts({ email_hour: 9 }), NOW, OPEN).kind).toBeNull();
  });
});
