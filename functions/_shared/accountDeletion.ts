import { appleSubscriptionUntil } from './appleIap';
import { first, run } from './db';

/**
 * Deleting an account (App Store rule 5.1.1(v): an app with sign-up must let
 * people delete their account from inside it). Order matters:
 *  1. stop billing: a Stripe subscription that still charges is canceled at
 *     once (perks end with the account, so no refund logic here); if Stripe
 *     can't be reached, nothing is deleted.
 *  2. the caller revokes every session (better-auth, sessions live in KV).
 *  3. delete the `user` row; every app table references user(id) ON DELETE
 *     CASCADE (supporter_grants.referee_id / funnel rows SET NULL).
 * An App Store subscription can't be canceled by us: the response says so and
 * the app sends the player to Apple's subscription settings.
 */

export interface DeletionDeps {
  cancelStripeSubscription: (subscriptionId: string) => Promise<void>;
  /** Takes our roles back on Discord. Best effort: it never blocks the deletion. */
  unlinkDiscord?: (userId: string) => Promise<unknown>;
}

/** Stripe statuses that can still charge. */
const BILLING_STATUSES = new Set(['active', 'trialing', 'past_due', 'unpaid', 'incomplete']);

export interface DeletionResult {
  deleted: boolean;
  stripeCanceled: boolean;
  /** An App Store subscription was running: cancel it in Settings → Apple ID → Subscriptions. */
  appleSubscriptionActive: boolean;
}

export async function deleteAccount(db: D1Database, userId: string, deps: DeletionDeps): Promise<DeletionResult> {
  const sub = await first<{ stripe_subscription_id: string | null; status: string }>(
    db,
    'SELECT stripe_subscription_id, status FROM supporters WHERE user_id = ?',
    [userId],
  );
  let stripeCanceled = false;
  if (sub?.stripe_subscription_id && BILLING_STATUSES.has(sub.status)) {
    await deps.cancelStripeSubscription(sub.stripe_subscription_id);
    stripeCanceled = true;
  }
  const appleSubscriptionActive = (await appleSubscriptionUntil(db, userId)) != null;
  await deps.unlinkDiscord?.(userId).catch((e: unknown) => console.error('[account/delete] Discord roles not removed', e));
  const meta = await run(db, 'DELETE FROM user WHERE id = ?', [userId]);
  return { deleted: (meta.changes ?? 0) > 0, stripeCanceled, appleSubscriptionActive };
}
