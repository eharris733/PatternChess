// PatternChess notifier: training reminders and progress reports sent through
// Cloudflare Email Service (retention roadmap Phase 2).
//
// scheduled (hourly): emailOutbox(now) decides who gets what this hour
//   (rules/ over facts read from the app D1, facts/ + store.ts); each row
//   goes through send.ts: logged to email_sends first (pending), rendered
//   with templates/ and tracked links, sent with the EMAIL binding, marked
//   sent. Holdout players (holdout.ts) get a log row and no email.
//
// Data: the app D1 `patternchess-app` (binding DB), the same database the
// Pages Functions use. Before the Supabase -> Cloudflare cutover this version
// must not be deployed: the live Worker still reads Supabase, and this one
// would read a D1 copy that stops being current (see README.md).
// fetch, public (email.patternchess.com, token links from emails):
//   GET/POST /unsubscribe?t=  one-click unsubscribe (POST = RFC 8058)
//   GET/POST /settings?t=     no-login email settings
//   GET/POST /pause?t=        pause training reminders (win-back step 4, pause.ts)
//   GET      /confirm?c=      confirm a typed-in contact address
//   GET      /r/<sendId>/<key>?to=&s=   tracked link: log the click, 302 to the app (links.ts)
//   GET      /board/v1/<sig>/<board>.png  a position as an image, signed (feature 1, board/route.ts)
// RPC (service binding NOTIFIER on the Pages project):
//   sendConfirm(userId)       mail the confirmation link now (Lichess email gate)
//   sendAuthLink({kind,to,url}) a sign-in email: verify / reset / magic link (authEmail.ts)
//   sendSupporterThanks(userId) the Supporter thank-you, once per player (supporterThanks.ts)
// fetch, admin (Authorization: Bearer ADMIN_SECRET):
//   GET  /admin/preview?user=<uuid>&kind=<kind>[&format=text|json][&locale=es][&variant=s2.o1]
//   POST /admin/run?dryRun=1[&now=<ISO>]   evaluate (and with dryRun=0, send) the outbox
//   POST /admin/send-sample?user=<uuid>&kind=<kind>&to=<addr>
//   POST /admin/alerts/run?dryRun=1     run the health checks (alerts.ts)
//   GET  /admin/supporter-thanks[?locale=es][&source=apple][&name=Ada][&format=text]  preview
//   POST /admin/supporter-thanks?user=<uuid>[&force=1][&dryRun=1]  send it (once only; force = past the 7-day window)
//   POST /admin/discord-puzzle?dryRun=1   post today's Discord puzzle now (dry run by default)
//   POST /admin/alert                   { check, ok, detail? } from an outside reporter
//
// scheduled also sends any Supporter thank-you the immediate call missed
// (supporterThanks.ts sweepSupporterThanks) and runs the health checks after the outbox and emails ALERT_TO
// when one starts failing, keeps failing (daily) or recovers.
//
// SEND_MODE gates real mail: anything but "live" sends only to TEST_RECIPIENTS.
//
// weekly_report adds "Events near you" for players with a saved region
// (profiles.events_country / events_state), fetched from the public events API (EVENTS_URL,
// default events.patternchess.com) once per region per run; if that API is
// down the section is simply left out (events.ts).
//
// Local only (`--var DEV_MAILBOX:1`, devMailbox.ts): /dev/mailbox keeps every
// email in memory instead of sending it, and can run the job for one account.

