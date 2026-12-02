-- Email v2, group C (2026-12-02): remember the last time streak freezes were
-- spent, so the notifier can send "a freeze kept your streak" the day after
-- (workers/notifier: facts/streak.ts, rules/streak_saved.ts).
--
-- Freezes are spent client-side by computeNextStreak when a player comes back
-- after missed days; profile.updateStreak already adds them to the lifetime
-- streak_freezes_used counter, and now also stamps these two columns.
-- Additive and production-safe: NULL / 0 for everyone until their next
-- freeze is spent, so no backlog of notices on deploy.

-- Local date (YYYY-MM-DD, the player's timezone) of the training that spent
-- the freezes, i.e. the day they came back. The covered days are the
-- streak_freeze_spent_days days just before it.
ALTER TABLE profiles ADD COLUMN streak_freeze_spent_on TEXT;

-- How many freezes that training spent (one per missed day; 1 or 2).
ALTER TABLE profiles ADD COLUMN streak_freeze_spent_days INTEGER NOT NULL DEFAULT 0
  CHECK (streak_freeze_spent_days >= 0);
