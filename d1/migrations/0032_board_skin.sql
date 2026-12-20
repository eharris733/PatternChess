-- Board skins earned in The Lord of the Board (src/lib/boardSkins.ts ids,
-- validated by profile.update). NULL = the theme's own board.
ALTER TABLE profiles ADD COLUMN board_skin TEXT;
