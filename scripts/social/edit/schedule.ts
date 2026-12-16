// Queues the approved edits in Buffer as 7:30 pm reminders on Instagram, TikTok
// and YouTube. The plan is schedule.json (date → edit id, only what was
// reviewed). Buffer's plan holds 10 scheduled posts, so each run fills the next
// `--days` days (default 3 = 9 posts) and the daily workflow tops it up.
// Idempotent: a channel that already has a post with the edit's video is skipped.
//
//   node scripts/social/edit/schedule.ts [--days 3] [--dry]
//   node scripts/social/edit/schedule.ts --now <id> [--dry]   one edit, reminders in 2 minutes
// Needs BUFFER_API_KEY. The video must already be at https://social.patternchess.com/edit/<id>.mp4.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bufferGraphql } from '../buffer.ts';
import { r2KeysOf } from '../r2-cleanup.ts';
import { CLIPS } from './formats.ts';
import { PLATFORMS, reminderText, youtubeTitle, type Platform } from './posts.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const VIDEO_BASE = 'https://social.patternchess.com/edit/';
export const POST_TIME = '19:30';
export const TIME_ZONE = 'America/New_York';
const ORG = '6b046e6627b7ca8b816d730d';
export const CHANNELS: Record<Platform, string> = {
  instagram: '6b04707c8541f09ecb78ebc3',
  tiktok: '6b0470b98541f09ecb78edb9',
  youtube: '6b209703b77058c040c82cb7',
};

/** `date` at 7:30 pm New York time as an ISO string with its offset (EST or EDT). */
export function dueAtFor(date: string, time = POST_TIME): string {
  const probe = new Date(`${date}T12:00:00Z`);
  const tzName = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, timeZoneName: 'shortOffset' })
    .formatToParts(probe)
    .find((p) => p.type === 'timeZoneName')!.value; // "GMT-5"
  const h = Number(/GMT([+-]\d+)/.exec(tzName)![1]);
  const off = `${h < 0 ? '-' : '+'}${String(Math.abs(h)).padStart(2, '0')}:00`;
  return `${date}T${time}:00${off}`;
}

/** Plan rows due in [today, today + days), oldest first. */
export function upcoming(plan: Record<string, string>, today: string, days: number): { date: string; id: string }[] {
  const end = new Date(`${today}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + days);
  const last = end.toISOString().slice(0, 10);
  return Object.entries(plan)
    .filter(([d]) => d >= today && d < last)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, id]) => ({ date, id }));
}

/** R2 keys already used per channel (drafts, scheduled and sent posts). */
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

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry');
  const days = args.includes('--days') ? Number(args[args.indexOf('--days') + 1]) : 3;
  const plan = JSON.parse(readFileSync(join(HERE, 'schedule.json'), 'utf8')) as Record<string, string>;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date());
  const now = args.includes('--now') ? args[args.indexOf('--now') + 1] : null;
  const rows = now
    ? [{ date: today, id: now, dueAt: new Date(Date.now() + 120_000).toISOString() }]
    : upcoming(plan, today, days)
        .map((r) => ({ ...r, dueAt: dueAtFor(r.date) }))
        .filter((r) => Date.parse(r.dueAt) > Date.now()); // a slot that already passed stays empty
  const have = dry ? new Map<string, Set<string>>() : await existing();
  for (const { date, id, dueAt } of rows) {
    const e = CLIPS.find((x) => x.id === id);
    if (!e) throw new Error(`schedule.json: no edit ${id}`);
    const url = `${VIDEO_BASE}${id}.mp4`;
    const head = await fetch(url, { method: 'HEAD' });
    if (!head.ok) throw new Error(`${url} answers ${head.status}: upload it first`);
    for (const platform of PLATFORMS) {
      const channelId = CHANNELS[platform];
      if (have.get(channelId)?.has(`edit/${id}.mp4`)) {
        console.log(`${date} ${platform.padEnd(9)} ${id}: already queued`);
        continue;
      }
      const metadata =
        platform === 'instagram'
          ? { instagram: { type: 'reel', shouldShareToFeed: true } }
          : platform === 'tiktok'
            ? { tiktok: { title: e.post.hook } }
            : { youtube: { type: 'short', title: youtubeTitle(e), categoryId: '20', privacy: 'public', madeForKids: false } };
      const input = {
        channelId, text: reminderText(e, platform), schedulingType: 'notification', mode: 'customScheduled', dueAt,
        assets: [{ video: { url, metadata: { thumbnailOffset: 9000 } } }], metadata,
      };
      if (dry) { console.log(`${date} ${platform.padEnd(9)} ${id}: would queue for ${dueAt}`); continue; }
      const r: any = await bufferGraphql(CREATE, { input });
      if (!r.createPost.post) throw new Error(`${platform} ${id}: ${r.createPost.message}`);
      console.log(`${date} ${platform.padEnd(9)} ${id}: queued ${r.createPost.post.id} for ${dueAt}`);
    }
  }
  if (!rows.length) console.log(`nothing planned from ${today} for ${days} days`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
