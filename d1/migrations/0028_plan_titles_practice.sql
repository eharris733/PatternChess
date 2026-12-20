-- Tester feedback, batches 2 to 5 (2026-12-19). Additive.

-- The player's own plan: {"order": ["endgames","train","openings","play"],
-- "openings": 3, "endgames": 2}. `order` holds the goals they kept, in their
-- order; the numbers are today's openings and endgames. Blunders and games
-- stay in daily_positions_goal / daily_games_goal. Written via profile.update,
-- validated by sanitizePlanPrefs (src/lib/planPrefs.ts). NULL = the default plan.
ALTER TABLE profiles ADD COLUMN daily_plan TEXT
  CHECK (daily_plan IS NULL OR json_valid(daily_plan));

-- The player's chess title (GM, NM, WFM…), read by the server from their
-- Lichess or Chess.com account (profile.refreshTitle), never written by the
-- client. `chess_title_for` is the pair of usernames it was read for, so a
-- changed username is looked up again.
ALTER TABLE profiles ADD COLUMN chess_title TEXT;
ALTER TABLE profiles ADD COLUMN chess_title_for TEXT;
ALTER TABLE profiles ADD COLUMN chess_title_checked_at TEXT;

-- Practice endgames (/endgames "Practice"): one row per player and position of
-- src/generated/practiceEndgames.json, on the same ladder as endgame_scenarios.
CREATE TABLE endgame_practice (
  user_id           TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  position_id       TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'passed', 'failed')),
  attempts          INTEGER NOT NULL DEFAULT 0,
  cycle_number      INTEGER NOT NULL DEFAULT 0,
  times_correct     INTEGER NOT NULL DEFAULT 0,
  times_attempted   INTEGER NOT NULL DEFAULT 0,
  last_drill_failed INTEGER NOT NULL DEFAULT 0 CHECK (last_drill_failed IN (0, 1)),
  last_played_at    TEXT,
  last_drilled_at   TEXT,
  next_drill_at     TEXT,
  created_at        TEXT NOT NULL,
  PRIMARY KEY (user_id, position_id)
);
