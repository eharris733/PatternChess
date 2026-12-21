-- "Follow" achievements for the TikTok and YouTube channels (2026-12-20),
-- like followed_instagram: set on the first click-through from the
-- achievement tile (profile.update), never cleared.
ALTER TABLE profiles ADD COLUMN followed_tiktok INTEGER NOT NULL DEFAULT 0 CHECK (followed_tiktok IN (0, 1));
ALTER TABLE profiles ADD COLUMN followed_youtube INTEGER NOT NULL DEFAULT 0 CHECK (followed_youtube IN (0, 1));
