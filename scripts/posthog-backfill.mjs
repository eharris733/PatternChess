#!/usr/bin/env node
/**
 * One-off backfill of PatternChess history (production D1) into PostHog.
 *
 *   node scripts/posthog-backfill.mjs            # dry run: counts + samples, sends nothing
 *   node scripts/posthog-backfill.mjs --send     # send everything
 *   node scripts/posthog-backfill.mjs --send --user <id>   # one account only (test batch)
 *   node scripts/posthog-backfill.mjs --send --exclude <id,…>   # everyone else
 *   node scripts/posthog-backfill.mjs --cutoffs cutoffs.json --live-from <iso> [--send]
 *       # gap fill: only events newer than each type's last backfilled timestamp
 *       # (cutoffs.json: {"<event>": "<iso>", "*": "<iso fallback>"}, read from
 *       # PostHog: max(timestamp) of `backfill = true` events per event name), and
 *       # never the events live tracking sends itself (LIVE_EVENTS) from --live-from on.
 *
 * Reads D1 read-only through `wrangler d1 execute --remote` (CLOUDFLARE_ACCOUNT_ID
 * from .env.local, OAuth login). Sends to PostHog's /batch endpoint with
 * `historical_migration: true`. Every event carries a deterministic uuid, so a
 * re-run dedupes instead of doubling counts. Person identity matches the live
 * app: distinct_id = better-auth user id (src/lib/analytics.ts). Landing-funnel
 * visits from an anon_id that later signed up are attributed to that account;
 * the rest stay anonymous (no person profile). No emails, names or chess
 * handles leave D1 (admins get `is_admin` from the live app on their next
 * visit), and GeoIP is disabled (it would place everyone at the machine
 * running this script).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const SEND = args.includes('--send');
const ONLY_USER = args.includes('--user') ? args[args.indexOf('--user') + 1] : null;
// Accounts already sent (e.g. a test batch), left out so nothing is counted twice before PostHog merges duplicates.
const EXCLUDE = new Set(args.includes('--exclude') ? args[args.indexOf('--exclude') + 1].split(',') : []);
// Gap fill (see the header): per-event "already sent up to" timestamps, and when live tracking started.
const CUTOFFS = args.includes('--cutoffs')
  ? JSON.parse(readFileSync(args[args.indexOf('--cutoffs') + 1], 'utf8'))
  : null;
const LIVE_FROM = args.includes('--live-from') ? new Date(args[args.indexOf('--live-from') + 1]).toISOString() : null;
/** Events src/lib/analytics.ts also sends live (same names); the backfill stops where live tracking began. */
const LIVE_EVENTS = new Set(['training_session_completed']);

function loadEnv(file) {
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  } catch {
    /* optional */
  }
}
loadEnv('.env.production');
loadEnv('.env.local');
const TOKEN = process.env.VITE_POSTHOG_PROJECT_TOKEN;
// The app points VITE_POSTHOG_HOST at its same-origin `/pcs` proxy, which
// only exists in the browser; this script needs the ingestion host itself.
const HOST = process.env.POSTHOG_BACKFILL_HOST ?? process.env.VITE_POSTHOG_HOST;
if (!TOKEN) throw new Error('VITE_POSTHOG_PROJECT_TOKEN missing');
if (!HOST?.startsWith('https://'))
  throw new Error(`Set POSTHOG_BACKFILL_HOST (e.g. https://us.i.posthog.com); VITE_POSTHOG_HOST is ${HOST ?? 'unset'}`);

// Same list as BOT_UA_RE in functions/_shared/rpc/admin.ts.
const BOT_UA_RE =
  /(bot|crawl|spider|slurp|bingpreview|facebookexternalhit|headless|python-requests|curl|wget|monitor|preview|scan|lighthouse|pingdom|uptime)/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Read-only query; backs off on D1's 10-second "overloaded" limit (7429). */
