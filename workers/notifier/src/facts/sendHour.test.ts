import { beforeEach, describe, expect, it } from 'vitest';
import { openTestD1, type TestD1 } from '../../../../functions/_shared/rpc/testD1';
import { decide } from '../rules/index';
import { isSendHour, sendHourFor } from '../rules/sendHour';
import { localTime } from '../rules/time';
import type { CandidateFacts } from './types';
import {
  learnedHourWrites,
  learnSendHour,
  persistLearnedHours,
  PERSIST_UTC_HOUR,
  sendHourLoader,
} from './sendHour';

const H = 3_600_000;
const D = 24 * H;

/** ISO instants for `days` consecutive days at local hh:mm in `tz`, ending the day before `end` (local). */
function localStarts(tz: string, days: number, hh: number, mm: number, end = '2026-11-24'): string[] {
  const out: string[] = [];
  const [y, m, d] = end.split('-').map(Number);
  for (let i = 1; i <= days; i++) {
    // Find the UTC instant whose wall clock in tz is the target: try offsets -14..+14 h.
    const target = Date.UTC(y, m - 1, d - i, hh, mm);
    for (let off = -14; off <= 14; off++) {
      const t = new Date(target - off * H);
      const lt = localTime(t, tz);
      const want = new Date(target).toISOString().slice(0, 10);
      if (lt.today === want && lt.hour === hh) {
        out.push(t.toISOString());
        break;
      }
    }
  }
  return out;
}

describe('learnSendHour', () => {
  it('sends an hour before the usual first session of the day', () => {
    expect(learnSendHour(localStarts('America/New_York', 10, 19, 30), 'America/New_York')).toBe(18);
    expect(learnSendHour(localStarts('Europe/Madrid', 8, 8, 5), 'Europe/Madrid')).toBe(7);
  });

  it('needs at least five training days', () => {
    expect(learnSendHour(localStarts('UTC', 4, 12, 0), 'UTC')).toBeNull();
    expect(learnSendHour(localStarts('UTC', 5, 12, 0), 'UTC')).toBe(11);
  });

  it('is null without a habit (no three-hour window holds 40% of the days)', () => {
    const scattered = [6, 9, 12, 15, 18, 21, 8, 14, 20, 11].flatMap((h, i) => localStarts('UTC', 1, h, 0, `2026-11-${String(24 - i).padStart(2, '0')}`));
    expect(scattered).toHaveLength(10);
    expect(learnSendHour(scattered, 'UTC')).toBeNull();
  });

  it('finds a peak that straddles an hour boundary', () => {
    const starts = [
      ...localStarts('UTC', 3, 19, 50, '2026-11-24'),
      ...localStarts('UTC', 3, 20, 10, '2026-11-20'),
      ...localStarts('UTC', 2, 9, 0, '2026-11-15'),
    ];
    // 19 and 20 tie on score (2·3 + 3); more starts breaks no tie, the earlier hour wins.
    expect(learnSendHour(starts, 'UTC')).toBe(18);
  });

  it('never picks a night hour', () => {
    expect(learnSendHour(localStarts('UTC', 10, 2, 0), 'UTC')).toBeNull();
    expect(learnSendHour(localStarts('UTC', 10, 6, 30), 'UTC')).toBeNull(); // would be 05:00
    expect(learnSendHour(localStarts('UTC', 10, 7, 0), 'UTC')).toBe(6);
    expect(learnSendHour(localStarts('UTC', 10, 23, 15), 'UTC')).toBe(22);
  });

  it('keeps the local hour across a DST change (New York, 2026-11-01)', () => {
    // 19:30 local every day from 2026-10-20 to 2026-11-12: 23:30 UTC in EDT, 00:30 UTC in EST.
    const starts = localStarts('America/New_York', 24, 19, 30, '2026-11-13');
    const utcHours = new Set(starts.map((s) => new Date(s).getUTCHours()));
    expect(utcHours).toEqual(new Set([23, 0]));
    expect(learnSendHour(starts, 'America/New_York')).toBe(18);
  });

  it('reads each start in the player timezone (the same instants, different zones)', () => {
    const starts = localStarts('UTC', 10, 12, 0);
    expect(learnSendHour(starts, 'UTC')).toBe(11);
    expect(learnSendHour(starts, 'Asia/Tokyo')).toBe(20); // 21:00 JST
    expect(learnSendHour(starts, 'Not/AZone')).toBe(11); // invalid zone = UTC
  });
});

