import { expect, it } from 'vitest';
import { DISCORD_URL } from '../src/lib/discord';
import { markJoinedDiscord, onRequestGet } from './discord';
import { openTestD1 } from './_shared/rpc/testD1';

it('/discord sends a signed-out visitor to the invite', async () => {
  const db = await openTestD1();
  const res = await onRequestGet({
    request: new Request('https://patternchess.com/discord?utm_source=email'),
    env: { DB: db, BETTER_AUTH_SECRET: 'x'.repeat(32) },
  } as unknown as Parameters<typeof onRequestGet>[0]);
  expect(res.status).toBe(302);
  expect(res.headers.get('Location')).toBe(DISCORD_URL);
});

it('marks only the signed-in player', async () => {
  const db = await openTestD1();
  for (const id of ['a', 'b']) {
    db.sqlite.prepare("INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, '2027-01-01', '2027-01-01')").run(id, id, `${id}@x.com`);
    db.sqlite.prepare("INSERT INTO profiles (id, created_at, referral_code) VALUES (?, '2027-01-01', ?)").run(id, `ref${id}`);
  }
  await markJoinedDiscord(db, 'a');
  expect(db.sqlite.prepare('SELECT id, joined_discord AS j FROM profiles ORDER BY id').all()).toMatchObject([{ id: 'a', j: 1 }, { id: 'b', j: 0 }]);
});
