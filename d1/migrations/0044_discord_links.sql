-- A player's Discord account, connected from /profile, so the server roles
-- follow PatternChess (workers/notifier/src/discordLink.ts). No Discord token
-- is ever stored. `roles` is what we gave them there: the only roles we take
-- back.
CREATE TABLE discord_links (
  user_id     TEXT PRIMARY KEY NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  discord_id  TEXT NOT NULL UNIQUE,
  username    TEXT NOT NULL,
  in_server   INTEGER NOT NULL DEFAULT 0 CHECK (in_server IN (0, 1)),
  roles       TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(roles)),
  synced_at   TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
