import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { signupChannelsReport } from './signupChannels';
import { openTestD1, type TestD1 } from './testD1';

let db: TestD1;
const NEW = '2026-11-20T00:00:00.000Z';
const OLD = '2026-09-01T00:00:00.000Z';

function addUser(id: string, email: string, p: Record<string, unknown> = {}) {
  db.sqlite
    .prepare(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 0, ?, ?)`)
    .run(id, id, email, NEW, NEW);
  const row: Record<string, unknown> = { id, created_at: NEW, referral_code: id.padEnd(8, 'x'), ...p };
  const cols = Object.keys(row);
  db.sqlite
    .prepare(`INSERT INTO profiles (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .run(...cols.map((c) => row[c] as string | number | null));
}

function landingView(anon: string, referrer: string | null, at: string) {
  db.sqlite
    .prepare(`INSERT INTO funnel_events (id, anon_id, type, referrer, created_at) VALUES (?, ?, 'landing_view', ?, ?)`)
    .run(`${anon}-${at}`, anon, referrer, at);
}

beforeEach(async () => {
  db = await openTestD1();
});
afterEach(() => db.close());

describe('signupChannelsReport', () => {
  it('judges each sign-up in the window from its first touch, falling back to landing-view referrers', async () => {
    addUser('owner', 'owner@example.com', { signup_source: 'events//' });
    addUser('old', 'old@example.com', { created_at: OLD, signup_source: 'events//' });
    addUser('inv', 'inv@example.com', { referred_by: 'old' });
    addUser('utm', 'utm@example.com', { signup_source: 'events/event/otb', signup_landing_path: '/' });
    addUser('red', 'red@example.com', {
      signup_referrer: 'android-app://com.reddit.frontpage/',
      signup_landing_path: '/watch',
    });
    addUser('fun', 'fun@example.com', { anon_id: 'a-fun' });
    // Oldest visit came back from Google sign-in; the next names DuckDuckGo.
    landingView('a-fun', 'https://accounts.google.com/', '2026-11-19T00:00:00.000Z');
    landingView('a-fun', 'https://duckduckgo.com/', '2026-11-19T01:00:00.000Z');
    addUser('oth', 'oth@example.com', { signup_referrer: 'https://www.chessforums.org/t/9', signup_landing_path: '/' });
    addUser('unk', 'unk@lichess.invalid', { anon_id: 'a-unk' });
    landingView('a-unk', null, '2026-11-19T00:00:00.000Z');

    const r = await signupChannelsReport(db, '2026-11-01T00:00:00.000Z', 'owner@example.com');
    expect(r.total).toBe(6);
    expect(r.channels).toEqual([
      { channel: 'events', count: 1 },
      { channel: 'invite', count: 1 },
      { channel: 'other', count: 1 },
      { channel: 'reddit', count: 1 },
      { channel: 'search', count: 1 },
      { channel: 'unknown', count: 1 },
    ]);
    expect(r.otherSites).toEqual([{ host: 'chessforums.org', count: 1 }]);
    expect(r.landingPaths).toEqual([
      { path: '/', count: 2 },
      { path: '/watch', count: 1 },
    ]);
    expect(r.withLandingPath).toBe(3);

    const allTime = await signupChannelsReport(db, '0000');
    expect(allTime.total).toBe(8);
  });
});
