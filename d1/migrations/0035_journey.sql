-- The knight's journey (2026-12-29, Baron phase 3): maps your knight crosses a
-- knight's move at a time (src/lib/journey.ts), and the armory of gear it
-- finds there (src/lib/equipment.ts). Gold spent on jumps and the blacksmith
-- is a negative gold_ledger row (reason 'jump' / 'upgrade'), so the balance
-- stays the ledger's sum.

-- One row per square a player has claimed.
CREATE TABLE IF NOT EXISTS journey_squares (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  map TEXT NOT NULL,
  square TEXT NOT NULL,
  claimed_at TEXT NOT NULL,
  PRIMARY KEY (user_id, map, square)
);

-- Where the knight stands on each map, the map in view, spare hammers,
-- the last day estate rent was collected and when the tutorial finished.
CREATE TABLE IF NOT EXISTS journey_state (
  user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  map TEXT NOT NULL DEFAULT 'hamlet',
  positions TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(positions)),
  hammers INTEGER NOT NULL DEFAULT 0 CHECK (hammers >= 0),
  rent_through TEXT,
  intro_at TEXT,
  updated_at TEXT NOT NULL
);

-- Gear a player owns, its blacksmith level, and whether it's worn
-- (one worn item per slot, kept by the RPCs).
CREATE TABLE IF NOT EXISTS armory_items (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 5),
  equipped INTEGER NOT NULL DEFAULT 0 CHECK (equipped IN (0, 1)),
  source TEXT NOT NULL,
  acquired_at TEXT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);
CREATE INDEX IF NOT EXISTS armory_items_worn ON armory_items (user_id, equipped);
