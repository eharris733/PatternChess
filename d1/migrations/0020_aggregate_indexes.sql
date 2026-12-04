-- Covering indexes for the whole-table aggregates (2026-12-04). D1 runs one
-- query at a time; these scans read every full row (games carry their PGN,
-- blunders their JSON payloads), took 1–5 s each under load, and together
-- overloaded the database ("D1 DB is overloaded … within a 10 second window")
-- so unrelated requests failed. With these they read only the index.

-- admin activityMaps (per-user game count, analyzed flag, last import).
CREATE INDEX IF NOT EXISTS games_user_activity_idx ON games (user_id, created_at, analyzed_at);

-- Leaderboard metrics (solved, mastered, openings, endgames), landing.stats
-- and per-user blunder counts.
CREATE INDEX IF NOT EXISTS blunders_user_score_idx ON blunders (
  user_id, kind, times_correct, times_attempted, cycle_number, last_drilled_at, last_drill_failed
);