import { sendAuthEmail } from './authEmail';
import { WorkerEntrypoint } from 'cloudflare:workers';
import { handleBoardImage } from './board/route';
import { deleteStaleGuests } from './guestCleanup';
import { countQueries, D1_QUERIES_PER_INVOCATION, first } from './db';
import { postWinners, updateLiveBoard } from './discordBoards';
import { handleInteraction } from './discordCommands';
import { discordQueueCheck, postDailyPuzzle, previewNextPuzzle } from './discordPuzzle';
import { linkDiscord, sweepDiscord, syncDiscord, unlinkDiscord, type LinkStatus } from './discordLink';
import { announceRanks } from './discordRanks';
import { postNewVideos } from './discordVideos';
import { persistLearnedHours } from './facts/sendHour';
import { buildLinks, isUuid, mayReceive, parseRecipients, type OutboxRow } from './outbox';
import { EVENTS_SITE, regionEventsLoader } from './events';
import { boardSecret, handleClick } from './links';
import { handlePause } from './pause';
import {
  confirmEmail,
  emailCandidates,
  emailOutbox,
  prefsByToken,
  unsubscribeByToken,
  updatePrefsByToken,
} from './store';
import {
  confirmedPage,
  notFoundPage,
  settingsPage,
  unsubscribeConfirmPage,
  unsubscribedPage,
} from './pages';
import { bases, deliverEmail, plainLinks, renderRow, sendRow, type SendableRow, type SendEnv } from './send';
import { EMAIL_KINDS, FROM_ADDRESS, isLocale, type EmailKind } from './templates/types';
import { alertEmail, probeAll, recordResults, type CheckResult } from './alerts';
import { renderSupporterThanks, sendSupporterThanks, sweepSupporterThanks } from './supporterThanks';
import {
  capture,
  devMailboxOn,
  mailboxPage,
  messagePage,
  nextCandidate,
  redirectToMailbox,
  userIdByEmail,
} from './devMailbox';

export interface Env extends SendEnv {
  EMAIL: SendEmail;
  /** D1 `patternchess-app` (profiles, blunders, email_sends, better-auth `user`, …). */
  DB: D1Database;
  ADMIN_SECRET: string;
  APP_URL: string;
  EMAIL_URL: string;
  SEND_MODE: string;
  TEST_RECIPIENTS: string;
  /** Events API origin for "Events near you"; defaults to https://events.patternchess.com. */
  EVENTS_URL?: string;
  /** "1" only in local dev (wrangler dev --var DEV_MAILBOX:1): capture instead of sending. */
  DEV_MAILBOX?: string;
  /** Where health-check alerts go (alerts.ts); unset = checks run, nothing is mailed. */
  ALERT_TO?: string;
  /** Signs tracked links (links.ts); unset = derived from ADMIN_SECRET. */
  LINK_SECRET?: string;
  /** Percent of players held out of reminder kinds (holdout.ts); unset = 5, "0" = off. */
  HOLDOUT_PCT?: string;
  /** Discord webhook of #daily-puzzle (secret, discordPuzzle.ts); unset = no puzzle posts. */
  DISCORD_PUZZLE_WEBHOOK?: string;
  /** Discord webhook of #new-videos (secret, discordVideos.ts); unset = no video posts. */
  DISCORD_VIDEOS_WEBHOOK?: string;
  /** Discord webhook of #ranks-and-leaderboards (secret, discordRanks.ts + discordBoards.ts); unset = no posts. */
  DISCORD_RANKS_WEBHOOK?: string;
  /** The Discord bot (secret, discordLink.ts): gives connected players their server roles; unset = off. */
  DISCORD_BOT_TOKEN?: string;
  /** OAuth secret of the same Discord application (secret): needed to connect an account. */
  DISCORD_CLIENT_SECRET?: string;
  /** Reply-To for every email that allows it (feature 13); unset = none. */
  REPLY_TO?: string;
}

/** Well under the account's daily quota; a backlog drains over the next hours. */
const MAX_PER_RUN = 300;

/**
 * The cron invocation's D1 query budget (D1_QUERIES_PER_INVOCATION = 1,000 on
 * Workers Paid). The outbox's decide + content stages cost about 0.2
 * statements per opted-in player (chunks of 90: ~190 for 900 players); each
 * send costs up to QUERIES_PER_SEND (confirm token, the pending insert, the
 * 'sent' update; a holdout row 1); QUERIES_AFTER_OUTBOX is kept for the
 * learned send hours, the health checks (~40 today) and the Discord role
 * sweep, rank-ups and boards (up to ~110) that run after it.
 * runOutbox counts what it issues and stops sending before a send could go
 * over, so a large Sunday run ends early ("over the query budget" in the
 * summary) instead of failing mid-send. At 300 sends (600–900 statements)
 * that only happens past ~1,000 opted-in players: then split the run.
 */
const QUERIES_PER_SEND = 3;
const QUERIES_AFTER_OUTBOX = 180;

