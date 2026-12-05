import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openTestD1, type TestD1 } from '../../../../functions/_shared/rpc/testD1';
import { decide } from '../rules/index';
import { candidateFacts } from './core';
import type { LoaderRow } from './types';
import { leftAt, winbackDecisionLoader, winbackLoader } from './winback';

// facts/winback.ts against the real D1 schema.

const H = 3_600_000;
const D = 24 * H;
// Thursday 2026-11-12 18:00 in New York.
const NOW = new Date('2026-11-12T23:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

let db: TestD1;
let n = 0;

function addUser(id: string, profile: Record<string, unknown> = {}) {
  db.sqlite.prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)').run(id, id, `${id}@x.io`, ago(90 * D), ago(90 * D));
  const row: Record<string, unknown> = {
    id,
    created_at: ago(90 * D),
    timezone: 'America/New_York',
    email_unsub_token: `${id.slice(0, 8)}-0000-4000-8000-000000000000`,
    referral_code: `c${id.slice(1, 8)}`,
    ...profile,
  };
  const cols = Object.keys(row);
  db.sqlite.prepare(`INSERT INTO profiles (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => row[c] as string | number | null));
}

function addBlunder(userId: string, over: Record<string, unknown> = {}) {
  const row: Record<string, unknown> = {
    id: `b${++n}`,
    user_id: userId,
    fen: `fen-${n}`,
    move_number: 10,
    played_move: 'e2e4',
    eval_before: 0,
    eval_after: -300,
    eval_swing: 300,
    side_to_move: 'white',
    kind: 'tactic',
    created_at: ago(30 * D),
    next_drill_at: ago(H),
    ...over,
  };
  const cols = Object.keys(row);
  db.sqlite.prepare(`INSERT INTO blunders (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => row[c] as string | number | null));
}

const uid = (i: number) => `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`;

beforeEach(async () => {
  db = await openTestD1();
  n = 0;
});
afterEach(() => db.close());

async function rowsFor(ids: string[], meta: Record<string, unknown> | null = null): Promise<LoaderRow[]> {
  const facts = await candidateFacts(db, NOW, null);
  return facts.filter((f) => ids.includes(f.id)).map((f) => ({ userId: f.id, facts: f, decision: { ...decide(f, NOW), meta }, kind: 'winback' }));
}

describe('winbackDecisionLoader', () => {
  it('covers every player who has trained', async () => {
    const A = uid(1);
    const B = uid(2);
    addUser(A, { last_drill_local_date: '2026-11-07' });
    addUser(B);
    const facts = await candidateFacts(db, NOW, null);
    const m = await winbackDecisionLoader.load(db, facts, NOW);
    expect(m.get(A)).toEqual({ lastTrainedLocal: '2026-11-07', daysAway: 5, lastStep: 0, lastStepAt: null });
    expect(m.has(B)).toBe(false);
  });

  it('reads the steps already sent in this lapse only, and when the last one went out', async () => {
    const A = uid(1);
    addUser(A, { last_drill_local_date: '2026-11-07' });
    const send = (key: string, at: string) =>
      db.sqlite
        .prepare("INSERT INTO email_sends (user_id, kind, to_email, sent_at, dedupe_key) VALUES (?, 'winback', 'a@x.io', ?, ?)")
        .run(A, at, key);
    send('winback:2026-10-01:3', ago(40 * D)); // an older lapse: ignored
    send('winback:2026-11-07:1', ago(2 * D));
    const m = await winbackDecisionLoader.load(db, await candidateFacts(db, NOW, null), NOW);
    expect(m.get(A)).toMatchObject({ lastStep: 1, lastStepAt: ago(2 * D) });
  });
});

describe('winbackLoader', () => {
  it('counts the queue now vs when they left, new positions since, and near-mastery', async () => {
    const A = uid(1);
    // Last trained 2026-11-02 at 15:00 New York.
    addUser(A, { last_drill_local_date: '2026-11-02' });
    const left = '2026-11-02T20:00:00.000Z';
    addBlunder(A, { last_drilled_at: left, next_drill_at: '2026-11-01T00:00:00.000Z' }); // due then and now
    addBlunder(A, { next_drill_at: '2026-11-05T00:00:00.000Z' }); // came due since
    addBlunder(A, { created_at: '2026-11-08T00:00:00.000Z', next_drill_at: '2026-11-08T00:00:00.000Z' }); // new since, due
    addBlunder(A, { cycle_number: 3, next_drill_at: ago(-5 * D) }); // near mastery, not due
    addBlunder(A, { cycle_number: 3, next_drill_at: ago(D) }); // near mastery, due
    addBlunder(A, { cycle_number: 4, next_drill_at: ago(-40 * D) }); // mastered
    addBlunder(A, { kind: 'opening', next_drill_at: ago(D) }); // openings never count in the queue
    addBlunder(A, { retired_at: ago(D) }); // retired: nothing
    const rows = await rowsFor([A], { step: 3 });
    expect(leftAt(rows[0].facts)).toBe(left);
    const m = await winbackLoader.load(db, rows, NOW);
    expect(m.get(A)).toEqual({
      step: 3,
      daysAway: 10,
      queueNow: 4, // b1, b2, b3, b5
      queueWhenLeft: 1,
      newSinceLeft: 1,
      nearMastery: 2,
      nearMasteryDue: 1,
      mastered: 1,
    });
  });

  it('uses the end of the last training day when only the streak date is known', async () => {
    const A = uid(1);
    addUser(A, { last_drill_local_date: '2026-11-07' });
    addBlunder(A, { next_drill_at: '2026-11-07T12:00:00.000Z' });
    const [row] = await rowsFor([A]);
    expect(leftAt(row.facts)).toBe('2026-11-07T23:59:59.999Z');
    // No meta (an admin preview): the step comes from the days away.
    expect((await winbackLoader.load(db, [row], NOW)).get(A)).toMatchObject({ step: 2, daysAway: 5, queueWhenLeft: 1 });
  });

  it('batches over more than 90 players (two parameters each)', async () => {
    const ids = Array.from({ length: 95 }, (_, i) => uid(i + 1));
    for (const id of ids) {
      addUser(id, { last_drill_local_date: '2026-11-07' });
      addBlunder(id);
    }
    const m = await winbackLoader.load(db, await rowsFor(ids), NOW);
    expect(m.size).toBe(95);
    expect([...m.values()].every((w) => w.queueNow === 1)).toBe(true);
  });

  it('skips players who never trained', async () => {
    const A = uid(1);
    addUser(A);
    addBlunder(A);
    expect((await winbackLoader.load(db, await rowsFor([A]), NOW)).size).toBe(0);
  });
});
