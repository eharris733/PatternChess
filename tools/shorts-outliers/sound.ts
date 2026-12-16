// Which sound a Short uses ("God's Plan · Drake", "Original Sound", …), read
// from the Shorts page the way the player shows it. The Data API doesn't expose
// it. One page fetch per video, no API units; results are cached forever (a
// Short's sound doesn't change).

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Outlier } from './score.ts';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

/** Pulls the sound label out of a Shorts page's HTML. */
export function parseSound(html: string): string | null {
  // only the page's own data, not the escaped copies of other Shorts in the feed
  const start = html.indexOf('var ytInitialData');
  const s = start >= 0 ? html.slice(start) : html;
  const music = s.match(/"titleFormatted":\{"content":"((?:[^"\\]|\\.)+)"\},"iconImage":\{"clientResource":\{"imageName":"MUSIC_NOTE_SYMBOL"/);
  const raw = music?.[1] ?? s.match(/"soundAttributionTitle":\{"content":"((?:[^"\\]|\\.)+)"/)?.[1];
  if (!raw) return null;
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw;
  }
}

/**
 * The reusable song behind a sound label, or null for a creator's own audio.
 * "Original Sound (Contains music from: X)" counts as X.
 */
export function songOf(sound: string | null | undefined): string | null {
  if (!sound) return null;
  const t = sound.trim();
  const contains = t.match(/^Original Sound \(Contains music from: (.+)\)$/i);
  if (contains) return contains[1].trim();
  if (/^original sound$/i.test(t)) return null;
  return t;
}

export async function fetchSound(videoId: string, fetchFn: typeof fetch = fetch): Promise<string | null> {
  const res = await fetchFn(`https://www.youtube.com/shorts/${videoId}`, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.8' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseSound(await res.text());
}

interface CacheEntry { sound: string | null; at: string }

export class SoundCache {
  private readonly path: string;
  private readonly data: Record<string, CacheEntry>;
  constructor(path: string) {
    this.path = path;
    this.data = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, CacheEntry>) : {};
  }
  has(id: string): boolean { return id in this.data; }
  get(id: string): string | null { return this.data[id]?.sound ?? null; }
  set(id: string, sound: string | null): void { this.data[id] = { sound, at: new Date().toISOString() }; }
  save(): void { writeFileSync(this.path, JSON.stringify(this.data, null, 1)); }
}

/** Sound per video id, fetching only the ones the cache doesn't know. Failures are left out. */
export async function soundsFor(
  ids: string[],
  cache: SoundCache,
  opts: { concurrency?: number; fetchFn?: typeof fetch; log?: (m: string) => void } = {},
): Promise<Map<string, string | null>> {
  const todo = [...new Set(ids)].filter((id) => !cache.has(id));
  let failed = 0;
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const id = todo[next++];
      try {
        cache.set(id, await fetchSound(id, opts.fetchFn));
      } catch {
        failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 6, todo.length) }, worker));
  if (todo.length) {
    cache.save();
    opts.log?.(`  sounds: ${todo.length - failed} fetched${failed ? `, ${failed} failed` : ''}, ${ids.length - todo.length} cached`);
  }
  const out = new Map<string, string | null>();
  for (const id of ids) if (cache.has(id)) out.set(id, cache.get(id));
  return out;
}

export interface TrendingSound {
  song: string;
  videos: number;
  channels: number;
  views: number;
  /** Outliers using it, best score first. */
  examples: Outlier[];
}

/** Songs used by more than one outlier (or by any, with minVideos 1), most videos first. */
export function trendingSounds(outliers: Outlier[], sounds: Map<string, string | null>, minVideos = 2): TrendingSound[] {
  const by = new Map<string, Outlier[]>();
  for (const o of outliers) {
    const song = songOf(sounds.get(o.video.id));
    if (!song) continue;
    const key = song.toLowerCase();
    by.set(key, [...(by.get(key) ?? []), o]);
  }
  return [...by.values()]
    .filter((list) => list.length >= minVideos)
    .map((list) => {
      const examples = [...list].sort((a, b) => b.score - a.score);
      return {
        song: songOf(sounds.get(examples[0].video.id))!,
        videos: list.length,
        channels: new Set(list.map((o) => o.channel.id)).size,
        views: list.reduce((s, o) => s + o.video.views, 0),
        examples,
      };
    })
    .sort((a, b) => b.videos - a.videos || b.views - a.views);
}
