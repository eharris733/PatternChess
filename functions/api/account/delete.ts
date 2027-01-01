import { deleteAccount } from '../../_shared/accountDeletion';
import { linkedAppleSubject, revokeAppleAuthorization } from '../../_shared/appleRevoke';
import { getAuth, getSessionUser } from '../../_shared/auth';
import type { AppEnv } from '../../_shared/db';
import { crossSite, json, stripeClient, type StripeEnv } from '../../_shared/supporters';

/**
 * POST /api/account/delete { confirm: "DELETE", appleAuthorizationCode? } — the signed-in player deletes
 * their account and everything in it (functions/_shared/accountDeletion.ts).
 * Used by the iOS app's Account sheet (App Store rule 5.1.1(v)); works with the
 * web session cookie too. With a fresh Apple code, Sign in with Apple is revoked
 * as well (functions/_shared/appleRevoke.ts).
 */
export const onRequestPost: PagesFunction<StripeEnv & AppEnv> = async ({ request, env }) => {
  if (crossSite(request)) return json({ error: { code: 'cross_site', message: 'Cross-site request refused' } }, 403);
  const user = await getSessionUser(request, env);
  if (!user) return json({ error: { code: 'unauthorized', message: 'Sign in required' } }, 401);
  const body = (await request.json().catch(() => null)) as { confirm?: unknown; appleAuthorizationCode?: unknown } | null;
  if (body?.confirm !== 'DELETE') {
    return json({ error: { code: 'confirm_required', message: 'Send { "confirm": "DELETE" }' } }, 400);
  }

  try {
    const appleCode = typeof body.appleAuthorizationCode === 'string' ? body.appleAuthorizationCode : null;
    const appleSubject = appleCode ? await linkedAppleSubject(env.DB, user.id) : null;
    const result = await deleteAccount(env.DB, user.id, {
      cancelStripeSubscription: async (id) => {
        if (!env.STRIPE_SECRET_KEY) throw new Error('Stripe is not configured');
        await stripeClient(env).subscriptions.cancel(id);
      },
      unlinkDiscord: async (id) => env.NOTIFIER?.unlinkDiscord?.(id),
    });
    if (appleCode && appleSubject) {
      const revoked = await revokeAppleAuthorization(env, appleCode, appleSubject);
      if (revoked !== 'revoked') console.error('[account/delete] Apple token not revoked:', revoked);
    }
    // Sessions live in KV and outlive the user row: end them all (by user id,
    // since the caller's own session can no longer resolve its user).
    try {
      const ctx = await getAuth(env).$context;
      await ctx.internalAdapter.deleteUserSessions(user.id);
    } catch (e) {
      console.error('[account/delete] revoke sessions failed', e instanceof Error ? e.message : e);
    }
    return json({ data: result });
  } catch (e) {
    console.error('[account/delete] failed', user.id, e instanceof Error ? e.stack ?? e.message : e);
    return json({ error: { code: 'delete_failed', message: "We couldn't delete your account. Nothing was removed. Try again or email elliot@patternchess.com." } }, 502);
  }
};
