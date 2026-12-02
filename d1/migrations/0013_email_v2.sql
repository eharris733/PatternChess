-- Email v2 (2026-12-02): the foundation for the notifier's second round
-- (workers/notifier/README.md). Additive and production-safe: preview and
-- production share this database.
--
-- 1. email_sends is rebuilt (SQLite can't change a CHECK in place) to accept
--    the new kinds and carry the copy variant, per-send metadata, a once-only
--    dedupe key, a holdout flag and a status. Every row is copied with its id.
-- 2. email_clicks: one row per tracked link click (/r/<sendId>/<key> on the Worker).
-- 3. email_notes: the weekly report's personal note, written offline by a
--    batch job (Claude or a template), read by the Worker.
-- 4. profiles.locale (email language) and profiles.email_hour_source (who
--    picked the send hour: the default, the player, or send-time learning).
--
-- NOTE for any later rebuild of email_sends: email_clicks references it with
-- ON DELETE CASCADE, so DROP TABLE email_sends would delete every click. Copy
-- email_clicks aside first (or rebuild both).

-- ---------------------------------------------------------------------------
-- 1. email_sends rebuild
-- ---------------------------------------------------------------------------
-- Nothing references email_sends yet, so the drop below cascades nowhere.
CREATE TABLE email_sends_new (
  id          INTEGER PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('confirm', 'welcome', 'ready', 'streak_at_risk',
                                            'daily_plan', 'weekly_report', 'reminder', 'report',
                                            'winback', 'milestone', 'streak_saved', 'lesson_open')),
  to_email    TEXT NOT NULL,
  provider_id TEXT,
  sent_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- Copy variant the email was rendered with, e.g. 'daily_plan:s3.o1.c2'
  -- (workers/notifier/src/copy/variants.ts); NULL = no variants.
  variant     TEXT,
  -- Per-send facts, e.g. {"step":2}, {"milestone":"streak-30"}, {"blunderId":"…"}.
  meta        TEXT CHECK (meta IS NULL OR json_valid(meta)),
  -- Once-only sends (milestones, win-back steps): unique per user when set.
  dedupe_key  TEXT,
  -- 1 = the player is in the holdout group: logged, never sent.
  holdout     INTEGER NOT NULL DEFAULT 0 CHECK (holdout IN (0, 1)),
  -- 'pending' while the send is in flight (the row is inserted first so its
  -- id can go into the tracked links); 'sent' once delivered (or, with
  -- holdout = 1, logged). A failed send deletes its row.
  status      TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('pending', 'sent'))
);

INSERT INTO email_sends_new (id, user_id, kind, to_email, provider_id, sent_at)
  SELECT id, user_id, kind, to_email, provider_id, sent_at FROM email_sends;

DROP TABLE email_sends;
ALTER TABLE email_sends_new RENAME TO email_sends;

CREATE INDEX email_sends_user_sent_idx ON email_sends (user_id, sent_at DESC);
CREATE UNIQUE INDEX email_sends_dedupe_idx ON email_sends (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX email_sends_kind_sent_idx ON email_sends (kind, sent_at);

-- ---------------------------------------------------------------------------
-- 2. email_clicks
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS email_clicks (
  id         INTEGER PRIMARY KEY,
  send_id    INTEGER NOT NULL REFERENCES email_sends (id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
  -- Short link key: 'train', 'drill', 'dashboard', 'lesson', … (links.ts LinkKey).
  link       TEXT NOT NULL,
  clicked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS email_clicks_send_idx ON email_clicks (send_id);

-- ---------------------------------------------------------------------------
-- 3. email_notes (weekly report personal note)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS email_notes (
  user_id    TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
  -- Local Monday of the reported week, YYYY-MM-DD.
  week_start TEXT NOT NULL,
  body       TEXT NOT NULL,
  source     TEXT NOT NULL CHECK (source IN ('claude', 'template')),
  -- Hash of the facts the note was written from (regenerate when they change).
  facts_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, week_start)
);

-- ---------------------------------------------------------------------------
-- 4. profiles
-- ---------------------------------------------------------------------------
-- Email language; NULL = English (the app's locale picker writes it).
ALTER TABLE profiles ADD COLUMN locale TEXT CHECK (locale IS NULL OR locale IN ('en', 'es', 'pt'));

-- Who chose email_hour: 'default' (never chosen), 'user' (picked in /profile
-- or on the Worker's /settings page; send-time learning never overrides it)
-- or 'auto' (send-time learning moved it). We can't know which existing rows
-- were picked by hand, but every profile is created with email_hour = 18, so
-- any other hour was a choice: those become 'user', the rest stay 'default'.
ALTER TABLE profiles ADD COLUMN email_hour_source TEXT NOT NULL DEFAULT 'default'
  CHECK (email_hour_source IN ('default', 'user', 'auto'));
UPDATE profiles SET email_hour_source = 'user' WHERE email_hour <> 18;
