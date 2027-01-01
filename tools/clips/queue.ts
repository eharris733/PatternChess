// Uploads rendered clips to R2 and schedules them in Buffer on Instagram,
// TikTok and YouTube, one clip a day at the spec's `queue.time` (New York) from
// `queue.start`. Posts publish automatically (talking clips need no music);
// Instagram Reels go out as trial Reels with a first comment promoting
// PatternChess. TikTok and YouTube have no first comment in Buffer, so the
// pitch lives in their captions.
//
//   node tools/clips/queue.ts tools/clips/smith-morra.json [--only id,id] [--replace] [--dry]
//
// Idempotent: a channel that already has a sent or scheduled post with the
// clip's video is skipped. --replace first deletes the clip's still-scheduled
// posts (e.g. old reminders) so they are recreated with the current copy.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { bufferGraphql } from '../../scripts/social/buffer.ts';
import { r2Put } from '../../scripts/social/cloudflare.ts';
import { r2KeysOf } from '../../scripts/social/r2-cleanup.ts';
import { CHANNELS, dueAtFor } from '../../scripts/social/edit/schedule.ts';
import { PLATFORMS, type Platform } from '../../scripts/social/edit/posts.ts';

const REPO = resolve(import.meta.dirname, '..', '..');
const ORG = '6b046e6627b7ca8b816d730d';

interface Clip {
  id: string;
  video: string;
  post: { title: string; story: string; tags: string[] };
}
interface Spec {
  clips: Clip[];
  fullVideos: Record<string, string>;
  queue: { start: string; time: string };
  firstComment: string;
}

const PITCH = 'PatternChess finds the mistakes in your own Lichess and Chess.com games and drills them until you stop making them.';

/** Hashtags: the clip's niche tags between a broad tag and community tags.
 *  Instagram allows five; YouTube shows the first three above the title. */
export function hashtags(platform: Platform, niche: string[]): string {
  const lists: Record<Platform, string[]> = {
    instagram: ['chess', ...niche, 'chessclips', 'chessimprovement', 'chessopenings'],
    tiktok: ['chess', 'chesstok', ...niche, 'chessclips'],
    youtube: ['chess', 'shorts', ...niche],
  };
  return [...new Set(lists[platform])].slice(0, 5).map((t) => `#${t}`).join(' ');
}

export function caption(c: Clip, platform: Platform, full: string): string {
  const { title, story, tags } = c.post;
  const h = hashtags(platform, tags);
  if (platform === 'tiktok') return `${title.replace(/[.!?]*$/, '.')} ${story} ${PITCH} (link in bio)\n\n${h}`;
  if (platform === 'youtube') return `${story}\n\nFull game and analysis: ${full}\n\n${PITCH} Start free: https://patternchess.com\n\n${h}`;
  return `${title}\n\n${story}\n\n${PITCH} Link in bio.\n\n${h}`;
}

interface Existing { id: string; status: string }

async function existing(): Promise<Map<string, Map<string, Existing[]>>> {
  // channel → R2 key → posts using it
  const out = new Map<string, Map<string, Existing[]>>();
  let after: string | null = null;
  for (;;) {
    const d: any = await bufferGraphql(
      `query P($org: OrganizationId!, $after: String) { posts(input: { organizationId: $org }, first: 100, after: $after) {
        edges { node { id status channelId assets { source thumbnail } } } pageInfo { hasNextPage endCursor } } }`,
      { org: ORG, after },
    );
    for (const { node } of d.posts.edges) {
      const byKey = out.get(node.channelId) ?? new Map<string, Existing[]>();
      for (const k of r2KeysOf(node.assets ?? [])) byKey.set(k, [...(byKey.get(k) ?? []), { id: node.id, status: node.status }]);
      out.set(node.channelId, byKey);
    }
    if (!d.posts.pageInfo.hasNextPage) return out;
    after = d.posts.pageInfo.endCursor;
  }
}

const CREATE = `mutation C($input: CreatePostInput!) { createPost(input: $input) { __typename
  ... on PostActionSuccess { post { id status dueAt } } ... on MutationError { message } } }`;
const DELETE = `mutation D($input: DeletePostInput!) { deletePost(input: $input) { __typename ... on MutationError { message } } }`;

async function main() {
  const { values: a, positionals } = parseArgs({
    allowPositionals: true,
    options: { only: { type: 'string' }, dry: { type: 'boolean' }, replace: { type: 'boolean' } },
  });
  const spec = JSON.parse(readFileSync(resolve(positionals[0]), 'utf8')) as Spec;
  const only = a.only?.split(',');
  const have = a.dry ? new Map<string, Map<string, Existing[]>>() : await existing();

  for (const [i, c] of spec.clips.entries()) {
    if (only && !only.includes(c.id)) continue;
    const day = new Date(`${spec.queue.start}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() + i);
    const dueAt = dueAtFor(day.toISOString().slice(0, 10), spec.queue.time);
    const key = `clips/${c.id}.mp4`;
    const file = join(REPO, 'data/clips/out', `${c.id}.mp4`);
    if (!existsSync(file)) throw new Error(`${file} missing: render it first`);
    const full = spec.fullVideos[c.video];
    const url = `https://social.patternchess.com/${key}`;
    const head = a.dry ? { ok: true } : await fetch(url, { method: 'HEAD' });
    if (!head.ok) r2Put(file, key, 'video/mp4');

    for (const platform of PLATFORMS) {
      const channelId = CHANNELS[platform];
      let posts = have.get(channelId)?.get(key) ?? [];
      if (a.replace) {
        for (const p of posts.filter((p) => p.status === 'scheduled' || p.status === 'draft')) {
          const r: any = await bufferGraphql(DELETE, { input: { id: p.id } });
          if (r.deletePost.__typename === 'MutationError') throw new Error(`delete ${p.id}: ${r.deletePost.message}`);
          console.log(`${c.id} ${platform}: removed old post ${p.id}`);
        }
        posts = posts.filter((p) => p.status !== 'scheduled' && p.status !== 'draft');
      }
      if (posts.length) { console.log(`${c.id} ${platform}: already ${posts[0].status}`); continue; }
      const metadata =
        platform === 'instagram'
          ? { instagram: { type: 'reel', shouldShareToFeed: true, firstComment: spec.firstComment, trialReelGraduationStrategy: 'automatic' } }
          : platform === 'tiktok'
            ? { tiktok: { title: c.post.title } }
            : { youtube: { type: 'short', title: `${c.post.title} #chess #shorts`.slice(0, 100), categoryId: '20', privacy: 'public', madeForKids: false } };
      const input = {
        channelId, text: caption(c, platform, full),
        schedulingType: 'automatic', mode: 'customScheduled', dueAt,
        assets: [{ video: { url, metadata: { thumbnailOffset: 1500 } } }], metadata,
      };
      if (a.dry) { console.log(`${c.id} ${platform}: would schedule for ${dueAt}\n${input.text}\n`); continue; }
      const r: any = await bufferGraphql(CREATE, { input });
      if (!r.createPost.post) throw new Error(`${c.id} ${platform}: ${r.createPost.message}`);
      console.log(`${c.id} ${platform}: scheduled ${r.createPost.post.id} for ${dueAt}`);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
