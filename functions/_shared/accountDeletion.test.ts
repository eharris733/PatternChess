import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteAccount } from './accountDeletion';
import { defaultProfileRow } from './auth';
import { insertStmt } from './db';
import { openTestD1, type TestD1 } from './rpc/testD1';

let db: TestD1;
const now = () => new Date().toISOString();

function addUser(id: string) {
  db.sqlite
    .prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)')
    .run(id, id, `${id}@example.com`, now(), now());
}

const count = (table: string, col: string, id: string) =>
  Number((db.sqlite.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${col} = ?`).get(id) as { n: number }).n);

describe('deleteAccount', () => {
  beforeEach(async () => {
    db = await openTestD1();
    addUser('u-del');
    addUser('u-keep');
    for (const id of ['u-del', 'u-keep']) {
      await insertStmt(db, 'profiles', { ...defaultProfileRow({ id, email: `${id}@example.com` }) }).run();
      await insertStmt(db, 'games', {
        id: `g-${id}`, user_id: id, platform: 'lichess', username: id, opponent: 'x', pgn: '1. e4 *',
        external_game_id: `ext-${id}`, created_at: now(),
      }).run();
    }
  });
  afterEach(() => db.close());

  it('removes the user and everything that references them, nobody else', async () => {
    const cancel = vi.fn();
    const result = await deleteAccount(db, 'u-del', { cancelStripeSubscription: cancel });
    expect(result).toEqual({ deleted: true, stripeCanceled: false, appleSubscriptionActive: false });
    expect(cancel).not.toHaveBeenCalled();
    expect(count('user', 'id', 'u-del')).toBe(0);
    expect(count('profiles', 'id', 'u-del')).toBe(0);
    expect(count('games', 'user_id', 'u-del')).toBe(0);
    expect(count('profiles', 'id', 'u-keep')).toBe(1);
    expect(count('games', 'user_id', 'u-keep')).toBe(1);
  });

  it('cancels a Stripe subscription that still bills before deleting', async () => {
    await insertStmt(db, 'supporters', {
      user_id: 'u-del', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', status: 'active',
    }).run();
    const cancel = vi.fn(async () => {});
    const result = await deleteAccount(db, 'u-del', { cancelStripeSubscription: cancel });
    expect(cancel).toHaveBeenCalledWith('sub_1');
    expect(result.stripeCanceled).toBe(true);
    expect(count('supporters', 'user_id', 'u-del')).toBe(0);
  });

  it('deletes nothing when Stripe fails', async () => {
    await insertStmt(db, 'supporters', {
      user_id: 'u-del', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', status: 'past_due',
    }).run();
    await expect(
      deleteAccount(db, 'u-del', { cancelStripeSubscription: async () => { throw new Error('down'); } }),
    ).rejects.toThrow('down');
    expect(count('user', 'id', 'u-del')).toBe(1);
  });

  it('leaves a canceled subscription alone and reports a running App Store one', async () => {
    await insertStmt(db, 'supporters', {
      user_id: 'u-del', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', status: 'canceled',
    }).run();
    db.sqlite
      .prepare(
        `INSERT INTO apple_subscriptions (original_transaction_id, user_id, product_id, environment, last_transaction_id, expires_at, status, created_at, updated_at)
         VALUES ('1', 'u-del', 'patternchess_supporter_annual', 'Sandbox', '2', ?, 'active', ?, ?)`,
      )
      .run(new Date(Date.now() + 86_400_000).toISOString(), now(), now());
    const cancel = vi.fn();
    const result = await deleteAccount(db, 'u-del', { cancelStripeSubscription: cancel });
    expect(cancel).not.toHaveBeenCalled();
    expect(result.appleSubscriptionActive).toBe(true);
    expect(count('apple_subscriptions', 'user_id', 'u-del')).toBe(0);
  });
});
