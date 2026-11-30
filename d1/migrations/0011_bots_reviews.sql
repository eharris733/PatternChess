-- The bot ladder (Maia villains, src/bots/roster.json) and the question-led
-- game review. Additive only. Numbered 0011 (0009 stays reserved for the
-- open social-video branch).

-- One row per (player, villain): results so far and when it was first beaten.
-- Written only by bots.recordGame (functions/_shared/rpc/bots.ts), which
-- checks the ladder (src/bots/roster.ts isBotUnlocked).
CREATE TABLE IF NOT EXISTS bot_progress (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  bot_id TEXT NOT NULL,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  draws INTEGER NOT NULL DEFAULT 0,
  beaten_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, bot_id)
);

-- Each finished bot game. The game itself is a normal `games` row
-- (platform 'pgn', external_game_id 'bot:<uuid>') so analysis, blunders,
-- the Vault and the plan's Play step treat it like any other game.
CREATE TABLE IF NOT EXISTS bot_games (
  game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  bot_id TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('win', 'loss', 'draw')),
  user_color TEXT NOT NULL CHECK (user_color IN ('white', 'black')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS bot_games_user ON bot_games (user_id, created_at);

-- A finished question-led review (src/review/): the five questions with the
-- player's answers and verdicts, and the score. One per (player, game);
-- reviewing again replaces it.
CREATE TABLE IF NOT EXISTS game_reviews (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  answers TEXT NOT NULL CHECK (json_valid(answers)),
  score INTEGER NOT NULL,
  max_score INTEGER NOT NULL,
  completed_at TEXT NOT NULL,
  PRIMARY KEY (user_id, game_id)
);
CREATE INDEX IF NOT EXISTS game_reviews_recent ON game_reviews (user_id, completed_at);
