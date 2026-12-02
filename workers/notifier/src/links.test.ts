import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openTestD1, type TestD1 } from '../../../functions/_shared/rpc/testD1';
import { handleClick, linkSecret, safeAppPath, signClick, trackedUrl, verifyClick, withParam } from './links';
import { buildLinks } from './outbox';
import { insertSend } from './sendLog';

const SECRET = linkSecret({ ADMIN_SECRET: 'admin' });
const EMAIL = 'https://email.patternchess.com';
const ENV = (db: TestD1) => ({ DB: db, APP_URL: 'https://patternchess.com/', ADMIN_SECRET: 'admin' });

let db: TestD1;
let sendId: number;

beforeEach(async () => {
  db = await openTestD1();
  const t = '2026-11-01T00:00:00.000Z';
  db.sqlite.prepare("INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u1', 'u1', 'u1@x.io', 1, ?, ?)").run(t, t);
  db.sqlite.prepare("INSERT INTO profiles (id, email_unsub_token, referral_code) VALUES ('u1', '11111111-0000-4000-8000-000000000000', 'ru1')").run();
  sendId = (await insertSend(db, { user_id: 'u1', kind: 'daily_plan', to_email: 'u1@x.io' }))!;
});
afterEach(() => db.close());

const clicks = () => db.sqlite.prepare('SELECT send_id, user_id, link FROM email_clicks').all();
const get = (url: string, method = 'GET') => handleClick(new Request(url, { method }), new URL(url), ENV(db));

describe('tracked links', () => {
  it('signs the send, key and path; LINK_SECRET wins over ADMIN_SECRET', () => {
    expect(signClick(SECRET, 1, 'train', '/training')).toBe(signClick(SECRET, 1, 'train', '/training'));
    expect(signClick(SECRET, 1, 'train', '/training')).not.toBe(signClick(SECRET, 2, 'train', '/training'));
    expect(signClick(SECRET, 1, 'train', '/training')).not.toBe(signClick(SECRET, 1, 'drill', '/training'));
    expect(signClick(SECRET, 1, 'train', '/training')).not.toBe(signClick(SECRET, 1, 'train', '/dashboard'));
    expect(linkSecret({ LINK_SECRET: 'l', ADMIN_SECRET: 'a' })).not.toBe(linkSecret({ ADMIN_SECRET: 'a' }));
  });

  it('buildLinks routes app links through /r/ when the send has an id', () => {
    const links = buildLinks({ app: 'https://patternchess.com', email: EMAIL }, 'daily_plan', 'tok', undefined, { sendId: 9, secret: SECRET });
    expect(links.train).toMatch(new RegExp(`^${EMAIL}/r/9/train\\?to=%2Ftraining%3Futm_source%3Demail`));
    expect(links.app('drill', '/training?b=abc')).toContain('/r/9/drill?to=%2Ftraining%3Fb%3Dabc%26utm_source');
    expect(links.settings).toBe(`${EMAIL}/settings?t=tok`);
    expect(links.sendId).toBe(9);
    const plain = buildLinks({ app: 'https://patternchess.com', email: EMAIL }, 'daily_plan', 'tok');
    expect(plain.train).toBe('https://patternchess.com/training?utm_source=email&utm_medium=email&utm_campaign=daily_plan&utm_content=train');
    expect(plain.sendId).toBeNull();
  });

  it('a good signature records one click and redirects with ev=<sendId>', async () => {
    const url = trackedUrl(EMAIL, SECRET, sendId, 'train', '/training?utm_source=email&utm_campaign=daily_plan');
    const res = await get(url);
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe(`https://patternchess.com/training?utm_source=email&utm_campaign=daily_plan&ev=${sendId}`);
    expect(clicks()).toEqual([{ send_id: sendId, user_id: 'u1', link: 'train' }]);
  });

  it('keeps a #fragment after the added ev param', () => {
    expect(withParam('/openings?x=1#leaks', 'ev', '5')).toBe('/openings?x=1&ev=5#leaks');
  });

  it('a bad or missing signature goes to the app home without a row', async () => {
    const good = new URL(trackedUrl(EMAIL, SECRET, sendId, 'train', '/training'));
    const forged = new URL(good);
    forged.searchParams.set('s', 'AAAAAAAAAAAAAAAAAAAAAA');
    const swapped = new URL(good);
    swapped.searchParams.set('to', '/profile');
    const otherSend = new URL(good.href.replace(`/r/${sendId}/`, `/r/${sendId + 1}/`));
    const noSig = new URL(good);
    noSig.searchParams.delete('s');
    for (const u of [forged, swapped, otherSend, noSig]) {
      const res = await get(u.href);
      expect(res.headers.get('Location')).toBe('https://patternchess.com/');
    }
    expect(clicks()).toEqual([]);
  });

  it('never redirects off the app', async () => {
    for (const p of ['//evil.com/x', 'https://evil.com', '/\\evil.com', '']) expect(safeAppPath(p)).toBe(false);
    const url = trackedUrl(EMAIL, SECRET, sendId, 'train', '//evil.com/x');
    expect(verifyClick(new URL(url), SECRET)).toBeNull();
    expect((await get(url)).headers.get('Location')).toBe('https://patternchess.com/');
  });

  it('HEAD (link scanners) redirects without recording', async () => {
    const res = await get(trackedUrl(EMAIL, SECRET, sendId, 'train', '/training'), 'HEAD');
    expect(res.status).toBe(302);
    expect(clicks()).toEqual([]);
  });

  it('an unknown send id is a redirect with no row', async () => {
    const res = await get(trackedUrl(EMAIL, SECRET, 999, 'train', '/training'));
    expect(res.headers.get('Location')).toBe('https://patternchess.com/training?ev=999');
    expect(clicks()).toEqual([]);
  });
});
