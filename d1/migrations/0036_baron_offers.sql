-- Baron offers (2026-12-29): a one-time Lifetime Baron (25 of them) and the
-- founder perks of the first 100 Barons (a call with a founder and a full
-- diagnosis of their games). functions/_shared/baronOffers.ts owns both.
--
-- livemode: 1 for live Stripe / App Store Production, 0 for test payments.
-- The preview deployment shares this database with production but charges in
-- Stripe test mode, so caps and seat numbers count each mode on its own and a
-- test purchase never takes a real seat.

-- One row per player who started or finished a Lifetime checkout. A 'pending'
-- row holds one of the 25 places until reserved_until (the Checkout Session's
-- expiry), so two buyers can never both get the last place.
CREATE TABLE IF NOT EXISTS lifetime_barons (
  user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  livemode INTEGER NOT NULL CHECK (livemode IN (0, 1)),
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'revoked')),
  checkout_session_id TEXT UNIQUE,
  payment_intent_id TEXT,
  amount_cents INTEGER,
  currency TEXT,
  reserved_until TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS lifetime_barons_count ON lifetime_barons (livemode, status, reserved_until);

-- The first 100 Barons, numbered in the order they first paid (any plan, web
-- or App Store; referral grants don't count). The founders tick off the call
-- and the diagnosis on /analytics.
CREATE TABLE IF NOT EXISTS founder_seats (
  user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  livemode INTEGER NOT NULL CHECK (livemode IN (0, 1)),
  seat INTEGER NOT NULL CHECK (seat BETWEEN 1 AND 100),
  source TEXT NOT NULL CHECK (source IN ('stripe', 'lifetime', 'apple')),
  claimed_at TEXT NOT NULL,
  call_done_at TEXT,
  diagnosis_sent_at TEXT,
  UNIQUE (livemode, seat)
);
