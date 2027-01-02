-- #ranks-and-leaderboards on Discord (workers/notifier/src/discordRanks.ts,
-- discordBoards.ts).
-- The player's off switch for rank-up posts, and the last rank we know of
-- (rank number + Renown stars; NULL until the first check, which never posts).
ALTER TABLE discord_links ADD COLUMN announce INTEGER NOT NULL DEFAULT 1 CHECK (announce IN (0, 1));
ALTER TABLE discord_links ADD COLUMN rank INTEGER;

-- 'live_board' → the pinned leaderboard message; 'winners:<Monday>' → that week's results went out.
CREATE TABLE discord_state (
  key         TEXT PRIMARY KEY NOT NULL,
  value       TEXT NOT NULL,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
