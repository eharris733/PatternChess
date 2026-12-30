-- Covering index for eloGainedByUser (leaderboard Elo tab, landing.stats;
-- 2026-12-30). The Elo-gained rule now reads each game's rating pool from the
-- raw time_control (src/lib/ratingPool.ts), keys series by account
-- (username) and breaks played_at ties by id, none of which
-- games_rating_series_idx (0021) covers. Without this the query reads full
-- rows, PGN included: 1.8 s on production (2026-12-30) against 89 ms for the
-- old rule on its covering index. Additive; games_rating_series_idx stays for
-- admin.kpis and the other time_category readers.
CREATE INDEX IF NOT EXISTS games_rating_pool_idx
  ON games (platform, user_id, username, time_control, played_at, user_rating, rated, id);