async function d1(sql) {
  const env = { ...process.env };
  delete env.CLOUDFLARE_API_TOKEN; // stale token in .env.local; wrangler uses the OAuth login
  for (let attempt = 1; ; attempt++) {
    try {
      const out = execFileSync(
        'npx',
        ['wrangler', 'd1', 'execute', 'patternchess-app', '--remote', '--config', 'd1/wrangler.jsonc', '--json', '--command', sql],
        { env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      await sleep(3000);
      return JSON.parse(out)[0].results;
    } catch (err) {
      const text = String(err.stdout ?? '') + String(err.message ?? '');
      if (attempt >= 5 || !text.includes('7429')) throw err;
      console.log(`  D1 busy, retrying in ${attempt * 10}s…`);
      await sleep(attempt * 10_000);
    }
  }
}

/** Deterministic RFC-4122-shaped uuid from a stable key. */
function uuidFor(key) {
  const h = createHash('sha1').update(`patternchess-backfill:${key}`).digest('hex');
  const variant = ((parseInt(h[16], 16) & 3) | 8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const iso = (t) => new Date(t).toISOString();
/** Person-property maps without nulls: a null `$set_once` would block the real value forever. */
const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
const COMMON = { backfill: true, $lib: 'patternchess-backfill', $geoip_disable: true };
const events = [];
function push(key, event, distinctId, timestamp, properties = {}) {
  if (!timestamp) return;
  events.push({
    uuid: uuidFor(key),
    event,
    timestamp: iso(timestamp),
    properties: { distinct_id: distinctId, ...COMMON, ...properties },
  });
}

console.log('Reading production D1…');
const users = await d1(`
  SELECT u.id, u.createdAt,
    (SELECT group_concat(providerId) FROM account a WHERE a.userId = u.id) AS providers,
    p.anon_id, p.lichess_username IS NOT NULL AS has_lichess, p.chesscom_username IS NOT NULL AS has_chesscom,
    p.signup_source, p.signup_referrer, p.signup_landing_path, p.referred_by IS NOT NULL AS referred,
    p.commitment_level, p.daily_positions_goal, p.current_streak_days, p.longest_streak_days,
    p.email_opt_in, p.referrals_count, p.timezone, s.status AS supporter_status
  FROM user u LEFT JOIN profiles p ON p.id = u.id LEFT JOIN supporters s ON s.user_id = u.id`);
const userIds = new Set(users.map((u) => u.id));
const keep = (id) => userIds.has(id) && !EXCLUDE.has(id) && (!ONLY_USER || id === ONLY_USER);
const anonToUser = new Map(users.filter((u) => u.anon_id).map((u) => [u.anon_id, u.id]));

const sessions = await d1(`SELECT id, user_id, started_at, ended_at, local_date, blunders_attempted, blunders_correct FROM training_sessions`);
const syncs = await d1(`
  SELECT user_id, platform, date(created_at) AS day, count(*) AS n, min(created_at) AS at
  FROM games GROUP BY user_id, platform, date(created_at) ORDER BY at`);
const achievements = await d1(`SELECT user_id, achievement_id, earned_at FROM user_achievements`);
const lessons = await d1(`SELECT user_id, course_slug, day, completed_at FROM course_progress`);
const supporters = await d1(`SELECT user_id, status, first_supported_at FROM supporters WHERE first_supported_at IS NOT NULL`);
const emails = await d1(`SELECT id, user_id, kind, sent_at FROM email_sends`);
const funnel = await d1(`SELECT id, anon_id, type, platform, source, user_agent, referrer, created_at FROM funnel_events`);

// Per-user rollups for person properties.
const trained = new Map();
for (const s of sessions) {
  const t = trained.get(s.user_id) ?? { positions: 0, sessions: 0, last: null };
  t.positions += s.blunders_attempted ?? 0;
  t.sessions += 1;
  const at = s.ended_at ?? s.started_at;
  if (!t.last || at > t.last) t.last = at;
  trained.set(s.user_id, t);
}
// The account's first local day, like the live event's `first_day`.
const signupLocalDate = new Map(
  users.map((u) => {
    let tz = u.timezone || 'UTC';
    try {
      new Intl.DateTimeFormat('en-CA', { timeZone: tz });
    } catch {
      tz = 'UTC';
    }
    return [u.id, new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(u.createdAt))];
  }),
);
const gamesByUser = new Map();
for (const g of syncs) gamesByUser.set(g.user_id, (gamesByUser.get(g.user_id) ?? 0) + g.n);

// --- Persons + sign-ups
for (const u of users) {
  if (!keep(u.id)) continue;
  const providers = u.providers ?? '';
  const provider = providers.includes('google') ? 'google' : providers.includes('lichess') ? 'lichess' : 'email';
  const t = trained.get(u.id);
  push(`signup:${u.id}`, 'user_signed_up', u.id, u.createdAt, {
    auth_provider: provider,
    signup_source: u.signup_source ?? null,
    signup_referrer: u.signup_referrer ?? null,
    signup_landing_path: u.signup_landing_path ?? null,
    referred: Boolean(u.referred),
    $set: defined({
      auth_provider: provider,
      created_at: iso(u.createdAt),
      has_lichess: Boolean(u.has_lichess),
      has_chesscom: Boolean(u.has_chesscom),
      commitment_level: u.commitment_level ?? null,
      daily_positions_goal: u.daily_positions_goal ?? null,
      current_streak_days: u.current_streak_days ?? 0,
      longest_streak_days: u.longest_streak_days ?? 0,
      email_opt_in: Boolean(u.email_opt_in),
      referrals_count: u.referrals_count ?? 0,
      supporter_status: u.supporter_status ?? null,
      games_imported: gamesByUser.get(u.id) ?? 0,
      positions_trained: t?.positions ?? 0,
      training_sessions: t?.sessions ?? 0,
      last_trained_at: t?.last ? iso(t.last) : null,
      timezone: u.timezone ?? null,
    }),
    $set_once: defined({
      signed_up_at: iso(u.createdAt),
      signup_source: u.signup_source ?? null,
      signup_referrer: u.signup_referrer ?? null,
      signup_landing_path: u.signup_landing_path ?? null,
    }),
  });
}

// --- Product events
const firstSync = new Set();
for (const g of syncs) {
  if (!keep(g.user_id)) continue;
  const first = !firstSync.has(g.user_id);
  firstSync.add(g.user_id);
  push(`sync:${g.user_id}:${g.platform}:${g.day}`, 'games_synced', g.user_id, g.at, {
    platform: g.platform,
    games_count: g.n,
    is_first_sync: first,
  });
}
for (const s of sessions) {
  if (!keep(s.user_id)) continue;
  const end = s.ended_at ?? s.started_at;
  const minutes = s.ended_at
    ? Math.min(120, Math.max(0, (new Date(s.ended_at) - new Date(s.started_at)) / 60000))
    : null;
  push(`session:${s.id}`, 'training_session_completed', s.user_id, end, {
    first_day: s.local_date === signupLocalDate.get(s.user_id),
    positions_attempted: s.blunders_attempted ?? 0,
    positions_correct: s.blunders_correct ?? 0,
    duration_minutes: minutes === null ? null : Math.round(minutes * 10) / 10,
    local_date: s.local_date,
  });
}
for (const a of achievements) {
  if (keep(a.user_id))
    push(`ach:${a.user_id}:${a.achievement_id}`, 'achievement_earned', a.user_id, a.earned_at, {
      achievement_id: a.achievement_id,
    });
}
for (const l of lessons) {
  if (keep(l.user_id))
    push(`lesson:${l.user_id}:${l.course_slug}:${l.day}`, 'course_lesson_completed', l.user_id, l.completed_at, {
      course_slug: l.course_slug,
      day: l.day,
    });
}
for (const s of supporters) {
  if (keep(s.user_id))
    push(`supporter:${s.user_id}`, 'supporter_started', s.user_id, s.first_supported_at, { status: s.status });
}
for (const e of emails) {
  if (keep(e.user_id)) push(`email:${e.id}`, 'email_sent', e.user_id, e.sent_at, { kind: e.kind });
}

// --- Landing funnel (bots dropped like the admin KPIs do)
const FUNNEL_EVENT = {
  landing_view: 'landing_viewed',
  demo_submit: 'demo_submitted',
  cta_click: 'landing_cta_clicked',
  lead_return: 'lead_returned',
};
let bots = 0;
let attributed = 0;
for (const f of funnel) {
  if (!f.user_agent || BOT_UA_RE.test(f.user_agent)) {
    bots += 1;
    continue;
  }
  const userId = anonToUser.get(f.anon_id);
  if (ONLY_USER && userId !== ONLY_USER) continue;
  if (userId && EXCLUDE.has(userId)) continue;
  if (userId) attributed += 1;
  push(`funnel:${f.id}`, FUNNEL_EVENT[f.type] ?? f.type, userId ?? `anon:${f.anon_id}`, f.created_at, {
    platform: f.platform ?? null,
    source: f.source ?? null,
    $referrer: f.referrer ?? null,
    $raw_user_agent: f.user_agent,
    funnel_anon_id: f.anon_id,
    ...(userId ? {} : { $process_person_profile: false }),
  });
}

if (CUTOFFS || LIVE_FROM) {
  const before = events.length;
  const keep = events.filter((e) => {
    const cutoff = CUTOFFS?.[e.event] ?? CUTOFFS?.['*'];
    if (cutoff && e.timestamp <= new Date(cutoff).toISOString()) return false;
    if (LIVE_FROM && LIVE_EVENTS.has(e.event) && e.timestamp >= LIVE_FROM) return false;
    return true;
  });
  events.length = 0;
  events.push(...keep);
  console.log(`Gap fill: ${keep.length} of ${before} events are newer than the cutoffs.`);
}

events.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

// --- Report
const byName = {};
for (const e of events) byName[e.event] = (byName[e.event] ?? 0) + 1;
console.log(
  `\n${events.length} events for ${ONLY_USER ? '1 account' : `${users.length} accounts`} (${bots} bot funnel rows dropped, ${attributed} funnel rows attributed to an account):`,
);
console.table(byName);
console.log(`Range: ${events[0]?.timestamp} → ${events.at(-1)?.timestamp}`);

if (!SEND) {
  console.log('\nSample:', JSON.stringify(events.find((e) => e.event === 'user_signed_up'), null, 2));
  console.log('\nDry run. Pass --send to upload.');
  process.exit(0);
}

const BATCH = 500;
for (let i = 0; i < events.length; i += BATCH) {
  const batch = events.slice(i, i + BATCH);
  const res = await fetch(`${HOST}/batch/`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ api_key: TOKEN, historical_migration: true, batch }),
  });
  if (!res.ok) throw new Error(`batch ${i / BATCH}: ${res.status} ${await res.text()}`);
  process.stdout.write(`sent ${Math.min(i + BATCH, events.length)}/${events.length}\r`);
}
console.log(`\nDone: ${events.length} events sent.`);
