import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openTestD1, type TestD1 } from '../../../functions/_shared/rpc/testD1';
import { buildLinks } from './outbox';
import { handlePause, pauseUrl } from './pause';

// /pause?t= (win-back step 4): GET asks, POST turns reminders off.

const TOKEN = '11111111-0000-4000-8000-000000000000';
const BASES = { app: 'https://patternchess.com', email: 'https://email.patternchess.com' };
let db: TestD1;

const reminders = () =>
  db.sqlite.prepare("SELECT email_reminders r, email_reports p, email_opt_in o FROM profiles WHERE id = 'u1'").get() as { r: string; p: string; o: number };

const req = (method: string, t = TOKEN) => {
  const url = new URL(`${BASES.email}/pause?t=${t}`);
  return handlePause(new Request(url, { method }), db, url, BASES);
};

beforeEach(async () => {
  db = await openTestD1();
  const t = '2026-11-01T00:00:00.000Z';
  db.sqlite.prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)').run('u1', 'Ada', 'ada@x.io', t, t);
  db.sqlite.prepare("INSERT INTO profiles (id, referral_code, email_unsub_token) VALUES ('u1', 'cada0001', ?)").run(TOKEN);
});
afterEach(() => db.close());

describe('pause', () => {
  it('the email link is the settings token on /pause', () => {
    expect(pauseUrl(buildLinks(BASES, 'winback', TOKEN))).toBe(`${BASES.email}/pause?t=${TOKEN}`);
  });

  it('GET shows a button and changes nothing', async () => {
    const res = await req('GET');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Pause training reminders?');
    expect(html).toContain(`action="${BASES.email}/pause?t=${TOKEN}"`);
    expect(reminders().r).toBe('daily');
  });

  it('POST turns reminders off and leaves reports and the opt-in alone', async () => {
    const res = await req('POST');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Reminders paused');
    expect(html).toContain('Sunday progress report still comes');
    expect(html).toContain(`${BASES.email}/settings?t=${TOKEN}`);
    expect(reminders()).toEqual({ r: 'off', p: 'weekly', o: 1 });
    expect(await (await req('GET')).text()).toContain('already paused');
  });

  it('tokens are case-insensitive; unknown or malformed ones get the expired page', async () => {
    expect((await req('POST', TOKEN.toUpperCase())).status).toBe(200);
    expect((await req('GET', '22222222-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await req('POST', 'nope')).status).toBe(404);
    expect((await req('PUT')).status).toBe(405);
  });
});
