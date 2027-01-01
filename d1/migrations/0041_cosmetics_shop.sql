-- The cosmetics shop (2026-12-30): themes, piece sets and flair titles are
-- bought with gold (prices: src/lib/cosmeticShop.ts). A purchase is a negative
-- gold_ledger row (reason 'cosmetic', ref '<kind>:<id>') plus a row here,
-- written in one batch by cosmetics.buy. Items a player had unlocked under the
-- old rules (path rungs, achievements) or wore when the shop opened are
-- written once with source 'grandfather' (functions/_shared/cosmetics.ts),
-- and profiles.cosmetics_grandfathered_at marks that it ran.
-- Achievements pay gold too: gold_ledger rows with reason 'achievement'
-- (ref = the achievement id); no schema change for those.
CREATE TABLE IF NOT EXISTS owned_cosmetics (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('theme', 'pieceSet', 'flair')),
  item_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('bought', 'grandfather')),
  acquired_at TEXT NOT NULL,
  PRIMARY KEY (user_id, kind, item_id)
);
ALTER TABLE profiles ADD COLUMN cosmetics_grandfathered_at TEXT;
