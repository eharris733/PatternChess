// Minimal YouTube Data API v3 client for Shorts research. Counts quota units
// as it goes (default project quota: 10,000 units a day).
//
// Costs: search.list 100, every other call here 1 (up to 50 ids per call).

const API = 'https://www.googleapis.com/youtube/v3';

export interface ChannelInfo {
  id: string;
  title: string;
  handle: string | null;
  subscribers: number | null; // null when the channel hides it
  thumbnail: string | null;
}

export interface VideoInfo {
  id: string;
  channelId: string;
  title: string;
  description: string;
  tags: string[];
  publishedAt: string;
  durationSec: number;
  views: number;
  likes: number | null;
  comments: number | null;
  thumbnail: string | null;
}

export interface SearchHit {
  videoId: string;
  channelId: string;
}

/** The subset of the client the pipeline uses, so tests can fake it. */
export interface YouTubeApi {
  units: number;
  searchShorts(q: string, opts: SearchOpts): Promise<SearchHit[]>;
  resolveHandle(handle: string): Promise<string | null>;
  channels(ids: string[]): Promise<ChannelInfo[]>;
  recentShortIds(channelId: string, max: number): Promise<string[]>;
  videos(ids: string[]): Promise<VideoInfo[]>;
}

export interface SearchOpts {
  publishedAfter: string;
  pages?: number;
  regionCode?: string;
  relevanceLanguage?: string;
}

export class YouTubeError extends Error {
  readonly status: number;
  readonly reason: string | null;
  constructor(status: number, message: string, reason: string | null) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
  get quotaExceeded(): boolean {
    return this.reason === 'quotaExceeded' || this.reason === 'dailyLimitExceeded';
  }
}

export class YouTube implements YouTubeApi {
  units = 0;
  private readonly key: string;
  private readonly maxUnits: number;

  constructor(key: string, maxUnits = Infinity) {
    this.key = key;
    this.maxUnits = maxUnits;
  }

  private async get(path: string, params: Record<string, string | number | undefined>, cost: number) {
    if (this.units + cost > this.maxUnits) {
      throw new YouTubeError(429, `Unit budget of ${this.maxUnits} reached`, 'quotaExceeded');
    }
    const url = new URL(`${API}/${path}`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
    url.searchParams.set('key', this.key);
    const res = await fetch(url);
    this.units += cost;
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as
        | { error?: { message?: string; errors?: { reason?: string }[] } }
        | null;
      throw new YouTubeError(
        res.status,
        body?.error?.message ?? res.statusText,
        body?.error?.errors?.[0]?.reason ?? null,
      );
    }
    return res.json() as Promise<any>;
  }

  async searchShorts(q: string, opts: SearchOpts): Promise<SearchHit[]> {
    const hits: SearchHit[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < (opts.pages ?? 1); page++) {
      const data = await this.get(
        'search',
        {
          part: 'snippet',
          type: 'video',
          videoDuration: 'short', // under 4 minutes; Shorts are confirmed per channel later
          order: 'viewCount',
          maxResults: 50,
          q,
          publishedAfter: opts.publishedAfter,
          regionCode: opts.regionCode,
          relevanceLanguage: opts.relevanceLanguage,
          pageToken,
        },
        100,
      );
      for (const item of data.items ?? []) {
        if (item.id?.videoId && item.snippet?.channelId) {
          hits.push({ videoId: item.id.videoId, channelId: item.snippet.channelId });
        }
      }
      pageToken = data.nextPageToken;
      if (!pageToken) break;
    }
    return hits;
  }

  async resolveHandle(handle: string): Promise<string | null> {
    const h = handle.startsWith('@') ? handle : `@${handle}`;
    const data = await this.get('channels', { part: 'id', forHandle: h }, 1);
    return data.items?.[0]?.id ?? null;
  }

  async channels(ids: string[]): Promise<ChannelInfo[]> {
    const out: ChannelInfo[] = [];
    for (const batch of chunk(ids, 50)) {
      const data = await this.get('channels', { part: 'snippet,statistics', id: batch.join(','), maxResults: 50 }, 1);
      for (const c of data.items ?? []) {
        out.push({
          id: c.id,
          title: c.snippet?.title ?? c.id,
          handle: c.snippet?.customUrl ?? null,
          subscribers: c.statistics?.hiddenSubscriberCount ? null : num(c.statistics?.subscriberCount),
          thumbnail: c.snippet?.thumbnails?.default?.url ?? null,
        });
      }
    }
    return out;
  }

  /**
   * The channel's most recent Shorts. Every channel has a Shorts-only uploads
   * playlist, "UUSH" + the channel id without its "UC" prefix; it 404s when the
   * channel has no Shorts. If that playlist ever stops resolving, fall back to
   * the full uploads playlist ("UU…") and keep videos of 3 minutes or less.
   */
  async recentShortIds(channelId: string, max: number): Promise<string[]> {
    const suffix = channelId.slice(2);
    try {
      return await this.playlistVideoIds(`UUSH${suffix}`, max);
    } catch (e) {
      if (!(e instanceof YouTubeError) || e.status !== 404) throw e;
    }
    let ids: string[];
    try {
      ids = await this.playlistVideoIds(`UU${suffix}`, max);
    } catch (e) {
      if (e instanceof YouTubeError && e.status === 404) return [];
      throw e;
    }
    const vids = await this.videos(ids);
    return vids.filter((v) => v.durationSec > 0 && v.durationSec <= 180).map((v) => v.id);
  }

  private async playlistVideoIds(playlistId: string, max: number): Promise<string[]> {
    const ids: string[] = [];
    let pageToken: string | undefined;
    while (ids.length < max) {
      const data = await this.get(
        'playlistItems',
        { part: 'contentDetails', playlistId, maxResults: Math.min(50, max - ids.length), pageToken },
        1,
      );
      for (const item of data.items ?? []) {
        if (item.contentDetails?.videoId) ids.push(item.contentDetails.videoId);
      }
      pageToken = data.nextPageToken;
      if (!pageToken) break;
    }
    return ids;
  }

  async videos(ids: string[]): Promise<VideoInfo[]> {
    const out: VideoInfo[] = [];
    for (const batch of chunk(ids, 50)) {
      const data = await this.get(
        'videos',
        { part: 'snippet,statistics,contentDetails', id: batch.join(','), maxResults: 50 },
        1,
      );
      for (const v of data.items ?? []) {
        out.push({
          id: v.id,
          channelId: v.snippet?.channelId ?? '',
          title: v.snippet?.title ?? '',
          description: String(v.snippet?.description ?? '').slice(0, 1500),
          tags: Array.isArray(v.snippet?.tags) ? v.snippet.tags.slice(0, 30) : [],
          publishedAt: v.snippet?.publishedAt ?? '',
          durationSec: parseIsoDuration(v.contentDetails?.duration ?? ''),
          views: num(v.statistics?.viewCount) ?? 0,
          likes: num(v.statistics?.likeCount),
          comments: num(v.statistics?.commentCount),
          thumbnail:
            v.snippet?.thumbnails?.high?.url ?? v.snippet?.thumbnails?.medium?.url ?? v.snippet?.thumbnails?.default?.url ?? null,
        });
      }
    }
    return out;
  }
}

export function parseIsoDuration(iso: string): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(iso);
  if (!m) return 0;
  const [, d, h, min, s] = m;
  return Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(min ?? 0) * 60 + Math.round(Number(s ?? 0));
}

function num(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function chunk<T>(xs: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}
