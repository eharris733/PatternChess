-- More covering indexes for whole-table and many-player aggregates
-- (2026-12-04, after 0020). Each query below read full rows (games carry
-- their PGN, blunders their JSON payloads); with these they read only the
-- index. Timings are D1's 7-day averages before this migration.

-- eloGainedByUser (leaderboard Elo tab, landing.stats): 4.4 s, 132k rows.
-- Also covers admin.kpis' per-platform user/game counts (284 ms).
CREATE INDEX IF NOT EXISTS games_rating_series_idx
  ON games (platform, user_id, time_category, played_at, user_rating, rated);

-- The notifier's hourly facts query (workers/notifier/src/facts/core.ts):
-- per-player due/live counts, last trained, fresh blunders. 0.2–0.85 s every hour.
CREATE INDEX IF NOT EXISTS blunders_user_due_idx
  ON blunders (user_id, kind, retired_at, next_drill_at, last_drilled_at, created_at);

-- The daily social "fall" candidates (scripts/social/select.ts): 5.4 s.
-- Not a partial index: the query names retired_at, and SQLite only treats an
-- index as covering when every referenced column is in it. The games join
-- names this index with INDEXED BY (the planner otherwise takes the primary
-- key, which reads the whole row, PGN included).
CREATE INDEX IF NOT EXISTS blunders_tactic_moves_idx
  ON blunders (kind, retired_at, user_id, fen, played_move, move_number, game_id);
CREATE INDEX IF NOT EXISTS games_id_source_idx ON games (id, platform, external_game_id);