function facts(over: Partial<CandidateFacts> = {}): CandidateFacts {
  return {
    id: 'u1',
    created_at: '2026-10-01T00:00:00.000Z',
    email_reminders: 'daily',
    email_reports: 'weekly',
    email_hour: 18,
    email_hour_source: 'default',
    email_unsub_token: 'tok',
    current_streak_days: 0,
    last_drill_local_date: '2026-11-20',
    contact_email: null,
    contact_email_verified_at: null,
    streak_freezes: 0,
    positions_goal: 10,
    games_goal: 1,
    auth_email: 'player@example.com',
    display_name: 'Ada',
    lichess_username: null,
    chesscom_username: null,
    timezone: 'America/New_York',
    locale: null,
    events_state: null,
    events_country: null,
    due_now: 5,
    live_total: 20,
    last_trained: '2026-11-20T23:00:00.000Z',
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

describe('sendHourFor / isSendHour', () => {
  it("'user' always wins over a learned hour", () => {
    expect(sendHourFor({ f: facts({ email_hour: 7, email_hour_source: 'user' }), extras: { sendHour: { learnedHour: 20 } } })).toBe(7);
  });
  it("'default' and 'auto' use the learned hour, else email_hour", () => {
    expect(sendHourFor({ f: facts({ email_hour_source: 'default' }), extras: { sendHour: { learnedHour: 9 } } })).toBe(9);
    expect(sendHourFor({ f: facts({ email_hour: 12, email_hour_source: 'auto' }), extras: { sendHour: { learnedHour: 9 } } })).toBe(9);
    expect(sendHourFor({ f: facts({ email_hour: 12, email_hour_source: 'auto' }), extras: { sendHour: { learnedHour: null } } })).toBe(12);
    expect(sendHourFor({ f: facts({ email_hour: 18 }), extras: {} })).toBe(18);
  });
  it('isSendHour compares the local hour', () => {
    const now = new Date('2026-11-24T14:00:00.000Z'); // 09:00 New York
    const local = localTime(now, 'America/New_York');
    expect(isSendHour({ f: facts(), extras: { sendHour: { learnedHour: 9 } }, local })).toBe(true);
    expect(isSendHour({ f: facts(), extras: {}, local })).toBe(false);
  });

  it('daily_plan goes out at the learned hour, not at email_hour', () => {
    const at9 = new Date('2026-11-24T14:00:00.000Z'); // Tue 09:00 New York
    const at18 = new Date('2026-11-24T23:00:00.000Z'); // Tue 18:00 New York
    const extras = { sendHour: { learnedHour: 9 } };
    expect(decide(facts(), at9, extras).kind).toBe('daily_plan');
    expect(decide(facts(), at18, extras).kind).toBeNull();
    expect(decide(facts({ email_hour_source: 'user' }), at18, extras).kind).toBe('daily_plan');
    expect(decide(facts({ email_hour_source: 'user' }), at9, extras).kind).toBeNull();
  });

  it('weekly_report still lands on the local Sunday, at the learned hour', () => {
    // Sat 2026-11-28 21:00 New York = Sun 02:00 UTC; Sun 2026-11-29 09:00 New York = 14:00 UTC.
    const extras = { sendHour: { learnedHour: 21 } };
    const satEvening = new Date('2026-11-29T02:00:00.000Z');
    const sunMorning = new Date('2026-11-29T14:00:00.000Z');
    const sunEvening = new Date('2026-11-30T02:00:00.000Z');
    expect(decide(facts({ due_now: 0 }), satEvening, extras).kind).toBeNull();
    expect(decide(facts({ due_now: 0 }), sunEvening, extras).kind).toBe('weekly_report');
    expect(decide(facts({ due_now: 0 }), sunMorning, { sendHour: { learnedHour: 9 } }).kind).toBe('weekly_report');
    // Tokyo: Sunday 09:00 JST is Saturday 00:00 UTC; the local day decides.
    const tokyoSun9 = new Date('2026-11-29T00:00:00.000Z');
    expect(decide(facts({ due_now: 0, timezone: 'Asia/Tokyo' }), tokyoSun9, { sendHour: { learnedHour: 9 } }).kind).toBe('weekly_report');
  });
});

describe('learnedHourWrites', () => {
  it('skips user-picked, unchanged and unknown hours, groups the rest by hour', () => {
    const rows = [
      { id: 'a', email_hour: 18, email_hour_source: 'default' },
      { id: 'b', email_hour: 18, email_hour_source: 'user' },
      { id: 'c', email_hour: 9, email_hour_source: 'auto' },
      { id: 'd', email_hour: 18, email_hour_source: 'default' },
      { id: 'e', email_hour: 18, email_hour_source: 'auto' },
      { id: 'f', email_hour: 18, email_hour_source: 'default' },
    ];
    const learned = new Map([
      ['a', { learnedHour: 9 }],
      ['b', { learnedHour: 9 }],
      ['c', { learnedHour: 9 }],
      ['d', { learnedHour: null }],
      ['e', { learnedHour: 20 }],
    ]);
    expect(learnedHourWrites(rows, learned)).toEqual(new Map([[9, ['a']], [20, ['e']]]));
  });
});

describe('the SQL (real D1 schema)', () => {
  let db: TestD1;
  const NOW = new Date(Date.UTC(2026, 10, 24, PERSIST_UTC_HOUR, 0, 0));
  let n = 0;

  function addUser(id: string, profile: Record<string, unknown> = {}) {
    db.sqlite
      .prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)')
      .run(id, id, `${id}@example.com`, '2026-09-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z');
    const row: Record<string, unknown> = {
      id,
      timezone: 'America/New_York',
      email_hour: 18,
      email_opt_in: 1,
      email_unsub_token: `tok-${id}`,
      referral_code: `ref${id}`,
      ...profile,
    };
    const cols = Object.keys(row);
    db.sqlite
      .prepare(`INSERT INTO profiles (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
      .run(...cols.map((c) => row[c] as string | number | null));
  }

  function addSession(userId: string, startedAt: string) {
    const local = localTime(new Date(startedAt), 'America/New_York').today;
    db.sqlite
      .prepare('INSERT INTO training_sessions (id, user_id, started_at, local_date) VALUES (?, ?, ?, ?)')
      .run(`s${++n}`, userId, startedAt, local);
  }

  beforeEach(async () => {
    db = await openTestD1();
  });

  it('counts the first session of each local day, within the lookback', async () => {
    addUser('u1');
    for (const s of localStarts('America/New_York', 6, 7, 30)) {
      addSession('u1', s);
      // A later session the same day never moves the habit.
      addSession('u1', new Date(Date.parse(s) + 12 * H).toISOString());
    }
    // Old sessions (outside the 60-day window) don't count.
    for (const s of localStarts('America/New_York', 10, 20, 0, '2026-08-01')) addSession('u1', s);
    const out = await sendHourLoader.load(db, [facts({ id: 'u1' })], NOW);
    expect(out.get('u1')).toEqual({ learnedHour: 6 });
  });

  it('batches over more than 90 players and skips players with no sessions', async () => {
    const ids = Array.from({ length: 95 }, (_, i) => `p${i}`);
    for (const id of ids) addUser(id);
    for (const s of localStarts('America/New_York', 5, 12, 0)) addSession('p94', s);
    const out = await sendHourLoader.load(
      db,
      ids.map((id) => facts({ id })),
      NOW,
    );
    expect(out.size).toBe(1);
    expect(out.get('p94')).toEqual({ learnedHour: 11 });
  });

  it('persists once a day, as auto, never over a user pick', async () => {
    addUser('a');
    addUser('b', { email_hour: 7, email_hour_source: 'user' });
    addUser('c', { email_opt_in: 0 });
    addUser('d');
    for (const id of ['a', 'b', 'c']) for (const s of localStarts('America/New_York', 6, 10, 0)) addSession(id, s);
    const hour = (id: string) =>
      db.sqlite.prepare('SELECT email_hour AS h, email_hour_source AS s FROM profiles WHERE id = ?').get(id);

    expect(await persistLearnedHours(db, new Date(NOW.getTime() + H))).toBe(0);
    expect(hour('a')).toEqual({ h: 18, s: 'default' });

    expect(await persistLearnedHours(db, NOW)).toBe(1);
    expect(hour('a')).toEqual({ h: 9, s: 'auto' });
    expect(hour('b')).toEqual({ h: 7, s: 'user' });
    expect(hour('c')).toEqual({ h: 18, s: 'default' });
    expect(hour('d')).toEqual({ h: 18, s: 'default' });
    // Unchanged on the next day's run.
    expect(await persistLearnedHours(db, new Date(NOW.getTime() + D))).toBe(0);
  });
});
