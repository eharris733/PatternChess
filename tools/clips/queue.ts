// Uploads rendered clips to R2 and queues them in Buffer as reminders on
// Instagram, TikTok and YouTube, one clip a day at the spec's `queue.time`
// (New York) from `queue.start`. Talking clips go out without music.
// Idempotent: a channel that already has a post with the clip's video is skipped.
//
//   node tools/clips/queue.ts tools/clips/smith-morra.json [--only id,id] [--dry]
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { bufferGraphql } from '../../scripts/social/buffer.ts';
import { r2Put } from '../../scripts/social/cloudflare.ts';
import { r2KeysOf } from '../../scripts/social/r2-cleanup.ts';
import { CHANNELS, dueAtFor } from '../../scripts/social/edit/schedule.ts';
import { CUT_LINE, PLATFORMS, type Platform } from '../../scripts/social/edit/posts.ts';

const REPO = resolve(import.meta.dirname, '..', '..');
const ORG = '6b046e6627b7ca8b816d730d';

interface Clip { id: string; video: string; post: { title: string; story: string } }
// Buffer allows one YouTube post a day, so YouTube gets its own start date.
interface Spec { clips: Clip[]; fullVideos: Record<string, string>; queue: { start: string; youtubeStart?: string; time: string } }

const PITCH = 'PatternChess finds the mistakes in your own Lichess and Chess.com games and drills them until you stop making them.';
const TAGS: Record<Platform, string> = {
  instagram: '#chess #smithmorra #chessopenings #sicilian #chesstok',
  tiktok: '#chess #chesstok #smithmorra #chessopenings #sicilian',
  youtube: '#chess #smithmorra #chessopenings',
};

function note(platform: Platform, full: string): string {
  const steps =
    platform === 'youtube'
      ? `Post as is (no music). Then in YouTube Studio set "Related video" to the full game: ${full}`
      : platform === 'instagram'
        ? 'No music needed: it is a talking clip. Optional: a quiet lo-fi sound at 5–10% volume. Turn Trial reel ON.'
        : 'No music needed: it is a talking clip. Optional: a quiet lo-fi sound at 5–10% volume.';
  return [`🔇 ${steps}`, CUT_LINE].join('\n');
}

function caption(c: Clip, platform: Platform, full: string): string {
  const { title, story } = c.post;
  if (platform === 'tiktok') return `${title.replace(/[.!?]*$/, '.')} ${story} ${PITCH} (link in bio)\n\n${TAGS.tiktok}`;
  if (platform === 'youtube') return `${story}\n\nFull game and analysis: ${full}\n\n${PITCH} Start free: https://patternchess.com\n\n${TAGS.youtube}`;
  return `${title}\n\n${story}\n\n${PITCH} Link in bio.\n\n${TAGS.instagram}`;
}

async function existing(): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  let after: string | null = null;
  for (;;) {
    const d: any = await bufferGraphql(
      `query P($org: OrganizationId!, $after: String) { posts(input: { organizationId: $org }, first: 100, after: $after) {
        edges { node { channelId assets { source thumbnail } } } pageInfo { hasNextPage endCursor } } }`,
      { org: ORG, after },
    );
    for (const { node } of d.posts.edges) {
      const set = out.get(node.channelId) ?? new Set<string>();
      for (const k of r2KeysOf(node.assets ?? [])) set.add(k);
      out.set(node.channelId, set);
    }
    if (!d.posts.pageInfo.hasNextPage) return out;
    after = d.posts.pageInfo.endCursor;
  }
}

const CREATE = `mutation C($input: CreatePostInput!) { createPost(input: $input) { __typename
  ... on PostActionSuccess { post { id status dueAt } } ... on MutationError { message } } }`;

const { values: a, positionals } = parseArgs({ allowPositionals: true, options: { only: { type: 'string' }, dry: { type: 'boolean' } } });
const spec = JSON.parse(readFileSync(resolve(positionals[0]), 'utf8')) as Spec;
const only = a.only?.split(',');
const have = a.dry ? new Map<string, Set<string>>() : await existing();

for (const [i, c] of spec.clips.entries()) {
  if (only && !only.includes(c.id)) continue;
  const dueOn = (start: string) => {
    const day = new Date(`${start}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() + i);
    return dueAtFor(day.toISOString().slice(0, 10), spec.queue.time);
  };
  const key = `clips/${c.id}.mp4`;
  const file = join(REPO, 'data/clips/out', `${c.id}.mp4`);
  if (!existsSync(file)) throw new Error(`${file} missing: render it first`);
  const full = spec.fullVideos[c.video];
  let url = `https://social.patternchess.com/${key}`;
  if (!a.dry && !PLATFORMS.every((p) => have.get(CHANNELS[p])?.has(key))) url = r2Put(file, key, 'video/mp4');
  for (const platform of PLATFORMS) {
    const channelId = CHANNELS[platform];
    if (have.get(channelId)?.has(key)) { console.log(`${c.id} ${platform}: already queued`); continue; }
    const metadata =
      platform === 'instagram'
        ? { instagram: { type: 'reel', shouldShareToFeed: true } }
        : platform === 'tiktok'
          ? { tiktok: { title: c.post.title } }
          : { youtube: { type: 'short', title: `${c.post.title} #chess #shorts`.slice(0, 100), categoryId: '20', privacy: 'public', madeForKids: false } };
    const dueAt = dueOn(platform === 'youtube' ? spec.queue.youtubeStart ?? spec.queue.start : spec.queue.start);
    const input = {
      channelId, text: `${note(platform, full)}\n\n${caption(c, platform, full)}`,
      schedulingType: 'notification', mode: 'customScheduled', dueAt,
      assets: [{ video: { url, metadata: { thumbnailOffset: 1500 } } }], metadata,
    };
    if (a.dry) { console.log(`${c.id} ${platform}: would queue for ${dueAt}\n${input.text}\n`); continue; }
    const r: any = await bufferGraphql(CREATE, { input });
    if (!r.createPost.post) throw new Error(`${c.id} ${platform}: ${r.createPost.message}`);
    console.log(`${c.id} ${platform}: queued ${r.createPost.post.id} for ${dueAt}`);
  }
}
