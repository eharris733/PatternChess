import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { openTestD1, type TestD1 } from '../../../functions/_shared/rpc/testD1';
import { insertSend } from './sendLog';

// 0013_email_v2.sql on a database that already has email_sends rows.

const DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../d1/migrations');
const files = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();
const V2 = '0013_email_v2.sql';

let db: TestD1;
afterEach(() => db.close());

async function upTo(name: string): Promise<TestD1> {
  const d = await openTestD1({ migrate: false });
  for (const f of files) {
    if (f >= name) break;
    d.sqlite.exec(readFileSync(join(DIR, f), 'utf8'));
  }
  return d;
}

function addUser(d: TestD1, id: string, hour = 18) {
  const t = '2026-11-01T00:00:00.000Z';
  d.sqlite.prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)').run(id, id, `${id}@x.io`, t, t);
  d.sqlite
    .prepare('INSERT INTO profiles (id, email_hour, email_unsub_token, referral_code) VALUES (?, ?, ?, ?)')
    .run(id, hour, `${id.padEnd(8, '0').slice(0, 8)}-0000-4000-8000-000000000000`, `r${id}`.slice(0, 8));
}

describe('0013_email_v2', () => {
  it('rebuilds email_sends keeping every row and id', async () => {
    expect(files).toContain(V2);
    db = await upTo(V2);
    addUser(db, 'u1');
    const ins = db.sqlite.prepare('INSERT INTO email_sends (id, user_id, kind, to_email, provider_id, sent_at) VALUES (?, ?, ?, ?, ?, ?)');
    ins.run(7, 'u1', 'welcome', 'u1@x.io', 'm7', '2026-11-02T00:00:00.000Z');
    ins.run(42, 'u1', 'daily_plan', 'u1@x.io', null, '2026-11-03T00:00:00.000Z');
    ins.run(43, 'u1', 'report', 'u1@x.io', 'm43', '2026-11-04T00:00:00.000Z');
    db.sqlite.exec(readFileSync(join(DIR, V2), 'utf8'));

    expect(db.sqlite.prepare('SELECT * FROM email_sends ORDER BY id').all()).toEqual([
      { id: 7, user_id: 'u1', kind: 'welcome', to_email: 'u1@x.io', provider_id: 'm7', sent_at: '2026-11-02T00:00:00.000Z', variant: null, meta: null, dedupe_key: null, holdout: 0, status: 'sent' },
      { id: 42, user_id: 'u1', kind: 'daily_plan', to_email: 'u1@x.io', provider_id: null, sent_at: '2026-11-03T00:00:00.000Z', variant: null, meta: null, dedupe_key: null, holdout: 0, status: 'sent' },
      { id: 43, user_id: 'u1', kind: 'report', to_email: 'u1@x.io', provider_id: 'm43', sent_at: '2026-11-04T00:00:00.000Z', variant: null, meta: null, dedupe_key: null, holdout: 0, status: 'sent' },
    ]);
    // New rows continue after the highest id.
    expect(await insertSend(db, { user_id: 'u1', kind: 'winback', to_email: 'u1@x.io' })).toBe(44);
    // The index survived the rename, and the user FK still cascades.
    const idx = db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'email_sends' ORDER BY name").all();
    expect(idx.map((r: { name: string }) => r.name)).toEqual(['email_sends_dedupe_idx', 'email_sends_kind_sent_idx', 'email_sends_user_sent_idx']);
    db.sqlite.prepare("DELETE FROM user WHERE id = 'u1'").run();
    expect(db.sqlite.prepare('SELECT count(*) AS n FROM email_sends').get()).toEqual({ n: 0 });
  });

  it('accepts the new kinds and rejects unknown ones', async () => {
    db = await openTestD1();
    addUser(db, 'u1');
    for (const kind of ['winback', 'milestone', 'streak_saved', 'lesson_open', 'confirm', 'reminder'] as const) {
      expect(await insertSend(db, { user_id: 'u1', kind: kind as never, to_email: 'x' })).toBeGreaterThan(0);
    }
    expect(() => db.sqlite.prepare("INSERT INTO email_sends (user_id, kind, to_email) VALUES ('u1', 'spam', 'x')").run()).toThrow(/CHECK/);
    expect(() => db.sqlite.prepare("INSERT INTO email_sends (user_id, kind, to_email, meta) VALUES ('u1', 'welcome', 'x', '{bad')").run()).toThrow(/CHECK/);
    expect(() => db.sqlite.prepare("INSERT INTO email_sends (user_id, kind, to_email, holdout) VALUES ('u1', 'welcome', 'x', 2)").run()).toThrow(/CHECK/);
    expect(() => db.sqlite.prepare("INSERT INTO email_sends (user_id, kind, to_email, status) VALUES ('u1', 'welcome', 'x', 'lost')").run()).toThrow(/CHECK/);
  });

  it('sends a dedupe key once per user', async () => {
    db = await openTestD1();
    addUser(db, 'u1');
    addUser(db, 'u2');
    const row = { kind: 'milestone' as const, to_email: 'x', dedupe_key: 'milestone:streak-30', meta: { milestone: 'streak-30' } };
    expect(await insertSend(db, { ...row, user_id: 'u1' })).not.toBeNull();
    expect(await insertSend(db, { ...row, user_id: 'u1' })).toBeNull();
    expect(await insertSend(db, { ...row, user_id: 'u2' })).not.toBeNull();
    // No key: repeatable.
    expect(await insertSend(db, { user_id: 'u1', kind: 'daily_plan', to_email: 'x' })).not.toBeNull();
    expect(await insertSend(db, { user_id: 'u1', kind: 'daily_plan', to_email: 'x' })).not.toBeNull();
    expect(db.sqlite.prepare("SELECT meta FROM email_sends WHERE user_id = 'u1' AND kind = 'milestone'").get()).toEqual({
      meta: '{"milestone":"streak-30"}',
    });
  });

  it('adds email_clicks (cascading from the send), email_notes and the profile columns', async () => {
    db = await openTestD1();
    addUser(db, 'u1');
    addUser(db, 'u2', 7);
    const id = await insertSend(db, { user_id: 'u1', kind: 'daily_plan', to_email: 'x' });
    db.sqlite.prepare("INSERT INTO email_clicks (send_id, user_id, link) VALUES (?, 'u1', 'train')").run(id);
    db.sqlite.prepare('DELETE FROM email_sends WHERE id = ?').run(id);
    expect(db.sqlite.prepare('SELECT count(*) AS n FROM email_clicks').get()).toEqual({ n: 0 });

    db.sqlite.prepare("INSERT INTO email_notes (user_id, week_start, body, source) VALUES ('u1', '2026-11-30', 'Nice week.', 'claude')").run();
    expect(() => db.sqlite.prepare("INSERT INTO email_notes (user_id, week_start, body, source) VALUES ('u1', '2026-11-30', 'x', 'template')").run()).toThrow(/UNIQUE|PRIMARY/);
    expect(() => db.sqlite.prepare("INSERT INTO email_notes (user_id, week_start, body, source) VALUES ('u1', '2026-12-07', 'x', 'gpt')").run()).toThrow(/CHECK/);

    expect(db.sqlite.prepare("SELECT locale, email_hour_source FROM profiles WHERE id = 'u1'").get()).toEqual({ locale: null, email_hour_source: 'default' });
    db.sqlite.prepare("UPDATE profiles SET locale = 'es' WHERE id = 'u1'").run();
    expect(() => db.sqlite.prepare("UPDATE profiles SET locale = 'fr' WHERE id = 'u1'").run()).toThrow(/CHECK/);
    expect(() => db.sqlite.prepare("UPDATE profiles SET email_hour_source = 'guess' WHERE id = 'u1'").run()).toThrow(/CHECK/);
  });

  it('marks a non-default email hour as the player\'s pick', async () => {
    db = await upTo(V2);
    addUser(db, 'u1');
    addUser(db, 'u2', 7);
    db.sqlite.exec(readFileSync(join(DIR, V2), 'utf8'));
    expect(db.sqlite.prepare('SELECT id, email_hour_source AS s FROM profiles ORDER BY id').all()).toEqual([
      { id: 'u1', s: 'default' },
      { id: 'u2', s: 'user' },
    ]);
  });
});
