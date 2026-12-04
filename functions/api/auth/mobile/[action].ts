import { getAuth, getSessionUser } from '../../../_shared/auth';
import type { AppEnv } from '../../../_shared/db';
import {
  appRedirectUrl,
  bearerToken,
  isMobileProvider,
  issueGuestCode,
  isValidChallenge,
  issueMobileCode,
  redeemGuestCode,
  redeemMobileCode,
} from '../../../_shared/mobileAuth';
import { errorResponse, jsonResponse, withApiHeaders } from '../../../_shared/rpc/core';

/**
 * The iOS app's OAuth handoff (see functions/_shared/mobileAuth.ts):
 *   POST /api/auth/mobile/guest  (Bearer <guest token>) → { code }
 *   GET  /api/auth/mobile/start?provider=google|lichess&challenge=…[&guest=<code>]
 *   GET  /api/auth/mobile/finish?c=…            (better-auth's callbackURL)
 *   POST /api/auth/mobile/exchange { code, verifier } → { token }
 * More specific than /api/auth/[[path]], so Pages routes these here first.
 */

function redirect(location: string, setCookies: string[] = []): Response {
  const headers = new Headers({ Location: location, 'Cache-Control': 'private, no-store' });
  for (const c of setCookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
}

async function start(request: Request, env: AppEnv): Promise<Response> {
  const url = new URL(request.url);
  const provider = url.searchParams.get('provider');
  const challenge = url.searchParams.get('challenge');
  if (!isMobileProvider(provider, !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET))) {
    return redirect(appRedirectUrl({ error: 'provider_unavailable' }));
  }
  if (!isValidChallenge(challenge)) return redirect(appRedirectUrl({ error: 'bad_challenge' }));

  const auth = getAuth(env);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Origin: url.origin,
    'cf-connecting-ip': request.headers.get('cf-connecting-ip') ?? '',
  };
  // A guest signing up: send its session along so the anonymous plugin puts
  // the guest id in the OAuth state and the callback merges it. As the session
  // cookie, not a bearer header: the plugin's before-hook reads the cookie and
  // never sees what the bearer plugin's hook rewrites.
  const guestToken = await redeemGuestCode(env.AUTH_KV, url.searchParams.get('guest'));
  if (guestToken && guestToken.includes('.')) {
    headers.Cookie = `${(await auth.$context).authCookies.sessionToken.name}=${guestToken}`;
  }

  // Run better-auth's own social sign-in as if the web client had posted it,
  // then hand the browser its redirect + state cookie.
  const signIn = new Request(`${url.origin}/api/auth/sign-in/social`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      provider,
      callbackURL: `/api/auth/mobile/finish?c=${challenge}`,
      errorCallbackURL: `/api/auth/mobile/finish?failed=1`,
      disableRedirect: true,
    }),
  });
  const res = await auth.handler(signIn);
  const body = (await res.json().catch(() => null)) as { url?: string } | null;
  if (!res.ok || !body?.url) {
    console.error('[auth/mobile] start failed', res.status, JSON.stringify(body));
    return redirect(appRedirectUrl({ error: 'start_failed' }));
  }
  return redirect(body.url, res.headers.getSetCookie());
}

async function finish(request: Request, env: AppEnv): Promise<Response> {
  const url = new URL(request.url);
  if (url.searchParams.get('failed') || url.searchParams.get('error')) {
    return redirect(appRedirectUrl({ error: url.searchParams.get('error') ?? 'sign_in_failed' }));
  }
  const challenge = url.searchParams.get('c');
  if (!isValidChallenge(challenge)) return redirect(appRedirectUrl({ error: 'bad_challenge' }));
  const session = await getAuth(env).api.getSession({ headers: request.headers }).catch(() => null);
  const token = session?.session?.token;
  if (!token) return redirect(appRedirectUrl({ error: 'no_session' }));
  const code = await issueMobileCode(env.AUTH_KV, token, challenge);
  return redirect(appRedirectUrl({ code }));
}

async function exchange(request: Request, env: AppEnv): Promise<Response> {
  if (request.method !== 'POST') return errorResponse(405, 'method_not_allowed', 'Use POST');
  const body = (await request.json().catch(() => null)) as { code?: unknown; verifier?: unknown } | null;
  const result = await redeemMobileCode(env.AUTH_KV, body?.code, body?.verifier);
  if (!result.ok) return errorResponse(400, result.reason, 'Sign-in link expired. Try again.');
  return jsonResponse({ token: result.token });
}

/** A guest's session token → a one-time code for `start?guest=` (see mobileAuth.ts). */
async function guest(request: Request, env: AppEnv): Promise<Response> {
  if (request.method !== 'POST') return errorResponse(405, 'method_not_allowed', 'Use POST');
  const token = bearerToken(request);
  if (!token) return errorResponse(401, 'unauthorized', 'Not signed in');
  const user = await getSessionUser(request, env);
  if (!user) return errorResponse(401, 'unauthorized', 'Not signed in');
  if (!user.isGuest) return errorResponse(403, 'not_guest', 'Only a guest session can be linked');
  return jsonResponse({ code: await issueGuestCode(env.AUTH_KV, token) });
}

export const onRequest: PagesFunction<AppEnv, 'action'> = async ({ request, env, params }) => {
  try {
    switch (params.action) {
      case 'start':
        return await start(request, env);
      case 'finish':
        return await finish(request, env);
      case 'exchange':
        return await exchange(request, env);
      case 'guest':
        return await guest(request, env);
      default:
        return errorResponse(404, 'not_found', 'Not found');
    }
  } catch (e) {
    console.error('[auth/mobile] failed', e instanceof Error ? e.stack ?? e.message : e);
    return withApiHeaders(redirect(appRedirectUrl({ error: 'unavailable' })));
  }
};
