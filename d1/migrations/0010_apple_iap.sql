-- Supporter subscriptions bought in the iOS app (StoreKit 2). One row per
-- App Store subscription (original transaction id), written only by
-- functions/api/iap/apple/[action].ts after the signed transaction or server
-- notification verifies against Apple's certificate chain. Perks = Stripe
-- PERK_STATUSES OR an active supporter_grants row OR a row here with
-- expires_at in the future and no revocation (functions/_shared/appleIap.ts).
-- Numbered 0010 to leave 0009 to the open social-video branch.
CREATE TABLE IF NOT EXISTS apple_subscriptions (
  original_transaction_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'Production',
  last_transaction_id TEXT NOT NULL,
  expires_at TEXT,
  revoked_at TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS apple_subscriptions_user ON apple_subscriptions (user_id, expires_at);
