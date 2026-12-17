-- Brilliant-move backfill (2026-12-16): sync analysis finds Brilliant moves
-- only since 0025 (2026-12-09), so older games were never scanned and their
-- owners' Vault Brilliant tab stays empty. `brilliancy_scanned_at` marks a
-- game as scanned: games.markAnalyzed stamps it with analyzed_at, and the
-- dashboard maintenance pass (startBlunderMaintenance) scans the rest and
-- stamps them via brilliancies.markScanned. Additive.
ALTER TABLE games ADD COLUMN brilliancy_scanned_at TEXT;

-- Games analyzed once 0025 was live (merged 2026-12-09 05:36 UTC) were
-- scanned by sync analysis already.
UPDATE games SET brilliancy_scanned_at = analyzed_at
 WHERE analyzed_at IS NOT NULL AND analyzed_at >= '2026-12-09T12:00:00.000Z';

-- The backfill's queue: analyzed, not yet scanned.
CREATE INDEX IF NOT EXISTS games_user_brilliancy_unscanned_idx ON games (user_id)
 WHERE brilliancy_scanned_at IS NULL AND analyzed_at IS NOT NULL;
