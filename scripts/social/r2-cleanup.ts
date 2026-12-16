// Deletes posted videos from R2 (patternchess-social). A file goes once every
// Buffer post that uses it has been sent, the last one at least --grace-hours
// ago (default 24). Instagram, TikTok and YouTube keep their own copies, and so
// does Buffer. Files no post uses (unposted renders) and files behind a
// scheduled, draft, sending or failed post are never touched.
//
//   node scripts/social/r2-cleanup.ts [--dry] [--grace-hours 24]
//
// Needs BUFFER_API_KEY, and wrangler auth (CLOUDFLARE_API_TOKEN in CI, the
// OAuth login locally). Runs daily from .github/workflows/social-cleanup.yml.
import { execFileSync } from 'node:child_process';
import { bufferGraphql } from './buffer.ts';
import { MEDIA_BASE_URL, R2_BUCKET } from './cloudflare.ts';
import { parseArgs, REPO_ROOT, wranglerEnv } from './env.ts';

export interface PostRef {
  id: string;
  status: string;
  sentAt: string | null;
  keys: string[];
}

/** The R2 keys a post's assets point at (the source, or the URL inside Buffer's thumbnail link). */
export function r2KeysOf(assets: { source?: string | null; thumbnail?: string | null }[]): string[] {
  const keys = new Set<string>();
  const add = (u: string | null | undefined) => {
    if (u?.startsWith(`${MEDIA_BASE_URL}/`)) keys.add(decodeURIComponent(u.slice(MEDIA_BASE_URL.length + 1).split(/[?#]/)[0]));
  };
  for (const a of assets) {
    add(a.source);
    if (a.thumbnail) {
      try {
        add(new URL(a.thumbnail).searchParams.get('url'));
      } catch {
        // not a URL
      }
    }
  }
  return [...keys];
}

/** Keys whose every post is sent, the latest more than graceMs before now. */
export function deletableKeys(posts: PostRef[], now: Date, graceMs: number): string[] {
  const byKey = new Map<string, PostRef[]>();
  for (const p of posts) for (const k of p.keys) byKey.set(k, [...(byKey.get(k) ?? []), p]);
  const out: string[] = [];
  for (const [key, list] of byKey) {
    if (!list.every((p) => p.status === 'sent' && p.sentAt)) continue;
    const last = Math.max(...list.map((p) => Date.parse(p.sentAt!)));
    if (now.getTime() - last >= graceMs) out.push(key);
  }
  return out.sort();
}

const POSTS = `query Posts($org: OrganizationId!, $after: String) {
  posts(input: { organizationId: $org }, first: 100, after: $after) {
    edges { node { id status sentAt assets { source thumbnail } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

async function allPosts(): Promise<PostRef[]> {
  const orgs = await bufferGraphql<{ account: { organizations: { id: string }[] } }>('query { account { organizations { id } } }');
  const out: PostRef[] = [];
  for (const { id: org } of orgs.account.organizations) {
    let after: string | null = null;
    for (;;) {
      type Page = { posts: { edges: { node: { id: string; status: string; sentAt: string | null; assets: { source?: string; thumbnail?: string }[] } }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } };
      const data: Page = await bufferGraphql<Page>(POSTS, { org, after });
      for (const { node } of data.posts.edges) out.push({ id: node.id, status: node.status, sentAt: node.sentAt, keys: r2KeysOf(node.assets ?? []) });
      if (!data.posts.pageInfo.hasNextPage) break;
      after = data.posts.pageInfo.endCursor;
    }
  }
  return out;
}

async function main(): Promise<void> {
  const args = parseArgs();
  const dry = !!args.dry;
  const graceHours = Number(args['grace-hours'] ?? 24);
  const posts = await allPosts();
  const keys = deletableKeys(posts, new Date(), graceHours * 3_600_000);
  console.log(`${posts.length} Buffer posts, ${new Set(posts.flatMap((p) => p.keys)).size} R2 files referenced, ${keys.length} fully posted.`);
  let deleted = 0;
  for (const key of keys) {
    const head = await fetch(`${MEDIA_BASE_URL}/${encodeURI(key)}`, { method: 'HEAD' });
    if (head.status === 404) continue; // already gone
    if (dry) {
      console.log(`would delete ${key}`);
      continue;
    }
    execFileSync('npx', ['wrangler', 'r2', 'object', 'delete', `${R2_BUCKET}/${key}`, '--remote'], { cwd: REPO_ROOT, env: wranglerEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    console.log(`deleted ${key}`);
    deleted++;
  }
  console.log(dry ? 'Dry run: nothing deleted.' : `${deleted} deleted.`);
}

if (import.meta.main) await main();
