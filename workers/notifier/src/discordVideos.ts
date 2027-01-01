// New YouTube videos in #new-videos on Discord: the hourly run reads the
// channel's public feed (the latest 15 videos) and posts the ones not in D1
// `discord_videos` yet, through that channel's webhook. Discord shows the
// player from the link.
//
// A video is recorded before it is posted, and forgotten again only when
// Discord refuses the post, so a timeout can't announce it twice. With an empty
// table the first run records everything and posts nothing.

import { all, run } from './db';

export const YOUTUBE_CHANNEL_ID = 'UC8FcImbyL8bp-lxk-g_C3hQ';
const FEED = `https://www.youtube.com/feeds/videos.xml?channel_id=${YOUTUBE_CHANNEL_ID}`;
/** More than this at once is a backlog: the rest go out next hour. */
export const MAX_PER_RUN = 3;
const TIMEOUT_MS = 15_000;

export interface Video {
  id: string;
  title: string;
  url: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const unescapeXml = (s: string) => s.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e: string) => ENTITIES[e]);

/** Feed entries, oldest first. Shorts keep their /shorts/ link. */
export function parseFeed(xml: string): Video[] {
  const out: Video[] = [];
  for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const id = /<yt:videoId>([\w-]{11})<\/yt:videoId>/.exec(entry)?.[1];
    const title = /<title>([\s\S]*?)<\/title>/.exec(entry)?.[1];
    if (!id || !title) continue;
    const short = entry.includes(`https://www.youtube.com/shorts/${id}`);
    out.push({ id, title: unescapeXml(title.trim()), url: `https://www.youtube.com/${short ? 'shorts/' : 'watch?v='}${id}` });
  }
  return out.reverse();
}

export interface VideosResult {
  posted: string[];
  /** Videos recorded without posting (the first run). */
  seeded: number;
}

export async function postNewVideos(
  env: { DB: D1Database; DISCORD_VIDEOS_WEBHOOK: string },
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): Promise<VideosResult> {
  const feed = await fetchImpl(FEED, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!feed.ok) throw new Error(`YouTube feed answered ${feed.status}`);
  const videos = parseFeed(await feed.text());
  if (videos.length === 0) throw new Error('YouTube feed has no videos');

  const known = new Set((await all<{ video_id: string }>(env.DB, 'SELECT video_id FROM discord_videos')).map((r) => r.video_id));
  const record = (v: Video) => run(env.DB, 'INSERT OR IGNORE INTO discord_videos (video_id, title) VALUES (?, ?)', [v.id, v.title]);
  if (known.size === 0) {
    for (const v of videos) await record(v);
    return { posted: [], seeded: videos.length };
  }

  const posted: string[] = [];
  for (const v of videos.filter((x) => !known.has(x.id)).slice(0, MAX_PER_RUN)) {
    await record(v);
    const res = await fetchImpl(`${env.DISCORD_VIDEOS_WEBHOOK}?wait=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'PatternChess', content: `**${v.title}**\n${v.url}`, allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch((err) => {
      // Never the webhook URL: it is a secret, and this text is logged and mailed.
      throw new Error(`no answer from Discord for video ${v.id} (${err instanceof Error ? err.name : 'error'}); check the channel`);
    });
    if (!res.ok) {
      if (res.status < 500) await run(env.DB, 'DELETE FROM discord_videos WHERE video_id = ?', [v.id]);
      throw new Error(`Discord answered ${res.status} for video ${v.id}`);
    }
    posted.push(v.id);
  }
  return { posted, seeded: 0 };
}
