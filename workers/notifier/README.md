# patternchess-notifier

Cloudflare Worker behind `email.patternchess.com`: the hourly training
reminders / weekly reports, plus the no-login `/settings`, `/unsubscribe` and
`/confirm` pages. See CLAUDE.md ("Email") for the product rules.

## Data: the app D1 (since 2026-11-22)

The Worker reads and writes the app D1 `patternchess-app` through the `DB`
binding in `wrangler.jsonc` (the same database the Pages Functions use). The
Postgres functions it used to call over PostgREST are ported to TypeScript:

| Postgres (Supabase)                       | Here                                   |
|-------------------------------------------|----------------------------------------|
| `email_candidates` / `email_outbox`       | `facts/core.ts` (facts SQL) + `rules/` (decisions), joined in `store.ts` `emailCandidates` |
| `email_report_data`                       | `facts/report.ts` `reportData`         |
| `email_prefs_json` + token RPCs           | `store.ts` `prefsJson`, `prefsByToken`, `updatePrefsByToken`, `unsubscribeByToken`, `confirmEmail` |
| `email_sends` / `email_confirmations` REST | `sendLog.ts` `insertSend`/`markSent`/`dropSend`, `store.ts` `newConfirmToken` |

Addresses come from better-auth's `user` table; Lichess sign-ins carry the
placeholder `<id>@lichess.invalid`, which counts as "no address" (as Supabase's
empty email did). A confirmed `profiles.contact_email` still wins.

Parity: on 2026-11-22 the TS engine was run against the local D1 copy of
production and compared with live `email_candidates(t, user)` for all 184
players at five hours (Sunday report hour, weekday morning/evening): identical
kinds, recipients, due/fresh counts and report numbers.

## Layout (email v2, 2026-12-02)

One hourly run: `store.ts emailCandidates` → `send.ts sendRow` per row.

```
src/
  index.ts            Worker entry: cron, /settings /unsubscribe /confirm /pause, /r/ (clicks), /board/ (images), /admin/*, /dev/*
  store.ts            emailCandidates/emailOutbox (the pipeline below) + the token pages' SQL
  facts/              per-player facts, batched (≤ 90 ids per statement, facts/batch.ts)
    types.ts            CandidateFacts, DecisionLoader, ContentLoader, LoaderRow
    core.ts             the core facts query, community Elo, sent dedupe keys, last variant per kind
    index.ts            DECISION_LOADERS (run for every candidate, before the rules)
                        CONTENT_LOADERS (run only for rows whose kind is in the loader's `kinds`)
    report.ts reportMath.ts  weekly numbers (reportData) + week over week (reportDeltaLoader; reportMath is pure,
                        import-free, shared with scripts/email/notes.ts, owns the PATH_RUNGS copy)
    featured.ts         feature 1: the most overdue live tactic/endgame position
    plan.ts             feature 5: the full daily plan (useDailyPlan's numbers)
    lesson.ts courseMatch.ts  feature 12 (+ the plan's lesson step): followed course, next open lesson, matching mistakes
    winback.ts          feature 4: lastTrainedLocal / lapse (decision) + the queue then vs now (content)
    milestones.ts       feature 7: milestones reached in the last 72 h
    streak.ts           feature 11: freeze spent (decision) + longest / next freeze (content)
    recent.ts           feature 9: yesterday's games, rating vs a week ago
    note.ts             feature 3: this week's email_notes row
    sendHour.ts         feature 8: the learned send hour
  rules/              which email this hour: one module per kind, order in rules/index.ts (table below)
    index.ts            decide(): confirm gate → address → ANY_HOUR_RULES → send hour + 20 h spacing → SEND_HOUR_RULES
    sendHour.ts         when "send hour" is (isSendHour is the only place rules ask)
    time.ts types.ts    local time, comparisons; RuleContext / RuleHit {kind, dedupeKey?, meta?} / DecisionExtras
  templates/          rendering
    types.ts            EmailKind, EmailData (every feature field), EmailLinks, RenderedEmail, LinkKey
    layout.ts           the shell ('branded' card or the 'plain' personal note), footer
    blocks.ts           p, streak, stats, cta, events, board, plan, note, deltaStats (HTML + text renderers)
    format.ts           esc, plural, num, planLine, palette (locale-aware)
    kinds/<kind>.ts     one renderer per kind
    sections/*.ts       sections the kinds include: featured, plan, recent, day, report (note + delta); [] without data
  copy/               words, by kind and locale: copy/<kind>/<locale>.ts + index.ts (falls back to en)
    variants.ts         the variant engine (pickVariant / pickSlots)
    translated.ts       TRANSLATED_KINDS: kinds that render in es/pt
    common/             greeting, sign-off, footer, block labels
    snippets.ts         shared helpers for variants (fit, lowerFirst, …)
  links.ts            signed click tracking (/r/<sendId>/<key>?to=&s=) + the board-URL secret (boardSecret)
  holdout.ts          the holdout group (HOLDOUT_PCT, default 5%)
  send.ts sendLog.ts  the send path and the email_sends writes
  pause.ts            /pause?t= (win-back step 4's one-click pause)
  board/              feature 1: board PNGs (url.ts, route.ts, render.ts + png.ts, fen.ts, san.ts UCI → SAN, pieces.ts generated)
  courses.ts courseCatalog.ts  courses production shows + pacing; courseCatalog.ts is generated (scripts/gen-courses.mjs)
  preview/sample.ts   sample EmailData (SAMPLE_MINIMAL + SAMPLE_FULL, every field) for previews and tests
scripts/
  preview.ts          npm run email:preview
  gen-board-pieces.mjs  rasterizes the Chessnut set (Apache-2.0) into src/board/pieces.ts; by hand only
  gen-courses.mjs     copies src/generated/courses-catalog.json into src/courseCatalog.ts after courses:sync
```

