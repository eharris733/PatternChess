import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openTestD1, type TestD1 } from '../../../functions/_shared/rpc/testD1';
import { parseFeed, postNewVideos } from './discordVideos';

const HOOK = 'https://discord.com/api/webhooks/1/secret';
const entry = (id: string, title: string, short = false) =>
  `<entry><id>yt:video:${id}</id><yt:videoId>${id}</yt:videoId><title>${title}</title><link rel="alternate" href="https://www.youtube.com/${short ? 'shorts/' : 'watch?v='}${id}"/></entry>`;
const xml = (...e: string[]) => `<feed><title>PatternChess</title>${e.join('')}</feed>`;
const A = entry('aaaaaaaaaaa', 'Forks &amp; pins');
const B = entry('bbbbbbbbbbb', 'A short', true);

let db: TestD1;
beforeEach(async () => {
  db = await openTestD1();
});

/** A fetch that serves the feed and answers Discord with `status`. */
function net(feed: string, status: number | 'drop' = 200) {
  const posts: Array<{ content: string; allowed_mentions: unknown }> = [];
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('youtube.com/feeds')) return new Response(feed);
    if (status === 'drop') throw new TypeError(`fetch failed: ${url}`);
    posts.push(JSON.parse(String(init?.body)));
    return new Response('{}', { status });
  }) as unknown as typeof fetch;
  return { f, posts };
}
const go = (f: typeof fetch) => postNewVideos({ DB: db, DISCORD_VIDEOS_WEBHOOK: HOOK }, f);

describe('new videos on Discord', () => {
  it('reads the feed oldest first, with Shorts links', () => {
    expect(parseFeed(xml(B, A))).toEqual([
      { id: 'aaaaaaaaaaa', title: 'Forks & pins', url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa' },
      { id: 'bbbbbbbbbbb', title: 'A short', url: 'https://www.youtube.com/shorts/bbbbbbbbbbb' },
    ]);
  });

  it('records the back catalogue silently, then posts each new video once', async () => {
    const first = net(xml(A));
    expect(await go(first.f)).toEqual({ posted: [], seeded: 1 });
    expect(first.posts).toEqual([]);
    const second = net(xml(B, A));
    expect(await go(second.f)).toEqual({ posted: ['bbbbbbbbbbb'], seeded: 0 });
    expect(second.posts).toMatchObject([{ content: '**A short**\nhttps://www.youtube.com/shorts/bbbbbbbbbbb', allowed_mentions: { parse: [] } }]);
    expect((await go(second.f)).posted).toEqual([]);
  });

  it('tries again after a refusal, but not after a timeout', async () => {
    await go(net(xml(A)).f);
    await expect(go(net(xml(B, A), 429).f)).rejects.toThrow('429');
    const err = await go(net(xml(B, A), 'drop').f).catch((e: Error) => e);
    expect(String(err)).toContain('bbbbbbbbbbb');
    expect(String(err)).not.toContain('secret');
    expect((await go(net(xml(B, A)).f)).posted).toEqual([]);
  });
});
