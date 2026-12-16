// Tagging the top outliers of a run, and stealing one video's format.

import { join } from 'node:path';
import { AnalysisCache, analyzeOutlier, mapLimit, stealPlan, type ClaudeOpts, type CreatorContext, type StealPlan, type VideoAnalysis } from './analyze.ts';
import { fetchMedia } from './media.ts';
import { median, neighbourBaselines, ageDays, DEFAULT_SCORE_OPTS, type Outlier } from './score.ts';
import type { YouTubeApi } from './youtube.ts';

export interface TagOpts extends ClaudeOpts {
  dataDir: string;
  concurrency?: number;
  log?: (msg: string) => void;
}

/** Fetches media and a Claude breakdown for each outlier, reusing cached ones. Failures are logged and skipped. */
export async function tagOutliers(outliers: Outlier[], ctx: CreatorContext, opts: TagOpts): Promise<Map<string, VideoAnalysis>> {
  const log = opts.log ?? (() => {});
  const cache = new AnalysisCache(join(opts.dataDir, 'analysis'), ctx);
  const result = new Map<string, VideoAnalysis>();
  let done = 0;
  await mapLimit(outliers, opts.concurrency ?? 3, async (o) => {
    const cached = cache.get(o.video.id);
    try {
      const analysis = cached ?? (await analyzeOutlier(o, await fetchMedia(o.video.id, join(opts.dataDir, 'media')), ctx, opts));
      if (!cached) cache.set(o.video.id, analysis);
      result.set(o.video.id, analysis);
      log(`  [${++done}/${outliers.length}] ${analysis.format.padEnd(10)} ${analysis.formatName}${cached ? ' (cached)' : ''}`);
    } catch (e) {
      log(`  [${++done}/${outliers.length}] failed ${o.video.id}: ${(e as Error).message.slice(0, 160)}`);
    }
  });
  return result;
}

export function parseVideoId(input: string): string | null {
  const s = input.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s);
    if (u.hostname.endsWith('youtu.be')) return u.pathname.slice(1, 12) || null;
    const v = u.searchParams.get('v');
    if (v) return v;
    const m = /\/(?:shorts|embed|live)\/([\w-]{11})/.exec(u.pathname);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

export interface StealResult {
  outlier: Outlier;
  plan: StealPlan;
  /** False when the channel has too few Shorts for a score. */
  scored: boolean;
}

/** Scores one video against its channel, then has Claude write scripts in its format. */
export async function stealVideo(yt: YouTubeApi, input: string, ctx: CreatorContext, opts: TagOpts & { scripts?: number }): Promise<StealResult> {
  const id = parseVideoId(input);
  if (!id) throw new Error(`Not a YouTube video link or id: ${input}`);
  const [video] = await yt.videos([id]);
  if (!video) throw new Error(`No public video ${id}`);
  const [channel] = await yt.channels([video.channelId]);
  const now = new Date();

  const recent = await yt.videos((await yt.recentShortIds(video.channelId, 100)).filter((x) => x !== id));
  const baseline = neighbourBaselines([...recent, video], { ...DEFAULT_SCORE_OPTS, now }).get(id) ?? null;
  const fallback = recent.length ? { median: Math.max(1, median(recent.map((v) => v.views))), samples: recent.length } : null;
  const b = baseline ?? fallback;
  const age = ageDays(video.publishedAt, now);
  const outlier: Outlier = {
    video,
    channel,
    score: b ? video.views / b.median : 1,
    baseline: b ?? { median: video.views, samples: 0 },
    ageDays: age,
    viewsPerDay: video.views / Math.max(age, 1 / 24),
    engagement: null,
    subsRatio: null,
    rising: age < DEFAULT_SCORE_OPTS.matureDays,
    moreFromChannel: 0,
  };
  opts.log?.(`  ${video.title} · ${channel.title} · ${video.views} views${b ? `, ${outlier.score.toFixed(1)}× its channel` : ''}`);
  opts.log?.('  fetching frames and captions…');
  const media = await fetchMedia(id, join(opts.dataDir, 'media'));
  opts.log?.(`  writing ${opts.scripts ?? 3} scripts with Claude (${opts.model})…`);
  const plan = await stealPlan(outlier, media, ctx, opts, opts.scripts ?? 3);
  return { outlier, plan, scored: !!b };
}
