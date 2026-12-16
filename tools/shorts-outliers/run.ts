// The pipeline: find channels in a niche, pull their recent Shorts, score
// each Short against its own channel's median, remember what was seen.

import { scoreShorts, type Outlier, type ScoreOpts, type ScoreResult } from './score.ts';
import { YouTubeError, type ChannelInfo, type VideoInfo, type YouTubeApi } from './youtube.ts';

export interface NicheConfig {
  /** Search phrases that find Shorts in the niche (each costs 100 units per page). */
  queries: string[];
  /** Channels to always include: "@handle" or "UC…" ids. */
  channels?: string[];
  /** Channels to never include (off-niche channels search keeps finding). */
  exclude?: string[];
  /** Regex (case-insensitive) a Short's title, description or tags must match. Use it when search pulls in general entertainment channels. */
  match?: string;
  regionCode?: string;
  language?: string;
  /** Result pages per query (50 Shorts each). Default 1. */
  searchPages?: number;
  minViews?: number;
  minScore?: number;
  /** Skip channels whose usual Short gets fewer views than this. */
  minBaseline?: number;
  /** Who --tag and --steal write ideas for: the channel, what it can produce, its material. */
  creator?: string;
}

export interface NicheState {
  channels: Record<string, { title: string; source: 'seed' | 'search'; hits: number; firstSeen: string }>;
  handles: Record<string, string>;
  lastDiscoveryAt: string | null;
  /** Video ids already reported, so the report can mark what's new. */
  seen: string[];
}

export const emptyState = (): NicheState => ({ channels: {}, handles: {}, lastDiscoveryAt: null, seen: [] });

export interface RunOpts {
  score: ScoreOpts;
  discover: 'auto' | 'always' | 'never';
  /** Re-run search after this many days when discover is 'auto'. */
  rediscoverDays: number;
  maxChannels: number;
  perChannel: number;
  log?: (msg: string) => void;
}

export interface RunResult extends ScoreResult {
  newIds: Set<string>;
  units: number;
  channelsFetched: number;
  stoppedEarly: string | null;
  discovered: number;
}

const DAY = 86_400_000;

export async function runNiche(
  yt: YouTubeApi,
  config: NicheConfig,
  state: NicheState,
  opts: RunOpts,
): Promise<RunResult> {
  const log = opts.log ?? (() => {});
  const now = opts.score.now;
  let stoppedEarly: string | null = null;
  let discovered = 0;

  const toId = async (ref: string): Promise<string | null> => {
    if (/^UC[\w-]{22}$/.test(ref)) return ref;
    const key = ref.toLowerCase().replace(/^@?/, '@');
    if (state.handles[key]) return state.handles[key];
    const id = await yt.resolveHandle(key);
    if (id) state.handles[key] = id;
    else log(`  could not resolve ${ref}`);
    return id;
  };

  try {
    // 1. Seeds and excludes.
    const excluded = new Set<string>();
    for (const ref of config.exclude ?? []) {
      const id = await toId(ref);
      if (id) excluded.add(id);
    }
    for (const ref of config.channels ?? []) {
      const id = await toId(ref);
      if (id && !state.channels[id]) {
        state.channels[id] = { title: ref, source: 'seed', hits: 0, firstSeen: now.toISOString() };
      }
    }

    // 2. Discovery: search finds Shorts; their channels join the pool.
    const stale =
      !state.lastDiscoveryAt || now.getTime() - Date.parse(state.lastDiscoveryAt) > opts.rediscoverDays * DAY;
    const discoveredAny = Object.values(state.channels).some((c) => c.source === 'search');
    if (opts.discover === 'always' || (opts.discover === 'auto' && (stale || !discoveredAny))) {
      const publishedAfter = new Date(now.getTime() - opts.score.windowDays * DAY).toISOString();
      for (const q of config.queries) {
        const hits = await yt.searchShorts(q, {
          publishedAfter,
          pages: config.searchPages ?? 1,
          regionCode: config.regionCode,
          relevanceLanguage: config.language,
        });
        log(`  search "${q}": ${hits.length} videos`);
        for (const hit of hits) {
          const c = state.channels[hit.channelId];
          if (c) c.hits++;
          else {
            state.channels[hit.channelId] = { title: hit.channelId, source: 'search', hits: 1, firstSeen: now.toISOString() };
            discovered++;
          }
        }
      }
      state.lastDiscoveryAt = now.toISOString();
    }

    for (const id of excluded) delete state.channels[id];
  } catch (e) {
    if (!(e instanceof YouTubeError && e.quotaExceeded)) throw e;
    stoppedEarly = 'quota reached during discovery';
  }

  // 3. The pool: seeds first, then channels search found most often.
  const pool = Object.entries(state.channels)
    .sort(([, a], [, b]) => (a.source === b.source ? b.hits - a.hits : a.source === 'seed' ? -1 : 1))
    .slice(0, opts.maxChannels)
    .map(([id]) => id);

  const channels: ChannelInfo[] = [];
  const videosByChannel = new Map<string, VideoInfo[]>();
  let channelsFetched = 0;

  const quotaStop = (e: unknown, msg: string) => {
    if (!(e instanceof YouTubeError && e.quotaExceeded)) throw e;
    stoppedEarly ??= msg;
  };

  if (!stoppedEarly) {
    const shortIds: string[] = [];
    try {
      channels.push(...(await yt.channels(pool)));
      for (const c of channels) if (state.channels[c.id]) state.channels[c.id].title = c.title;

      // 4. Each channel's recent Shorts, then their stats in batches of 50.
      await forEachLimit(channels, 8, async (c) => {
        const ids = await yt.recentShortIds(c.id, opts.perChannel);
        shortIds.push(...ids);
        channelsFetched++;
      });
    } catch (e) {
      quotaStop(e, `quota reached after ${channelsFetched} of ${pool.length} channels`);
    }
    log(`  ${channelsFetched} channels, ${shortIds.length} Shorts`);
    try {
      for (const v of await yt.videos([...new Set(shortIds)])) {
        const list = videosByChannel.get(v.channelId) ?? [];
        list.push(v);
        videosByChannel.set(v.channelId, list);
      }
    } catch (e) {
      quotaStop(e, 'quota reached before video stats were fetched');
    }
  }

  // 5. Score, and mark what this niche hasn't reported before.
  const result = scoreShorts(channels, videosByChannel, opts.score);
  const seen = new Set(state.seen);
  const newIds = new Set(result.outliers.filter((o) => !seen.has(o.video.id)).map((o) => o.video.id));
  for (const id of newIds) seen.add(id);
  state.seen = [...seen].slice(-5000);

  return { ...result, newIds, units: yt.units, channelsFetched, stoppedEarly, discovered };
}

async function forEachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  let failure: unknown = null;
  const worker = async () => {
    while (next < items.length && !failure) {
      const item = items[next++];
      try {
        await fn(item);
      } catch (e) {
        failure ??= e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failure) throw failure;
}

export type { Outlier };
