import {
  APPLE_PRODUCT_IDS,
  appleSubscriptionOwner,
  appleSubscriptionUntil,
  DEFAULT_BUNDLE_ID,
  ENDING_NOTIFICATIONS,
  IapError,
  transactionRow,
  upsertAppleSubscription,
  verifyAppleJws,
  type AppleTransaction,
} from '../../../_shared/appleIap';
import { getSessionUser } from '../../../_shared/auth';
import type { AppEnv } from '../../../_shared/db';
import { errorResponse, jsonResponse } from '../../../_shared/rpc/core';
import { requestDiscordSync } from '../../../_shared/rpc/discord';
import { requestSupporterThanks } from '../../../_shared/supporterThanks';

/**
 * App Store subscriptions for the iOS app (functions/_shared/appleIap.ts):
 *   POST /api/iap/apple/verify         { signedTransaction }  (signed in; the app after a purchase/restore)
 *   POST /api/iap/apple/notifications  { signedPayload }      (App Store Server Notifications V2)
 * Perks come only from here, never from the app's own say-so.
 */

type IapEnv = AppEnv & {
  /** The iOS bundle id transactions must name (default com.patternchess.app). */
  APPLE_APP_BUNDLE_ID?: string;
  /** '1' accepts Xcode's local StoreKit test signatures. Local dev only, never production. */
  APPLE_IAP_ALLOW_XCODE?: string;
};

function options(env: IapEnv) {
  return { allowXcode: env.APPLE_IAP_ALLOW_XCODE === '1' };
}

type WaitUntil = (promise: Promise<unknown>) => void;

async function verify(request: Request, env: IapEnv, waitUntil: WaitUntil): Promise<Response> {
  const user = await getSessionUser(request, env);
  if (!user) return errorResponse(401, 'unauthorized', 'Sign in required');
  const body = (await request.json().catch(() => null)) as { signedTransaction?: unknown } | null;
  if (typeof body?.signedTransaction !== 'string') return errorResponse(400, 'bad_request', 'signedTransaction is required');

  const tx = await verifyAppleJws<AppleTransaction>(body.signedTransaction, options(env));
  // The app sets appAccountToken = the PatternChess user id; a purchase made
  // for another account (or none) never turns on perks here.
  if (!tx.appAccountToken || tx.appAccountToken.toLowerCase() !== user.id.toLowerCase()) {
    return errorResponse(403, 'wrong_account', 'This purchase belongs to another PatternChess account.');
  }
  const row = transactionRow(tx, user.id, env.APPLE_APP_BUNDLE_ID || DEFAULT_BUNDLE_ID);
  const saved = await upsertAppleSubscription(env.DB, row);
  if (saved === 'other_account') {
    return errorResponse(409, 'other_account', 'This App Store subscription is linked to another PatternChess account.');
  }
  const active = (await appleSubscriptionUntil(env.DB, user.id)) != null;
  // A new Supporter gets the thank-you (once per player; the notifier decides).
  if (active) {
    waitUntil(requestSupporterThanks(env, user.id));
    waitUntil(requestDiscordSync(env, user.id));
  }
  return jsonResponse({ data: { active, expires_at: row.expires_at } });
}

interface NotificationPayload {
  notificationType?: string;
  subtype?: string;
  data?: { signedTransactionInfo?: string; bundleId?: string; environment?: string };
}

async function notifications(request: Request, env: IapEnv, waitUntil: WaitUntil): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { signedPayload?: unknown } | null;
  if (typeof body?.signedPayload !== 'string') return errorResponse(400, 'bad_request', 'signedPayload is required');
  const note = await verifyAppleJws<NotificationPayload>(body.signedPayload, options(env));
  const signedTx = note.data?.signedTransactionInfo;
  // TEST notifications and summary types carry no transaction: acknowledge.
  if (!signedTx) return jsonResponse({ data: { ok: true, ignored: note.notificationType ?? 'unknown' } });
  const tx = await verifyAppleJws<AppleTransaction>(signedTx, options(env));
  if (!(APPLE_PRODUCT_IDS as readonly string[]).includes(tx.productId)) {
    return jsonResponse({ data: { ok: true, ignored: 'product' } });
  }
  const owner =
    (await appleSubscriptionOwner(env.DB, String(tx.originalTransactionId))) ??
    // First word of a subscription we haven't seen yet: trust the token only
    // when it names a real account.
    (tx.appAccountToken &&
    (await env.DB.prepare('SELECT id FROM user WHERE id = ?').bind(tx.appAccountToken.toLowerCase()).first<{ id: string }>())?.id) ??
    null;
  if (!owner) return jsonResponse({ data: { ok: true, ignored: 'unknown_account' } });
  const status = ENDING_NOTIFICATIONS.has(note.notificationType ?? '')
    ? 'revoked'
    : note.notificationType === 'EXPIRED'
      ? 'expired'
      : undefined;
  const row = transactionRow(tx, owner, env.APPLE_APP_BUNDLE_ID || DEFAULT_BUNDLE_ID, status);
  if (status === 'revoked' && !row.revoked_at) row.revoked_at = new Date().toISOString();
  const saved = await upsertAppleSubscription(env.DB, row);
  // A purchase the app never reported (it closed mid-purchase) still gets the thank-you.
  if (saved === 'saved' && !status) waitUntil(requestSupporterThanks(env, owner));
  return jsonResponse({ data: { ok: true } });
}

export const onRequestPost: PagesFunction<IapEnv, 'action'> = async ({ request, env, params, waitUntil }) => {
  try {
    if (params.action === 'verify') return await verify(request, env, waitUntil);
    if (params.action === 'notifications') return await notifications(request, env, waitUntil);
    return errorResponse(404, 'not_found', 'Not found');
  } catch (e) {
    if (e instanceof IapError) return errorResponse(400, e.code, e.message);
    console.error('[iap/apple] failed', e instanceof Error ? e.stack ?? e.message : e);
    return errorResponse(500, 'internal', 'Something went wrong');
  }
};
