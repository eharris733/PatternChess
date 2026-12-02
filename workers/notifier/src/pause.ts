// /pause?t=<email_unsub_token>: the one-click "pause the reminders" link in
// the last win-back email (feature 4, step 4). GET shows a button (mail
// scanners prefetch links, so a GET never changes anything); POST sets
// profiles.email_reminders = 'off'. Weekly reports and the opt-in stay as they
// are; the page links to /settings for the rest. Reminders come back on from
// /profile or /settings.

import { first } from './db';
import { esc, notFoundPage, page } from './pages';
import type { EmailLinks } from './templates/types';

/** The pause link for an email: the settings URL's token on /pause (never tracked, like settings). */
export function pauseUrl(links: Pick<EmailLinks, 'settings'>): string {
  return links.settings.replace('/settings?', '/pause?');
}

const tok = (t: string) => t.toLowerCase();

interface PauseState {
  reminders: string;
  reports: string;
}

export async function pauseStateByToken(db: D1Database, token: string): Promise<PauseState | null> {
  const row = await first<{ email_reminders: string; email_reports: string }>(
    db,
    'SELECT email_reminders, email_reports FROM profiles WHERE email_unsub_token = ?',
    [tok(token)],
  );
  return row ? { reminders: row.email_reminders, reports: row.email_reports } : null;
}

/** Turns training reminders off for the token's player; null = unknown token. */
export async function pauseByToken(db: D1Database, token: string): Promise<PauseState | null> {
  const row = await first<{ email_reminders: string; email_reports: string }>(
    db,
    "UPDATE profiles SET email_reminders = 'off' WHERE email_unsub_token = ? RETURNING email_reminders, email_reports",
    [tok(token)],
  );
  return row ? { reminders: row.email_reminders, reports: row.email_reports } : null;
}

function confirmPage(appUrl: string, action: string, alreadyOff: boolean): Response {
  return page(
    'Pause reminders',
    alreadyOff
      ? `<h1>Reminders are already paused</h1>
         <p>You won't get training reminders. Your account and training stay exactly as they are.</p>`
      : `<h1>Pause training reminders?</h1>
         <p>No more reminders until you turn them back on. Your positions and progress stay exactly as they are.</p>
         <form method="post" action="${esc(action)}"><button type="submit">Pause reminders</button></form>`,
    appUrl,
  );
}

function pausedPage(appUrl: string, settingsUrl: string, state: PauseState): Response {
  const report =
    state.reports !== 'off'
      ? '<p>Your Sunday progress report still comes. You can switch that off too in your email settings.</p>'
      : '';
  return page(
    'Reminders paused',
    `<h1>Reminders paused</h1>
     <p>Done: no more training reminders. Whenever you want them back, turn them on from your profile or your email settings.</p>
     ${report}
     <a class="btn" href="${esc(settingsUrl)}">Email settings</a>`,
    appUrl,
  );
}

/** GET shows the button, POST pauses. `self` = this Worker's origin, `app` = the app's. */
export async function handlePause(req: Request, db: D1Database, url: URL, bases: { app: string; email: string }): Promise<Response> {
  const t = url.searchParams.get('t');
  if (!t || !/^[0-9a-f-]{36}$/i.test(t)) return notFoundPage(bases.app);
  const action = `${bases.email}/pause?t=${t}`;
  if (req.method === 'GET') {
    const state = await pauseStateByToken(db, t);
    return state ? confirmPage(bases.app, action, state.reminders === 'off') : notFoundPage(bases.app);
  }
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const state = await pauseByToken(db, t);
  return state ? pausedPage(bases.app, `${bases.email}/settings?t=${t}`, state) : notFoundPage(bases.app);
}
