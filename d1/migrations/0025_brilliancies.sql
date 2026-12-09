-- Brilliant and Great moves from the player's own games (2026-12-09): found by
-- sync analysis (brilliant only, no second-best search there) and by game
-- review (both). Shown in the Vault's Brilliant tab and the iOS Games filter;
-- never drilled, so they live apart from `blunders` and can't reach a queue.
-- D1-native and additive.
CREATE TABLE IF NOT EXISTS brilliancies (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  ply INTEGER NOT NULL,
  fen TEXT NOT NULL,
  played_uci TEXT NOT NULL,
  played_san TEXT NOT NULL,
  best_uci TEXT,
  eval_before INTEGER NOT NULL,
  eval_after INTEGER NOT NULL,
  sacrifice_pawns INTEGER NOT NULL DEFAULT 0,
  class TEXT NOT NULL CHECK (class IN ('brilliant', 'great')),
  source TEXT NOT NULL CHECK (source IN ('analysis', 'review')),
  created_at TEXT NOT NULL,
  UNIQUE (user_id, game_id, ply)
);

CREATE INDEX IF NOT EXISTS brilliancies_user_created ON brilliancies (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS brilliancies_game ON brilliancies (game_id);
