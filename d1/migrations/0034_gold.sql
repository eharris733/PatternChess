-- Gold (2026-12-29, Baron phase 2): every coin a player earns or spends, one
-- row each. The balance is the sum; nothing caches it, so it can never drift.
-- (user_id, reason, ref) is unique, so a retried write never pays twice:
-- ref names the event (a drill's due occurrence, a course day, a rank, ...).
-- amount is what landed (after equipment and the Baron doubling); base is
-- the rate before them (src/lib/gold.ts GOLD_RATES).
CREATE TABLE IF NOT EXISTS gold_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  base INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ref TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, reason, ref)
);
CREATE INDEX IF NOT EXISTS gold_ledger_user ON gold_ledger (user_id, created_at);
