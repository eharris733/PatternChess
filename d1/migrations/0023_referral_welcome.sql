-- Two-sided referral reward (2026-12-05): the friend who joins from an
-- invite link and trains their first 20 positions also gets a month of
-- Supporter perks, as a grant with source 'referral_welcome' (user_id = the
-- friend, referee_id = the friend too, so the unique (source, referee_id)
-- index keeps it once per friend). The referrer's own reward stays
-- source 'referral'.
--
-- SQLite can't change a CHECK in place, so the table is rebuilt. The CHECK
-- also gains 'comp' (hand-given grants), which production already allowed
-- through a manual change made outside these migrations. No other table
-- references supporter_grants. Additive in effect: every existing row
-- carries over unchanged.
CREATE TABLE supporter_grants_new (
  id          TEXT PRIMARY KEY NOT NULL,
  user_id     TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
  source      TEXT NOT NULL CHECK (source IN ('referral', 'comp', 'referral_welcome')),
  referee_id  TEXT REFERENCES user (id) ON DELETE SET NULL,
  starts_at   TEXT NOT NULL,
  ends_at     TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO supporter_grants_new (id, user_id, source, referee_id, starts_at, ends_at, created_at)
  SELECT id, user_id, source, referee_id, starts_at, ends_at, created_at FROM supporter_grants;

DROP TABLE supporter_grants;
ALTER TABLE supporter_grants_new RENAME TO supporter_grants;

CREATE INDEX supporter_grants_user_idx ON supporter_grants (user_id, ends_at);
CREATE UNIQUE INDEX supporter_grants_referee_idx ON supporter_grants (source, referee_id) WHERE referee_id IS NOT NULL;
