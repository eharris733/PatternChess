-- YouTube videos already announced in #new-videos on Discord, so each goes out
-- once (workers/notifier/src/discordVideos.ts). The first run only records
-- what is already on the channel.
CREATE TABLE discord_videos (
  video_id    TEXT PRIMARY KEY NOT NULL,
  title       TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