**Kinds and rule order** (`rules/index.ts`; the first rule that applies wins):

| Order | Kind | Fires when | Dedupe key |
|---|---|---|---|
| gate | confirm | a typed-in contact address is unconfirmed: at most every 23 h, and nothing else goes out | `confirm:<local date>` |
| gate | (none) | no address (Lichess sign-in without a confirmed contact address) | |
| any hour | welcome | account < 2 days, nothing sent yet, has positions or is ≥ 3 h old | `welcome` |
| send hour | ready | positions exist, never trained, no ready yet, account 20 h – 14 days | `ready` |
| send hour | milestone | a milestone reached in the last 72 h (waits a day on the report's Sunday) | `milestone:<id>` |
| send hour | weekly_report | reports on, has trained, **last training ≤ 28 local days ago** (`REPORT_RECENT_DAYS`, win-back's `lastTrainedLocal`), local Sunday, none in 6 days | `day:<local date>` |
| send hour | streak_saved | 1–2 local days after a streak freeze was spent, streak alive | `streak_saved:<date>` |
| send hour | streak_at_risk | streak ≥ 2, last trained local yesterday, < 6 unanswered | `day:<local date>` |
| send hour | lesson_open | the followed course's next lesson is open, no lesson finished today, **a lesson finished or training within 14 local days** (`LESSON_RECENT_DAYS`), and **not past win-back** (last training ≤ 27 local days ago, `WINBACK_LAST_DAY`) | `lesson:<slug>:<day>` |
| send hour | winback | lapsed (last training 2+ local days ago), positions due: steps 1–4 in order from days 2, 5, 10, 21, ≥ 3 days apart | `winback:<last trained date>:<step>` |
| send hour | daily_plan | positions due, not trained today, not lapsed, the reminder back-off | `day:<local date>` |

**Every send carries a dedupe key**, so an overlapping run (the cron plus
`/admin/run`, a re-delivered cron) can never send the same email twice: the
second run's insert hits the unique `(user_id, dedupe_key)` index and is
skipped as a duplicate (holdout rows carry the key too). Once-only kinds
(milestone, streak_saved, lesson_open, winback, welcome, ready) use their own
key; every other send-hour kind gets `day:<local date>` from `decideHit`
(`dayDedupeKey`), and the hourly confirm `confirm:<local date>`. A day key
never blocks a legitimate send: send-hour emails are ≥ 20 h apart, so two
share a local day only when the send hour moves from the day's first hours
to its last (the second waits a day); a confirm due 23 h after one sent in a
day's first hour waits for the next day's first hour. The app-triggered
confirm (`sendConfirm`: save, resend) has no key. `day:` and `confirm:` keys
are left out of `ctx.extras.sentKeys` (no rule looks them up).

"Send hour" = the player's send hour (`rules/sendHour.ts`) and ≥ 20 h since
the previous non-confirm email. Reminder kinds (reminders on) back off to
weekly after 3 unanswered and stop after 6. A rule that needs decision facts
(`ctx.extras`: milestones, streak, lessonOpen, winback) stays silent when
its loader didn't run.

## Adding to it

- **A new kind**: add it to `EMAIL_KINDS` (`templates/types.ts`), a rule in
  `rules/<kind>.ts` registered in `rules/index.ts` (mind the order; a once-only
  email returns `{ kind, dedupeKey, meta }`: the partial unique index
  `(user_id, dedupe_key)` on `email_sends` guarantees one send per key, and
  `ctx.extras.sentKeys` lets the rule move on to its next candidate instead of
  losing the hour; a send-hour kind without its own key gets `day:<local date>`
  automatically), a renderer in `templates/kinds/<kind>.ts` wired into
  `templates/index.ts`, copy in `copy/<kind>/en.ts` + `index.ts`, sample data
  in `preview/sample.ts`, and decide whether it is held out (`holdout.ts`)
  and whether it is a reminder kind (`REMINDER_KINDS` in `rules/index.ts`).
- **Facts**: a loader gets *all* rows of the run (hundreds of players): one
  or two statements per chunk via `facts/batch.ts` (`allForUsers`, ≤ 90 ids;
  D1 caps bound parameters at 100), never a per-player query loop. A
  `DecisionLoader` runs for every candidate before the rules (keep it
  cheap; only for data a *rule* needs); a `ContentLoader` runs only for rows
  of the kinds it lists. Register it in `facts/index.ts`. A loader that throws
  is logged and skipped and the email still goes out without its field, so
  every template must render from `SAMPLE_MINIMAL`.
- **Copy**: words live in `copy/<kind>/en.ts` (`XCopy = typeof xEn`, looked
  up through `copy/<kind>/index.ts`), never hard-coded in a template. Slots
  are pools of `v('<letter><n>', d => string | null)`: **pool[0] must always
  render** (it is checked with `SAMPLE_MINIMAL`); a variant that needs data
  returns null without it. Ids are unique within a kind and are the stats key
  (`email_sends.variant`): never reuse a retired id for different words, and
  keep keys and ids stable because es/pt copy must match them
  (`copy/translated.test.ts`). Subject ≤ 70 characters, preheader ≤ 110.
  Rules from CLAUDE.md "Site copy": direct, warm, chess-literate; "Elo",
  never "ELO"; intervals *widen*; no emoji (tests scan for
  `\p{Extended_Pictographic}`); no "it's not X, it's Y" pattern; never a
  number the data doesn't have; never name opponents; never show
  `featured.bestSan` before the drill. **Transactional only: no supporter
  pitch or marketing in any email.**
- **Links**: `links.app(key, path)` for anything in the app (tracked through
  `/r/`, utm added). Add a `LinkKey` to `LINK_KEYS` only when none fits.
  Settings, unsubscribe, pause and confirm links are never tracked.
- **Migrations**: the app D1 is shared with production; additive only, see
  CLAUDE.md "Database migrations". Register columns in
  `functions/_shared/schema.ts`. Email v2 added `0013_email_v2.sql`
  (email_sends variant/meta/dedupe_key/holdout/status, email_clicks,
  email_notes, profiles.locale, email_hour_source) and
  `0016_streak_freeze_notice.sql` (profiles.streak_freeze_spent_on/_days).
- **Tests** sit next to the code (`*.test.ts`); SQL tests use `openTestD1()`
  (`functions/_shared/rpc/testD1.ts`, the real migrations).

## How it works

**The send path** (`send.ts sendRow`): holdout players get a log row
(`holdout = 1`, would-be variant, nothing sent). Everyone else: the
`email_sends` row is inserted first as `pending` (a used `dedupe_key` makes
the insert a no-op: already sent, skip), the email is rendered with tracked
links carrying that id, sent with `List-Unsubscribe` (+ `Reply-To` when
`REPLY_TO` is set and the email allows it), then marked `sent` with the
provider id and variant. Anything failing before delivery deletes the row
(the next hour retries; the key is freed). Once the email is out the row is
never deleted: if the `sent` update fails it is logged and the row stays
`pending`, which counts as sent for spacing and dedupe (`facts/core.ts` counts
every row whatever its status), so the email can't go out again
(`admin.emailStats` counts only `sent` rows, so such a send is missing from
the stats).

**Query budget** (`index.ts` `runOutbox`): D1 allows 1,000 queries per Worker
invocation on Workers Paid (a `db.batch()` counts as one). The decide and
content stages cost about 0.2 statements per opted-in player (batched, ~190
for 900 players); a send costs 2 (the pending insert, the `sent` update), a
confirm 3, a holdout row 1. The run counts its statements (`db.ts`
`countQueries`) and stops sending before one could pass 900, keeping 100 for
the learned send hours and the health checks after it; the summary then says
"over the query budget". With `MAX_PER_RUN = 300` that only bites past ~1,000
opted-in players; past that, split the run (for example by timezone).

**Copy variants** (`copy/variants.ts`): a kind's copy declares slots (subject,
preheader, opener, closer, …), each a pool of variants (`v('s2', d => …)`;
`null` = needs data the player doesn't have). `pickSlots` picks one per slot,
deterministically from `<userId>|<local date>|<kind>|<slot>`, avoiding the
id the player got last time for that kind (`email_sends.variant`), and
returns the combined id (`daily_plan:s3.p1.o2.c1`; `daily_plan@es:…` for
Spanish copy) that the send logs. `daily_plan` is the worked example.

**Click tracking** (`links.ts`): `links.app(key, path)` in a template gives
`https://email.patternchess.com/r/<sendId>/<key>?to=<path>&s=<sig>` (direct
app links in previews/dry runs). GET records `email_clicks` and 302s to
`APP_URL + path + &ev=<sendId>`; a bad signature redirects to the app home
without a row; HEAD never records. Signed with `LINK_SECRET`, else derived
from `ADMIN_SECRET`. In the app, `src/lib/emailVisit.ts` (run at boot from
`main.tsx`) sends PostHog `email_open_app` `{ send_id, email_kind
(utm_campaign), email_link (utm_content), path }` and drops `ev` from the URL.
`admin.emailStats.links` counts clicks per link key within each kind
(EmailStatsCard's link table).

**Holdout** (`holdout.ts`): `hash32('holdout:' + userId) % 100 < HOLDOUT_PCT`
never gets ready / streak_at_risk / daily_plan / winback / streak_saved /
lesson_open. welcome, confirm, weekly_report and milestone always go out.
`admin.emailStats` returns per kind, per variant and holdout-vs-treated
return rates (EmailStatsCard on /analytics).

**Your own position, the plan, lessons** (features 1, 5, 12):
`facts/featured.ts` picks the most overdue live tactic/endgame position
(openings and retired rows excluded, like the due queue).
`blunders.played_move` is UCI; `board/san.ts` turns it into SAN without
chess.js, and the engine's best move is never loaded. `sections/featured.ts`
shows it as a board ("You played Nc3 here. What's stronger?") linking to
`/training?b=<id>` (the app turns that into a one-position `blunderIds`
focus; `RequireAuth` keeps the query through sign-in). Board images:
`/board/v1/<sig>/<ranks>-<w|b>[-<uci>].png` (`board/url.ts`), a pure-TS PNG
(`board/render.ts` + `png.ts`, Chessnut pieces, 640 px shown at 320) served
immutable and edge-cached; bump `v1` when the drawing changes. `<sig>` is
HMAC-SHA256 of the rest (`links.ts` `boardSecret`: `LINK_SECRET`, else
`ADMIN_SECRET`, under its own label; sync SHA-256 from `hash.ts`) cut to 12
base64url characters, so the URL stays short and deterministic (one cached
image per board) and only boards our emails link get drawn: a missing or
wrong signature is a `no-store` 404 before any cache lookup or rendering.
Templates build them with `links.board(fen, opts)`. Rotating the secret
breaks the images in emails already sent. `npm run email:preview` signs with
`ADMIN_SECRET`/`LINK_SECRET` from its environment and links `EMAIL_URL`.
`facts/plan.ts` mirrors `useDailyPlan` (positions without openings, opening
reviews `min(OPENINGS_PER_DAY, …)`, play-outs `min(PLAYOUTS_PER_DAY, …)`, the
lesson step, games; constants parity-tested) for the `plan` block in
welcome, daily_plan, streak_at_risk and winback. `facts/lesson.ts` finds the
followed course's next open lesson (only courses production shows, supporter
days only for players with perks) for `lesson_open` and the plan step.

**Rotating copy in welcome / ready / daily_plan / weekly_report / confirm**
(feature 2): each kind's `copy/<kind>/en.ts` has 4–8 variants per slot
(confirm: 2); pool[0] of each slot is the pre-v2 copy. Data-driven variants
read `d.featured`, `d.recent`, `d.plan`, `d.reportDelta`, `d.streakFacts`,
`d.localDow` and return null without them; none reveals `featured.bestSan`.
Shared helpers: `copy/snippets.ts`. `copy/rotating.test.ts` renders every
variant, checks the 70/110-character subject/preheader limits and scans for
emoji, "ELO", the "it's not X" pattern and stock phrases.

**Day of week** (feature 10, `templates/sections/day.ts`, words in
`copy/day/`): `dayLine(d)` gives a line for Monday, Wednesday, Friday,
Saturday and Sunday (rotating when a day has several) and null on Tuesday
and Thursday; `daySection` puts it in daily_plan; `daySubject(d, n)` is a
Monday/Friday/Sunday subject for copy pools.

**Plain layout + Reply-To** (feature 13): `style: 'plain'` renders a
personal note: white page, no card, wordmark or label, CTAs as underlined
links, signed "Elliot / PatternChess", same footer (settings, one-click
unsubscribe, postal address). **welcome** uses it (group C may use it for a
winback step); everything else stays branded. Reply-To (`REPLY_TO` var) goes
on every kind except **confirm** (`replyTo: false`: a one-link functional
email, and a reply to it isn't a conversation). Some welcome and
weekly_report closers ask a question to answer by reply; that is safe with
`REPLY_TO` unset too, because a reply then goes to the From address
`elliot@patternchess.com`, a real inbox (it already receives `ALERT_TO`
mail).

**Send-time learning** (feature 8, `facts/sendHour.ts` + `rules/sendHour.ts`):
reminders go out an hour before the player usually starts training. From
the first `training_sessions` start of each local day (newest 30 days within
60), in the player's timezone (DST-safe), the busiest hour wins (each hour
scored 2·itself + its neighbours, ties to the earlier hour), needing ≥ 5 days
and ≥ 40% of them in that three-hour window; a send hour outside 06–22 is
dropped. `email_hour_source = 'user'` always keeps `email_hour`; otherwise
the learned hour wins, else `email_hour`. Day rules keep their day
(weekly_report = local Sunday, at the learned hour). Once a day (the 04:00 UTC
cron) `persistLearnedHours` writes changed hours to `profiles.email_hour` with
source `'auto'`, so /profile and /settings show the real send hour.

**Languages** (feature 15): `profiles.locale` (written by the app's language
picker, and once after sign-in when empty) picks es/pt copy. A kind renders
in Spanish/Portuguese only when listed in `copy/translated.ts`
(`TRANSLATED_KINDS`); every other kind renders entirely in English, footer
included, so nobody gets a half-translated email. Shared words (greeting,
footer, plan line, streak/events labels) are `copy/common/{en,es,pt}.ts`;
`templates/format.ts` `num`/`plural`/`countOf`/dates take a locale, and
`hi`/`planLine` read `d.locale`. `copy/translated.test.ts` checks every kind
renders in es/pt and that translated copy has the English keys and variant
ids. The no-login pages (`/settings`, `/unsubscribe`, `/confirm`) are still
English.

## Deploying

**Release order for email v2** (each step works with the previous one
still live; the reverse doesn't):

1. Apply `0013_email_v2.sql` and `0016_streak_freeze_notice.sql` remotely
   (`npx wrangler d1 migrations apply patternchess-app --remote --config
   d1/wrangler.jsonc`, see CLAUDE.md "Database migrations"). The live Pages
   code and Worker run fine on the migrated schema (new columns have
   defaults).
2. Deploy Pages (preview or main). The new Pages code needs the migrations:
   `profile.updateStreak` writes `streak_freeze_spent_on`/`_days` (0016),
   `profile.update` writes `email_hour_source` and `locale` (0013), and
   `admin.emailStats` reads `email_sends.status`/`holdout`/`variant` and
   `email_clicks` (0013).
3. Deploy the Worker (first command below).

### Release checklist

- [x] 0013 + 0016 applied remotely (step 1), before any Pages deploy
      (2026-12-02, tested first on a production export).
- [x] `LINK_SECRET` (optional Worker secret): set 2026-12-02. If unset, click and board URLs
      are signed with a key derived from `ADMIN_SECRET`. Set it before the
      first v2 send if you want them independent; changing it later breaks
      the board images and click tracking of emails already sent.
- [x] `HOLDOUT_PCT` (`wrangler.jsonc` var): "0" at launch (2026-12-02); "15" since 2026-12-05 (the control group).
- [x] Weekly notes: repo variable `EMAIL_NOTES_MODE` (`write` since 2026-12-02) (`write` to store notes,
      anything else = 3-player dry run) and the workflow secrets
      `CLAUDE_CODE_OAUTH_TOKEN`, `CLOUDFLARE_API_TOKEN`,
      `CLOUDFLARE_ACCOUNT_ID`, `NOTIFIER_ADMIN_SECRET`.
- [x] `REPLY_TO` (var): elliot@patternchess.com (Google Workspace inbox).
- [x] `SEND_MODE` untouched (`live`).
- [x] After the Worker deploy, a dry run (below) and `/admin/preview` of a
      board email to check the images load (Worker 020c6564, 2026-12-02).

The cutover is done: the deployed Worker has been this D1 build since
2026-11-23 (`SUPABASE_SERVICE_ROLE_KEY` deleted). Deploy changes with the
first command below; run any new D1 migration remotely first. The original
cutover steps were:

```sh
cd ~ && npx --prefix ~/PatternChess wrangler deploy --config ~/PatternChess/workers/notifier/wrangler.jsonc
npx --prefix ~/PatternChess wrangler secret delete SUPABASE_SERVICE_ROLE_KEY --config ~/PatternChess/workers/notifier/wrangler.jsonc
```

`ADMIN_SECRET` stays as is. `SEND_MODE` keeps its meaning: anything but
`"live"` sends only to `TEST_RECIPIENTS`. A dry run right after deploying:
`curl -X POST -H "Authorization: Bearer $ADMIN_SECRET" "https://email.patternchess.com/admin/run?dryRun=1"`.

## Events near you (weekly_report)

Players who saved a US state (`profiles.events_state`, picked on the
dashboard's Upcoming OTB events card) get an "Events near you" section at the
end of the weekly report: up to 5 OTB tournaments in that state over the next
14 days, one line each (title, date, club, link), plus a link to the state's
page. Listings only, no pitch. `events.ts` reads the public
`events.patternchess.com/api/events?state=XX&to=…` at send time, once per
state per run (4 s timeout); any failure leaves the section out and the report
still goes. The rule (`eventsRegionFor`) lives in `rules/index.ts`; the state names
are a copy of `src/lib/usStates.ts` (`usStates.ts`, parity-tested in
`events.test.ts`). `EVENTS_URL` (optional var) overrides the API origin.

## Weekly report extras (features 3, 6) and the latest games (feature 9)

- **Notes on your week** (`facts/note.ts`, `sections/report.ts` `noteSection`):
  a ≤ 60-word note per player in D1 `email_notes`, keyed by the player's local
  Monday (`week_start`). Written offline by `scripts/email/notes.ts`, run by
  `.github/workflows/email-notes.yml` on Saturday 18:00 UTC: one statement per
  fact (every eligible player at once: reports + email on, an address,
  English, trained in the last 14 days) → a fact sheet with no ids or names →
  Claude through the Claude Code CLI (`claude -p --json-schema`, subscription
  via `CLAUDE_CODE_OAUTH_TOKEN`, never the paid API), 6 sheets per call →
  `validateNote` (numbers and capitalised names must come from the sheet; no
  emoji, "ELO", selling, guilt, contrast pattern, squares, greetings) → one
  retry with the reasons → `templateNote`. Unchanged facts (`facts_hash`) skip
  a player. Notes older than 8 weeks are pruned. Nothing is written until the
  repo variable `EMAIL_NOTES_MODE=write`; otherwise the run is a 3-player dry
  run. The repo and so its Actions logs are public: the job logs counts,
  rejection rule codes (`NOTE_RULES` in `noteWriter.ts`; the detailed reasons
  go back to Claude only) and log-safe errors (`LogSafeError` / `logSafe`:
  exit codes, error classes and byte counts, never Claude's output, wrangler's
  output or a JSON parse message, all of which can quote notes or facts).
  `--print` is local only (refused with `--remote`). Locally: `npm run email:notes -- [--persist-to DIR] [--dry --print]
  [--writer template]`; typecheck `npm run typecheck:email`.
- **Week over week** (`facts/report.ts` `reportDeltaLoader`, `sections/report.ts`
  `deltaSection`): the stats table gains a change column vs the 7 days before;
  then personal bests (`reportMath.ts` `PERSONAL_BEST_IDS`), path rungs
  climbed (`PATH_RUNGS`, parity-tested against `src/lib/progression.ts`), the
  most-drilled motif's first-try success (when it names the week's top
  motif, the copy's own motif line is left out: `kinds/weekly_report.ts`
  `deltaNamesMotif`), and the toughest position (failed
  this week, most lifetime misses) as a board linking to `/training?b=<id>`.
  There is no per-attempt log, so "drilled" counts positions by
  `last_drilled_at`.
- **Latest games** (`facts/recent.ts`, `sections/recent.ts`, in daily_plan and
  streak_at_risk): one line for a rough day (≥ 3 new blunders from yesterday's
  games, local time) and/or a rating gain (≥ 10 this week in the most-played
  rated time control); nothing for 0 games yesterday or a drop.

## Supporter thank-you (2026-12-04)

`supporterThanks.ts` sends one personal note to each new Supporter (Stripe or
App Store): thanks, what's unlocked, an invitation to reply with anything
they'd add or change, and how to manage the plan. It lives outside the outbox:

- **Once only**: D1 `supporter_thanks` (migration 0022), claimed with
  `INSERT … ON CONFLICT DO NOTHING` before sending, deleted again only if
  delivery throws. Nothing goes to `email_sends` (its kind CHECK would need a
  rebuild), so it never spaces out or counts toward the reminder kinds.
- **Triggers**: RPC `sendSupporterThanks(userId)` from Pages (Stripe webhook
  after a sync with perks, App Store verify and notifications), plus the
  hourly `sweepSupporterThanks` after the outbox (≤ 25 per run).
- **Who**: perks via Stripe with `first_supported_at`, or a running App Store
  subscription first seen, within `THANKS_WINDOW_DAYS` (7). Grants get none.
  Address = confirmed contact address, else the verified sign-in address;
  reminder settings don't matter, one-click unsubscribe does. `SEND_MODE` applies
  (a test-mode skip claims nothing).
- **Admin**: `GET /admin/supporter-thanks?locale=es&source=apple&name=Ada&format=text`
  previews; `POST /admin/supporter-thanks?user=<uuid>[&force=1][&dryRun=1]`
  sends (force = past the window, still once only).

## Win-back, milestones, streak notices (features 4, 7, 11)

**Win-back** (`rules/winback.ts`, `facts/winback.ts`, `copy/winback/`): a
player who has trained before and whose last training (the later of
`profiles.last_drill_local_date` and the last drilled position, local date)
is 2+ local days ago is *lapsed*. Lapsed players with positions due and
reminders on get four emails, one per window, once per lapse
(`winback:<last trained date>:<step>`):

| Step | Local days away | Angle |
|---|---|---|
| 1 | 2–4 | the queue grew (now vs when they stopped, new positions from games since) |
| 2 | 5–9 | one position from their own games (`d.featured`, feature 1) |
| 3 | 10–20 | progress that's waiting: positions one review from mastered, mastered so far |
| 4 | 21–27 | "Should I stop emailing you?" (plain style) with a one-click pause |

Steps go out **in order**, each on the first free send hour on or after its
day (a Sunday report takes its day; the step goes on Monday) and at least
`WINBACK_MIN_GAP_DAYS` (3) after the previous step (`nextWinbackStep`; the
decision loader reads this lapse's sent steps and when the last one went out).
A sequence starts (step 1) only by day 27 and a late one finishes by day 45
(`WINBACK_SEQUENCE_END_DAY`). On time that is days 2, 5, 10, 21 as before; a
late start no longer jumps into the step its day count lands on (at launch on
2026-12-02, players already 5–27 days away got step 2 or 3 straight away, 20
of them step 2 within ~3 days of step 1; fixed 2026-12-05). Training again starts a new lapse. **daily_plan skips lapsed
players** (`isLapsed`), so the plan reminder is now the day-after nudge for
players who trained yesterday (when streak_at_risk doesn't apply) plus the
never-trained activation reminders (the 3-unanswered weekly back-off still
governs those). For a lapsed player that means, over 30 days: day 1
streak_at_risk (or daily_plan), days 2, 5, 10, 21 win-back, nothing else
except the Sunday report while reports are on, which stops once the last
training is more than 28 local days ago (`rules/winback.test.ts` simulates
it). Without the win-back facts the old daily_plan rule applies.
**Pause**: `/pause?t=<email_unsub_token>` (`pause.ts`; GET asks, POST sets
`email_reminders = 'off'`; reports and the opt-in stay; the page links
/settings). The link is never tracked, like /settings.

**Milestones** (`rules/milestone.ts`, `facts/milestones.ts`, `copy/milestone/`),
once each (`milestone:<id>`), best first, only ones reached in the last 72 h
(no backlog on deploy): `streak-7/30/100` (reached in the last 3 local days,
still alive), `path-rung-<N>` (lifetime `blunders_attempted` crossed a
`PATH_RUNGS` rung in the window), `first-mastered` (a position reached cycle
4 in the window, its next review the 56-day maintenance gap, and nothing was
mastered before; shown as a board), `ach-<id>` (an achievement held by < 5%
of players per `achievement_rarity_cache` with ≥ 20 players, recorded after
the player's first recorded batch, excluding streak/master-1, which are
milestones of their own). Rarity lines only when the app shows one. Not a
reminder kind (the holdout gets it); needs reminders or reports on; on the
weekly report's Sunday it waits a day.

**Streak notices** (`facts/streak.ts`, `rules/streak_saved.ts`, migration
`0016_streak_freeze_notice.sql`): `profile.updateStreak` stamps
`profiles.streak_freeze_spent_on` (the local day the player came back) and
`streak_freeze_spent_days` whenever `computeNextStreak` spends freezes
(`recordStreakActivity` already sends `freezesUsed`). `streak_saved` goes out
1–2 local days later while the streak is alive, once per freeze day
(`streak_saved:<date>`), ordered before streak_at_risk. `d.streakFacts`
(`longest`, `nextFreezeAt` = next multiple of 7 unless at the cap of 2,
`freezeUsedOn`, `freezeDays`) feeds the streak_at_risk, streak_saved and
milestone copy (and weekly_report).

## Local

```sh
npm run typecheck:notifier
npx vitest run workers/notifier     # rules, facts SQL (store.test.ts), send path, links, holdout, variants, migration, every template
npm run email:preview -- out        # every kind, sample + minimal data, to out/; EVENTS_STATE=MA for live events
npx wrangler dev --config workers/notifier/wrangler.jsonc --local --port 8791 \
  --persist-to .wrangler/state --var SEND_MODE:test     # uses the local D1 copy (scripts/dev-api.sh's)
```

`.dev.vars` here holds `ADMIN_SECRET` for `/admin/*`. `/admin/preview` takes
`&locale=es` and `&variant=s2.o1` to preview other copy; `format=json` shows
the decision (kind, dedupe key, meta), the data and the variant.

Vars: `HOLDOUT_PCT` (default 5, "0" = off), `REPLY_TO` (unset = no Reply-To),
`LINK_SECRET` secret (optional; signs click and board URLs, else derived
from `ADMIN_SECRET`). Migrations `0013_email_v2.sql` and
`0016_streak_freeze_notice.sql` must be applied remotely before Pages or the
Worker is deployed (release order under Deploying).
