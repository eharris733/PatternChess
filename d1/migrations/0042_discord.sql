-- Discord (2027-01-01).
-- 1. "Join the Discord" achievement: set on the first click-through, from the
--    achievement tile (profile.update) or from patternchess.com/discord while
--    signed in (functions/discord.ts, linked in the welcome email). Never cleared.
ALTER TABLE profiles ADD COLUMN joined_discord INTEGER NOT NULL DEFAULT 0 CHECK (joined_discord IN (0, 1));

-- 2. The #daily-puzzle queue. Filled by scripts/discord/queue-puzzles.ts (needs
--    native Stockfish, so it runs on a computer), posted one a day in seq order
--    by the notifier Worker (workers/notifier/src/discordPuzzle.ts).
--    blunder_id has no FK, like social_posts: the history must survive a
--    re-import of blunders.
CREATE TABLE discord_puzzles (
  seq         INTEGER PRIMARY KEY,
  blunder_id  TEXT NOT NULL UNIQUE,
  fen         TEXT NOT NULL,
  side        TEXT NOT NULL CHECK (side IN ('white', 'black')),
  -- The winning line in SAN ("Qxf7+ Kh8 Qf8#"), posted as a spoiler.
  answer      TEXT NOT NULL,
  -- /p?d=… on the app: solve it on a board, no account needed.
  solve_path  TEXT NOT NULL,
  motif       TEXT,
  status      TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'posting', 'posted', 'skipped')),
  -- YYYY-MM-DD (UTC) this puzzle was claimed for; UNIQUE = at most one a day.
  posted_day  TEXT UNIQUE,
  message_id  TEXT,
  posted_at   TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX discord_puzzles_queue_idx ON discord_puzzles (status, seq);
