/**
 * The state cookie of the Discord connection (functions/api/discord): a random
 * value plus the player who started, so a callback only counts in the browser
 * and the account it began in.
 */
const COOKIE = 'pc_discord_state';

export function stateCookie(url: URL, value: string, maxAge: number): string {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${value}; Path=/api/discord; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function stateMatches(request: Request, state: string | null, userId: string): boolean {
  const cookies = (request.headers.get('Cookie') ?? '').split(/;\s*/);
  return Boolean(state) && cookies.includes(`${COOKIE}=${state}.${userId}`);
}

export function redirectTo(location: string, cookie?: string): Response {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  if (cookie) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 302, headers });
}
