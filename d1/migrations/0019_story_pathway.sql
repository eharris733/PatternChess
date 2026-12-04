-- The Lord of the Board story pathway (src/bots/lord-of-the-board.json).
-- Additive only. 0018 is reserved for the guest-accounts branch.

-- The rating a story challenger played at (the player's rating plus its
-- offset, src/bots/strength.ts). NULL for the fixed-strength Checkham ladder.
ALTER TABLE bot_games ADD COLUMN bot_elo INTEGER;

-- Per (player, pathway): the strength picked by a player with no rated games,
-- and when Apollyon's deal was accepted. Written only by bots.setSelfRating
-- and bots.acceptDeal (functions/_shared/rpc/bots.ts).
CREATE TABLE IF NOT EXISTS story_state (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  pathway_id TEXT NOT NULL,
  self_rating INTEGER,
  deal_accepted_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, pathway_id)
);
