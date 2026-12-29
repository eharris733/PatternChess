import Stripe from 'stripe';
import type { NotifierRpc } from '../../_shared/db';
import { PERK_STATUSES, json, stripeClient, supporterBy, syncSubscriptionFor, type StripeEnv, type SyncResult } from '../../_shared/supporters';
import { requestSupporterThanks } from '../../_shared/supporterThanks';
import { bandMismatch } from '../../_shared/checkoutParams';
import { claimFounderSeat, holdLifetimeUntil, markLifetimePaid, releaseLifetime, revokeLifetimeByPaymentIntent } from '../../_shared/baronOffers';

type WebhookEnv = StripeEnv & { NOTIFIER?: NotifierRpc };

const cryptoProvider = Stripe.createSubtleCryptoProvider();

function idOf(v: string | { id: string } | null | undefined): string | null {
  if (!v) return null;
  return typeof v === 'string' ? v : v.id;
}

/**
 * Stripe webhook → `supporters`. Subscribe the endpoint to:
 *   checkout.session.completed, customer.subscription.created,
 *   customer.subscription.updated, customer.subscription.deleted,
 *   invoice.paid, invoice.payment_failed, charge.dispute.created
 * Every subscription event re-reads the subscription (syncSubscription), so
 * retries and out-of-order deliveries are harmless. A non-2xx makes Stripe retry.
 *
 * A sync that leaves the player with perks also asks the notifier for the
 * Supporter thank-you (after the response; the Worker sends it once per
 * player and only to a new Supporter, so the several events of one checkout
 * are harmless too).
 */
export const onRequestPost: PagesFunction<WebhookEnv> = async ({ request, env, waitUntil }) => {
  const signature = request.headers.get('Stripe-Signature');
  if (!signature) return json({ error: 'missing signature' }, 400);

  const stripe = stripeClient(env);
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      await request.text(),
      signature,
      env.STRIPE_WEBHOOK_SECRET,
      undefined,
      cryptoProvider,
    );
  } catch (err) {
    console.warn('[stripe] bad signature', err);
    return json({ error: 'bad signature' }, 400);
  }

  let outcome = 'ignored';
  let synced: SyncResult | null = null;
  // Whose perks just started (for the thank-you), and from what, for a founder seat.
  let started: { userId: string; source: 'stripe' | 'lifetime' } | null = null;
  const sync = async (subscriptionId: string) => {
    synced = await syncSubscriptionFor(env, stripe, subscriptionId);
    return synced.outcome;
  };
  /** A paid Lifetime checkout: record it once, and stop any subscription at the end of its paid period. */
  const lifetimePaid = async (
    session: Stripe.Checkout.Session,
    userId: string,
    live: boolean,
  ): Promise<{ outcome: string; started: { userId: string; source: 'lifetime' } }> => {
    const fresh = await markLifetimePaid(env.DB, {
      userId,
      live,
      sessionId: session.id,
      paymentIntentId: idOf(session.payment_intent),
      amountCents: session.amount_total ?? null,
      currency: session.currency ?? null,
    });
    let note = fresh ? `lifetime paid for ${userId}` : `lifetime already recorded for ${userId}`;
    const row = await supporterBy(env, 'stripe_customer_id', idOf(session.customer) ?? '');
    if (fresh && row?.stripe_subscription_id && row.user_id === userId && PERK_STATUSES.has(row.status)) {
      await stripe.subscriptions.update(row.stripe_subscription_id, { cancel_at_period_end: true });
      note += `; ${row.stripe_subscription_id} ends at period end`;
    }
    return { outcome: note, started: { userId, source: 'lifetime' } };
  };
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object;
      const subId = session.mode === 'subscription' ? idOf(session.subscription) : null;
      if (subId) outcome = await sync(subId);
      if (session.mode === 'payment' && session.metadata?.kind === 'lifetime') {
        const userId = session.metadata.user_id ?? session.client_reference_id;
        if (userId && session.payment_status === 'paid') {
          ({ outcome, started } = await lifetimePaid(session, userId, event.livemode));
        } else if (userId) {
          // A bank payment settles later (checkout.session.async_payment_succeeded): hold the place a week.
          await holdLifetimeUntil(env.DB, userId, new Date(Date.now() + 7 * 86_400_000).toISOString());
          outcome = `lifetime awaiting payment for ${userId}`;
        }
      }
      const mismatch = bandMismatch(session);
      // Logged, never blocked: a VPN discount is an acceptable leak at this scale.
      if (mismatch) console.warn(`[stripe] price band mismatch on ${session.id}: ${mismatch}`);
      break;
    }
    case 'checkout.session.async_payment_succeeded':
    case 'checkout.session.async_payment_failed': {
      const session = event.data.object;
      const userId = session.metadata?.kind === 'lifetime' ? (session.metadata.user_id ?? session.client_reference_id) : null;
      if (!userId) break;
      if (event.type === 'checkout.session.async_payment_succeeded') {
        ({ outcome, started } = await lifetimePaid(session, userId, event.livemode));
      } else {
        await releaseLifetime(env.DB, userId);
        outcome = `lifetime bank payment failed for ${userId}; place released`;
      }
      break;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      outcome = await sync(event.data.object.id);
      break;
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const subId = idOf(event.data.object.parent?.subscription_details?.subscription);
      if (subId) outcome = await sync(subId);
      break;
    }
    case 'charge.dispute.created': {
      // A chargeback on a $5 support payment ends the subscription; the
      // resulting customer.subscription.deleted event updates the row.
      const charge = await stripe.charges.retrieve(idOf(event.data.object.charge)!);
      const intentId = idOf(charge.payment_intent);
      const revoked = intentId ? await revokeLifetimeByPaymentIntent(env.DB, intentId) : null;
      if (revoked) {
        outcome = `revoked lifetime for ${revoked} after dispute`;
        break;
      }
      const customerId = idOf(charge.customer);
      const row = customerId ? await supporterBy(env, 'stripe_customer_id', customerId) : null;
      if (row?.stripe_subscription_id) {
        await stripe.subscriptions.cancel(row.stripe_subscription_id);
        outcome = `cancelled ${row.stripe_subscription_id} after dispute`;
      }
      break;
    }
  }
  const done = synced as SyncResult | null;
  if (done?.perks && done.userId) started = { userId: done.userId, source: 'stripe' };
  const now = started as { userId: string; source: 'stripe' | 'lifetime' } | null;
  if (now) {
    // The first 100 Barons get a founder call and a diagnosis; test payments count only among themselves.
    const seat = await claimFounderSeat(env.DB, { userId: now.userId, live: event.livemode, source: now.source });
    if (seat) outcome += `; founder seat ${seat}`;
    waitUntil(requestSupporterThanks(env, now.userId).then((r) => console.log(`[stripe] ${event.id}: ${r}`)));
  }
  console.log(`[stripe] ${event.type} ${event.id}: ${outcome}`);
  return json({ received: true });
};
