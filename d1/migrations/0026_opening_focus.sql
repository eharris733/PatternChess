-- Openings the player is working on, and openings left out of the daily plan
-- (2026-12-16 review, item 6): {"working": ["<family>|w", …], "out": [...]}.
-- Written via profile.update, validated by sanitizeOpeningFocus
-- (src/lib/openingFocus.ts). NULL = never chosen. Additive.
ALTER TABLE profiles ADD COLUMN opening_focus TEXT
  CHECK (opening_focus IS NULL OR json_valid(opening_focus));
