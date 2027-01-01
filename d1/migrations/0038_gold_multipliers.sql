-- Gold multipliers (2026-12-29, Baron round 2): the combo and each payout's parts.
-- profiles.gold_combo: first-try drill solves in a row, kept by the server
-- (+1 inside the drill RPC that pays a solve, 0 on a first-try miss), so the
-- client can never claim a combo it didn't play.
-- gold_ledger.parts: what each payout was made of (JSON: base, gear, streak,
-- combo, baron, total in whole gold; NULL for rows written before it, and for
-- unmultiplied rows such as back-pay, purses and spending).
ALTER TABLE profiles ADD COLUMN gold_combo INTEGER NOT NULL DEFAULT 0 CHECK (gold_combo >= 0);
ALTER TABLE gold_ledger ADD COLUMN parts TEXT CHECK (parts IS NULL OR json_valid(parts));
-- The Richest board sums earnings per player and per week.
CREATE INDEX IF NOT EXISTS gold_ledger_earned ON gold_ledger (created_at, user_id) WHERE amount > 0;