/** A fresh per-run events loader (one API call per region per run). */
function eventsLoader(env: Env) {
  return regionEventsLoader((input, init) => fetch(input, init), (env.EVENTS_URL || EVENTS_SITE).replace(/\/$/, ''));
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

interface RunSummary {
  now: string;
  mode: string;
  dryRun: boolean;
  candidates: number;
  sent: Array<{ kind: string; to: string; messageId?: string; variant?: string | null }>;
  wouldSend: Array<{ kind: string; to: string; subject: string; variant: string | null; holdout: boolean }>;
  /** Holdout players: logged with holdout = 1, nothing sent. */
  heldOut: Array<{ kind: string; to: string }>;
  skipped: Array<{ kind: string; reason: string }>;
  failed: Array<{ kind: string; error: string }>;
}

async function runOutbox(envIn: Env, now: Date, dryRun: boolean): Promise<RunSummary> {
  const queries = countQueries(envIn.DB);
  const env: Env = { ...envIn, DB: queries.db };
  const sendBudget = D1_QUERIES_PER_INVOCATION - QUERIES_AFTER_OUTBOX;
  const rows = await emailOutbox(env.DB, now, { loadEvents: eventsLoader(env) });
  const allow = parseRecipients(env.TEST_RECIPIENTS);
  const summary: RunSummary = {
    now: now.toISOString(),
    mode: env.SEND_MODE,
    dryRun,
    candidates: rows.length,
    sent: [],
    wouldSend: [],
    heldOut: [],
    skipped: [],
    failed: [],
  };

  const batch = rows.slice(0, MAX_PER_RUN);
  for (const [i, r] of batch.entries()) {
    if (!dryRun && queries.used + QUERIES_PER_SEND > sendBudget) {
      summary.skipped.push({ kind: '*', reason: `${batch.length - i} over the query budget (${queries.used} queries used)` });
      console.warn(JSON.stringify({ msg: 'outbox stopped at the D1 query budget', used: queries.used, left: batch.length - i }));
      break;
    }
    if (!(EMAIL_KINDS as readonly string[]).includes(r.kind)) continue;
    if (!mayReceive(env.SEND_MODE, allow, r.to_email)) {
      summary.skipped.push({ kind: r.kind, reason: 'test mode' });
      continue;
    }
    try {
      const out = await sendRow(env, r, { now, dryRun });
      if (out.status === 'would-send') {
        summary.wouldSend.push({ kind: r.kind, to: r.to_email, subject: out.subject, variant: out.variant, holdout: out.holdout });
      } else if (out.status === 'held') summary.heldOut.push({ kind: r.kind, to: r.to_email });
      else if (out.status === 'duplicate') summary.skipped.push({ kind: r.kind, reason: 'already sent' });
      else summary.sent.push({ kind: r.kind, to: r.to_email, messageId: out.messageId ?? undefined, variant: out.variant });
    } catch (err) {
      const e = err as { code?: string; message?: string };
      summary.failed.push({ kind: r.kind, error: `${e.code ?? ''} ${e.message ?? String(err)}`.trim() });
    }
  }
  if (rows.length > MAX_PER_RUN) summary.skipped.push({ kind: '*', reason: `${rows.length - MAX_PER_RUN} over the per-run cap` });
  return summary;
}

async function candidate(env: Env, userId: string, now: Date, kind?: EmailKind): Promise<OutboxRow | null> {
  const rows = await emailCandidates(env.DB, now, userId.toLowerCase(), { loadEvents: eventsLoader(env), kind });
  return rows[0] ?? null;
}

function isKind(k: string | null): k is EmailKind {
  return !!k && (EMAIL_KINDS as readonly string[]).includes(k);
}

/**
 * Health checks for this hour (alerts.ts): the probes plus `extra` results
 * (the outbox run itself), recorded in alert_state; any transition is mailed
 * to ALERT_TO in one email. dryRun = probe only, record and send nothing.
 */
async function runAlerts(env: Env, now: Date, extra: CheckResult[], dryRun = false) {
  const results = [...(await probeAll(env, now)), ...extra];
  if (dryRun) return { results, notices: [], mailed: false };
  return { results, ...(await mailNotices(env, results, now)) };
}

async function mailNotices(env: Env, results: CheckResult[], now: Date) {
  const notices = await recordResults(env.DB, results, now);
  const email = alertEmail(notices, now);
  let mailed = false;
  if (email && env.ALERT_TO) {
    if (devMailboxOn(env)) capture('alert', env.ALERT_TO, { ...email, preheader: email.subject, variant: null });
    else {
      await env.EMAIL.send({
        from: { email: FROM_ADDRESS, name: 'PatternChess alerts' },
        to: env.ALERT_TO,
        subject: email.subject,
        html: email.html,
        text: email.text,
      });
    }
    mailed = true;
  }
  return { notices, mailed };
}

/** The outbox run as health-check results: the run itself, and its send failures. */
function runChecks(summary: RunSummary | null, runError: string | null): CheckResult[] {
  return [
    { id: 'email-run', ok: runError == null, ...(runError ? { detail: runError } : {}) },
    {
      id: 'email-send',
      ok: !summary || summary.failed.length === 0,
      ...(summary?.failed.length ? { detail: summary.failed.map((f) => `${f.kind}: ${f.error}`).join('; ').slice(0, 500) } : {}),
    },
  ];
}

async function handleAdmin(req: Request, env: Env, url: URL): Promise<Response> {
  const auth = req.headers.get('Authorization') ?? '';
  if (!timingSafeEqual(`Bearer ${env.ADMIN_SECRET ?? ''}`, auth) || !env.ADMIN_SECRET) {
    return json({ error: 'unauthorized' }, 401);
  }
  const nowParam = url.searchParams.get('now');
  const now = nowParam ? new Date(nowParam) : new Date();
  if (Number.isNaN(now.getTime())) return json({ error: 'bad now' }, 400);

  if (url.pathname === '/admin/run' && req.method === 'POST') {
    const dryRun = url.searchParams.get('dryRun') !== '0';
    return json(await runOutbox(env, now, dryRun));
  }

  // Probe every check now (dryRun=0 also records and mails transitions).
  if (url.pathname === '/admin/alerts/run' && req.method === 'POST') {
    return json(await runAlerts(env, now, [], url.searchParams.get('dryRun') !== '0'));
  }

  // Today's Discord puzzle now, whatever the hour (still at most one a day).
  if (url.pathname === '/admin/discord-puzzle' && req.method === 'POST') {
    if (url.searchParams.get('dryRun') !== '0') return json(await previewNextPuzzle(env));
    if (!env.DISCORD_PUZZLE_WEBHOOK) return json({ error: 'DISCORD_PUZZLE_WEBHOOK is not set' }, 400);
    return json(await postDailyPuzzle({ ...env, DISCORD_PUZZLE_WEBHOOK: env.DISCORD_PUZZLE_WEBHOOK }, now, { force: true }));
  }

  // An outside reporter's result (the social-daily workflow): JSON
  // { check, ok, detail? }. One failure is enough to alert.
  if (url.pathname === '/admin/alert' && req.method === 'POST') {
    const body = (await req.json().catch(() => null)) as { check?: unknown; ok?: unknown; detail?: unknown } | null;
    const check = typeof body?.check === 'string' && /^[a-z0-9-]{1,40}$/.test(body.check) ? body.check : null;
    if (!check || typeof body?.ok !== 'boolean') return json({ error: 'body must be { check, ok, detail? }' }, 400);
    const detail = typeof body.detail === 'string' ? body.detail.slice(0, 500) : undefined;
    return json(await mailNotices(env, [{ id: check, ok: body.ok, detail, threshold: 1 }], now));
  }

  if (url.pathname === '/admin/supporter-thanks') {
    if (req.method === 'GET') {
      const localeParam = url.searchParams.get('locale');
      const email = renderSupporterThanks(
        {
          firstName: url.searchParams.get('name'),
          locale: isLocale(localeParam) ? localeParam : 'en',
          source: url.searchParams.get('source') === 'apple' ? 'apple' : 'stripe',
        },
        buildLinks(bases(env), 'supporter_thanks', '00000000-0000-4000-8000-000000000000'),
      );
      if (url.searchParams.get('format') === 'text') {
        return new Response(`Subject: ${email.subject}\n\n${email.text}`, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
      return new Response(email.html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    if (req.method === 'POST') {
      const target = url.searchParams.get('user');
      if (!isUuid(target)) return json({ error: 'user must be a profile uuid' }, 400);
      return json(
        await sendSupporterThanks(env, target, {
          now,
          force: url.searchParams.get('force') === '1',
          dryRun: url.searchParams.get('dryRun') === '1',
        }),
      );
    }
  }

  const user = url.searchParams.get('user');
  const kind = url.searchParams.get('kind');
  if (!isUuid(user)) return json({ error: 'user must be a profile uuid' }, 400);
  if (!isKind(kind)) return json({ error: `kind must be one of ${EMAIL_KINDS.join(', ')}` }, 400);
  const row = await candidate(env, user, now, kind);
  if (!row) return json({ error: 'no such user' }, 404);
  const localeParam = url.searchParams.get('locale');
  const overrides = {
    locale: isLocale(localeParam) ? localeParam : undefined,
    variant: url.searchParams.get('variant') ?? undefined,
  };

  if (url.pathname === '/admin/preview' && req.method === 'GET') {
    const email = renderRow(row, kind, plainLinks(env, row, kind, kind === 'confirm' ? 'preview' : undefined), overrides);
    const format = url.searchParams.get('format');
    if (format === 'json') {
      return json({
        decidedKind: row.kind,
        to: row.to_email,
        dedupeKey: row.dedupe_key,
        meta: row.meta,
        data: row.data,
        subject: email.subject,
        preheader: email.preheader,
        variant: email.variant,
      });
    }
    if (format === 'text') return new Response(`Subject: ${email.subject}\n\n${email.text}`, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    return new Response(email.html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }

  if (url.pathname === '/admin/send-sample' && req.method === 'POST') {
    const to = url.searchParams.get('to') ?? '';
    // Samples go to test recipients only, whatever SEND_MODE says. Untracked, not logged.
    if (!parseRecipients(env.TEST_RECIPIENTS).has(to.toLowerCase())) {
      return json({ error: 'to must be in TEST_RECIPIENTS' }, 400);
    }
    const links = plainLinks(env, row, kind, kind === 'confirm' ? 'sample' : undefined);
    const email = renderRow(row, kind, links, overrides);
    const messageId = await deliverEmail(env, kind, to, email, links);
    return json({ sent: true, to, kind, subject: email.subject, variant: email.variant, messageId });
  }

  return json({ error: 'not found' }, 404);
}

async function handleDev(req: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === '/dev/mailbox' && req.method === 'GET') return mailboxPage(url.searchParams.get('flash'));
  const m = /^\/dev\/mailbox\/(\d+)$/.exec(url.pathname);
  if (m && req.method === 'GET') return messagePage(Number(m[1]));
  if (req.method !== 'POST') return json({ error: 'not found' }, 404);

  const form = await req.formData();
  const email = String(form.get('email') ?? '');
  const userId = await userIdByEmail(env.DB, email);
  if (!userId) return redirectToMailbox(`No account with the address ${email}.`);

  if (url.pathname === '/dev/run') {
    const next = await nextCandidate(env.DB, userId, new Date());
    if (!next) return redirectToMailbox(`${email}: nothing to send in the next 24 hours (reminders off, no address, or already mailed).`);
    const r = next.row as SendableRow;
    const out = await sendRow(env, r, { now: new Date() });
    const what =
      out.status === 'held'
        ? `Held back ${r.kind} for ${r.to_email} (holdout group: logged, not sent)`
        : out.status === 'duplicate'
          ? `${r.kind} for ${r.to_email} was already sent (dedupe key)`
          : `Sent ${r.kind} to ${r.to_email}`;
    return redirectToMailbox(`${what} (as of ${next.at.toISOString().slice(0, 16)}Z).`);
  }

  if (url.pathname === '/dev/sample') {
    const kind = String(form.get('kind'));
    if (!isKind(kind)) return redirectToMailbox('Unknown kind.');
    const row = await candidate(env, userId, new Date(), kind);
    if (!row) return redirectToMailbox(`No profile for ${email}.`);
    const links = plainLinks(env, row, kind, kind === 'confirm' ? 'sample' : undefined);
    await deliverEmail(env, kind, email, renderRow(row, kind, links), links);
    return redirectToMailbox(`Rendered a ${kind} sample for ${email} (not logged).`);
  }
  return json({ error: 'not found' }, 404);
}

async function handlePublic(req: Request, env: Env, url: URL): Promise<Response> {
  const app = bases(env).app;
  const self = bases(env).email;

  if (url.pathname === '/pause') return handlePause(req, env.DB, url, { app, email: self });

  if (url.pathname === '/unsubscribe') {
    const t = url.searchParams.get('t');
    if (!isUuid(t)) return notFoundPage(app);
    if (req.method === 'GET') return unsubscribeConfirmPage(app, `${self}/unsubscribe?t=${t}`);
    if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    const prefs = await unsubscribeByToken(env.DB, t);
    if (!prefs) return notFoundPage(app);
    // RFC 8058 clients (Gmail's Unsubscribe button) post the form body
    // "List-Unsubscribe=One-Click" and only need a 2xx.
    return unsubscribedPage(app, `${self}/settings?t=${t}`, prefs);
  }

  if (url.pathname === '/settings') {
    const t = url.searchParams.get('t');
    if (!isUuid(t)) return notFoundPage(app);
    const action = `${self}/settings?t=${t}`;
    if (req.method === 'POST') {
      const form = await req.formData();
      const reminders = String(form.get('reminders') ?? 'daily');
      const reports = String(form.get('reports') ?? 'weekly');
      const hour = Number(form.get('hour'));
      if (!['daily', 'few_days', 'off'].includes(reminders) || !['weekly', 'monthly', 'off'].includes(reports)
        || !Number.isInteger(hour) || hour < 0 || hour > 23) {
        return new Response('Bad request', { status: 400 });
      }
      const prefs = await updatePrefsByToken(env.DB, t, {
        optIn: form.get('optIn') === '1',
        reminders,
        reports,
        hour,
      });
      if (!prefs) return notFoundPage(app);
      return settingsPage(app, action, prefs, true);
    }
    const prefs = await prefsByToken(env.DB, t);
    if (!prefs) return notFoundPage(app);
    return settingsPage(app, action, prefs, false);
  }

  if (url.pathname === '/confirm' && req.method === 'GET') {
    const c = url.searchParams.get('c');
    if (!isUuid(c)) return notFoundPage(app);
    const prefs = await confirmEmail(env.DB, c);
    return prefs ? confirmedPage(app) : notFoundPage(app);
  }

  if (url.pathname.startsWith('/r/') && (req.method === 'GET' || req.method === 'HEAD')) return handleClick(req, url, env);
  if (url.pathname.startsWith('/board/') && req.method === 'GET') return handleBoardImage(req, url, boardSecret(env));

  if (url.pathname === '/') return Response.redirect(app, 302);
  return notFoundPage(app);
}

/**
 * Sends the confirmation link for a player's typed-in address right away
 * (Pages Functions call this over the NOTIFIER service binding when the
 * address is saved or the player asks for a resend). Logged like the hourly
 * run's confirm, so the cron's 23-hour rule never sends a duplicate.
 */
export async function sendConfirmNow(
  env: Env,
  userId: string,
  now: Date = new Date(),
): Promise<{ sent: boolean; reason?: string }> {
  if (!isUuid(userId)) return { sent: false, reason: 'bad_user' };
  const p = await first<{ contact_email: string | null; contact_email_verified_at: string | null }>(
    env.DB,
    'SELECT contact_email, contact_email_verified_at FROM profiles WHERE id = ?',
    [userId],
  );
  if (!p?.contact_email || p.contact_email_verified_at) return { sent: false, reason: 'nothing_to_confirm' };
  if (!devMailboxOn(env) && !mayReceive(env.SEND_MODE, parseRecipients(env.TEST_RECIPIENTS), p.contact_email)) {
    return { sent: false, reason: 'test_mode' };
  }
  const row = await candidate(env, userId, now, 'confirm');
  if (!row) return { sent: false, reason: 'no_user' };
  // Logged like the hourly run's confirm (never held out, never deduped).
  await sendRow(env, { ...row, kind: 'confirm', to_email: p.contact_email, dedupe_key: null, meta: null }, { now, noHoldout: true });
  return { sent: true };
}

/**
 * WorkerEntrypoint so the Pages project can call `sendConfirm` over its
 * NOTIFIER service binding (RPC: no public route, no shared secret).
 */
export default class Notifier extends WorkerEntrypoint<Env> {
  async fetch(req: Request): Promise<Response> {
    const env = this.env;
    const url = new URL(req.url);
    try {
      if (url.pathname === '/discord/interactions' && req.method === 'POST') return await handleInteraction(req, env.DB, (p) => this.ctx.waitUntil(p));
      if (url.pathname.startsWith('/admin/')) return await handleAdmin(req, env, url);
      if (url.pathname.startsWith('/dev/') && devMailboxOn(env)) return await handleDev(req, env, url);
      return await handlePublic(req, env, url);
    } catch (err) {
      console.error('[notifier] request failed', url.pathname, err);
      return new Response('Something went wrong. Please try again in a minute.', { status: 500 });
    }
  }

  async scheduled(controller: ScheduledController): Promise<void> {
    const env = this.env;
    const now = new Date(controller.scheduledTime);
    this.ctx.waitUntil(
      (async () => {
        let summary: RunSummary | null = null;
        let runError: string | null = null;
        try {
          summary = await runOutbox(env, now, false);
          console.log(
            JSON.stringify({
              msg: 'outbox run',
              candidates: summary.candidates,
              sent: summary.sent.length,
              skipped: summary.skipped.length,
              failed: summary.failed,
            }),
          );
        } catch (err) {
          runError = err instanceof Error ? err.message : String(err);
          console.error('[notifier] outbox run failed', err);
        }
        // Supporter thank-yous the immediate call missed (supporterThanks.ts).
        try {
          const thanks = await sweepSupporterThanks(env, now);
          if (thanks.sent || thanks.failed.length) console.log(JSON.stringify({ msg: 'supporter thanks', ...thanks }));
        } catch (err) {
          console.error('[notifier] supporter thanks sweep failed', err);
        }
        // Feature 8: once a day, store learned send hours as email_hour ('auto').
        try {
          const moved = await persistLearnedHours(env.DB, now);
          if (moved) console.log(JSON.stringify({ msg: 'learned send hours', moved }));
        } catch (err) {
          console.error('[notifier] learned send hours failed', err);
        }
        // Landing guests who never signed up (guestCleanup.ts).
        try {
          const removed = await deleteStaleGuests(env.DB, now);
          if (removed) console.log(JSON.stringify({ msg: 'stale guests deleted', removed }));
        } catch (err) {
          console.error('[notifier] guest cleanup failed', err);
        }
        // The daily puzzle on Discord (discordPuzzle.ts), from PUZZLE_HOUR_UTC on.
        const discord: CheckResult[] = [];
        if (env.DISCORD_PUZZLE_WEBHOOK) {
          try {
            const r = await postDailyPuzzle({ ...env, DISCORD_PUZZLE_WEBHOOK: env.DISCORD_PUZZLE_WEBHOOK }, now);
            if (r.status !== 'not-due') console.log(JSON.stringify({ msg: 'discord puzzle', ...r }));
            discord.push({ id: 'discord-puzzle', ok: true }, await discordQueueCheck(env.DB));
          } catch (err) {
            console.error('[notifier] discord puzzle failed', err);
            discord.push({ id: 'discord-puzzle', ok: false, detail: err instanceof Error ? err.message : String(err) });
          }
        }
        // New YouTube videos on Discord (discordVideos.ts). The feed fails now and then: alert after 6 hours.
        if (env.DISCORD_VIDEOS_WEBHOOK) {
          try {
            const r = await postNewVideos({ DB: env.DB, DISCORD_VIDEOS_WEBHOOK: env.DISCORD_VIDEOS_WEBHOOK });
            if (r.posted.length || r.seeded) console.log(JSON.stringify({ msg: 'discord videos', ...r }));
            discord.push({ id: 'discord-videos', ok: true });
          } catch (err) {
            console.error('[notifier] discord videos failed', err);
            discord.push({ id: 'discord-videos', ok: false, threshold: 6, detail: err instanceof Error ? err.message : String(err) });
          }
        }
        // Server roles of connected players (discordLink.ts).
        if (env.DISCORD_BOT_TOKEN) {
          try {
            const r = await sweepDiscord(env, now);
            if (r.synced || r.failed) console.log(JSON.stringify({ msg: 'discord roles', ...r }));
            discord.push({ id: 'discord-roles', ok: true });
          } catch (err) {
            console.error('[notifier] discord roles failed', err);
            discord.push({ id: 'discord-roles', ok: false, detail: err instanceof Error ? err.message : String(err) });
          }
        }
        // Rank-ups, then the boards (discordRanks.ts, discordBoards.ts).
        if (env.DISCORD_RANKS_WEBHOOK) {
          const hook = env.DISCORD_RANKS_WEBHOOK;
          try {
            const ranks = await announceRanks(env.DB, hook, now);
            const winners = await postWinners(env.DB, hook, now);
            await updateLiveBoard(env.DB, hook, env.DISCORD_BOT_TOKEN, now);
            if (ranks || winners) console.log(JSON.stringify({ msg: 'discord ranks', ranks, winners }));
            discord.push({ id: 'discord-ranks', ok: true });
          } catch (err) {
            console.error('[notifier] discord ranks failed', err);
            discord.push({ id: 'discord-ranks', ok: false, detail: err instanceof Error ? err.message : String(err) });
          }
        }
        try {
          const a = await runAlerts(env, now, [...runChecks(summary, runError), ...discord]);
          const failing = a.results.filter((r) => !r.ok).map((r) => r.id);
          console.log(JSON.stringify({ msg: 'health checks', failing, notices: a.notices.length, mailed: a.mailed }));
        } catch (err) {
          console.error('[notifier] health checks failed', err);
        }
      })(),
    );
  }

  /** RPC (Pages → NOTIFIER binding): a sign-in email (verify, reset, magic link; authEmail.ts). */
  async sendAuthLink(input: { kind: string; to: string; url: string }): Promise<{ sent: boolean; reason?: string }> {
    try {
      return await sendAuthEmail(this.env, input);
    } catch (err) {
      console.error('[notifier] sendAuthLink failed', err);
      return { sent: false, reason: 'error' };
    }
  }

  /** RPC (Pages → NOTIFIER binding): thank a new Supporter (once per player; supporterThanks.ts). */
  async sendSupporterThanks(userId: string): Promise<{ sent: boolean; reason?: string }> {
    try {
      const out = await sendSupporterThanks(this.env, userId);
      return out.sent ? { sent: true } : { sent: false, reason: out.reason };
    } catch (err) {
      console.error('[notifier] sendSupporterThanks failed', err);
      return { sent: false, reason: 'error' };
    }
  }

  /** RPC (Pages → NOTIFIER binding): connect a Discord account (functions/api/discord/callback.ts). */
  async linkDiscord(input: { userId: string; code: string; redirectUri: string }): Promise<{ status: LinkStatus }> {
    try {
      return { status: await linkDiscord(this.env, input) };
    } catch (err) {
      console.error('[notifier] linkDiscord failed', err);
      return { status: 'failed' };
    }
  }

  /** RPC (Pages → NOTIFIER binding): a connected player's roles may have changed (flair, Baron). */
  async syncDiscord(userId: string): Promise<{ ok: boolean }> {
    try {
      return { ok: await syncDiscord(this.env, userId) };
    } catch (err) {
      console.error('[notifier] syncDiscord failed', err);
      return { ok: false };
    }
  }

  /** RPC (Pages → NOTIFIER binding): take our roles back and forget the account. */
  async unlinkDiscord(userId: string): Promise<{ ok: boolean }> {
    try {
      await unlinkDiscord(this.env, userId);
      return { ok: true };
    } catch (err) {
      console.error('[notifier] unlinkDiscord failed', err);
      return { ok: false };
    }
  }

  /** RPC (Pages → NOTIFIER binding): mail the confirmation link now. */
  async sendConfirm(userId: string): Promise<{ sent: boolean; reason?: string }> {
    try {
      return await sendConfirmNow(this.env, userId);
    } catch (err) {
      console.error('[notifier] sendConfirm failed', err);
      return { sent: false, reason: 'error' };
    }
  }
}
