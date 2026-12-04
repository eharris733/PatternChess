-- Supporter thank-you email (2026-12-04): one row per player who was sent
-- the notifier's thank-you for becoming a Supporter (Stripe or App Store;
-- workers/notifier/src/supporterThanks.ts). The primary key is the
-- once-only guard: the Worker claims the row before sending and deletes it
-- again only when delivery fails. Kept out of email_sends on purpose: that
-- table's kind CHECK would need a rebuild (and email_clicks cascades from
-- it), and this email has no tracked links and must never space out or
-- count toward the reminder emails.
--
-- Additive: preview and production share this database.
CREATE TABLE IF NOT EXISTS supporter_thanks (
  user_id     TEXT PRIMARY KEY NOT NULL REFERENCES user (id) ON DELETE CASCADE,
  -- 'stripe' | 'apple': what made them a Supporter.
  source      TEXT NOT NULL CHECK (source IN ('stripe', 'apple')),
  to_email    TEXT NOT NULL,
  provider_id TEXT,
  sent_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
