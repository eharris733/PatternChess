-- Guest accounts (2026-12-03, feat/guest-training): a landing visitor who types
-- a username gets a better-auth anonymous user (plugin `anonymous`), so the
-- whole sync → analysis → /training pipeline runs before they sign up. When
-- they sign in, functions/_shared/guestMerge.ts moves the guest's rows to the
-- real account and better-auth deletes the guest user (FK cascades).
--
-- better-auth's anonymous plugin writes `isAnonymous` on every user create
-- (false for normal sign-ins), so this column must exist on the remote D1
-- before code with the plugin is deployed. Additive; NULL = not a guest.
ALTER TABLE user ADD COLUMN isAnonymous INTEGER CHECK (isAnonymous IN (0, 1));

-- The notifier's hourly cleanup deletes guests older than 7 days.
CREATE INDEX IF NOT EXISTS user_guest_created_idx ON user (createdAt) WHERE isAnonymous = 1;
