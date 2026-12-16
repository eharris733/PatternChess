// Pure outlier scoring: a Short's views divided by what that channel's Shorts
// were getting at the time (the median of its nearest neighbours in posting
// order). "12x" means the idea beat the channel's form twelve times over,
// which is what makes a format worth copying whatever the channel's size.
//
// Why neighbours and not the channel's whole history: Shorts channels grow in
// steps. A channel whose Shorts got 2K views three months ago and 35K now
// would make every recent Short look like a 15x outlier against its lifetime
// median (seen on the first real chess run, 2026-12-15).

import type { ChannelInfo, VideoInfo } from './youtube.ts';

export interface ScoreOpts {
  now: Date;
  /** Only Shorts published within this many days are candidates. */
  windowDays: number;
  /** Shorts younger than this are still gaining views, so they're never used as a baseline. */
  matureDays: number;
  /** How many neighbouring Shorts make up a Short's baseline. */
  neighbours: number;
  /** Mature neighbours a Short needs before its baseline means anything. */
  minSamples: number;
  /** Ignore channels whose usual Short gets fewer views than this (lottery hits). */
  minBaseline: number;
  minViews: number;
  minScore: number;
  /** Keep only this many outliers per channel (its best). 0 = no cap. */
  maxPerChannel: number;
  /** Only Shorts whose title, description or tags match are candidates. Baselines still use the channel's every Short. */
  match?: RegExp;
}

export const DEFAULT_SCORE_OPTS: Omit<ScoreOpts, 'now'> = {
  windowDays: 30,
  matureDays: 7,
  neighbours: 20,
  minSamples: 6,
  minBaseline: 1_000,
  minViews: 10_000,
  minScore: 3,
  maxPerChannel: 3,
};

export interface Baseline {
  median: number;
  samples: number;
}

export interface Outlier {
  video: VideoInfo;
  channel: ChannelInfo;
  /** views / baseline median */
  score: number;
  baseline: Baseline;
  ageDays: number;
  viewsPerDay: number;
  /** (likes + comments) / views, null when both are hidden */
  engagement: number | null;
  /** views / subscribers, null when subscribers are hidden or zero */
  subsRatio: number | null;
  /** Younger than matureDays: the score is still climbing. */
  rising: boolean;
  /** Other outliers from the same channel left out by maxPerChannel. */
  moreFromChannel: number;
}

export interface ScoreResult {
  outliers: Outlier[];
  channelsScored: number;
  channelsWithoutBaseline: number;
  channelsBelowMinBaseline: number;
}

const DAY = 86_400_000;

export function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function ageDays(publishedAt: string, now: Date): number {
  return Math.max(0, (now.getTime() - Date.parse(publishedAt)) / DAY);
}

/**
 * Each Short's baseline: the median views of the nearest `neighbours` mature
 * Shorts from the same channel, by posting order, walking outward on both
 * sides (the Short itself excluded). Null when fewer than `minSamples` exist.
 */
export function neighbourBaselines(
  videos: VideoInfo[],
  opts: Pick<ScoreOpts, 'now' | 'matureDays' | 'neighbours' | 'minSamples'>,
): Map<string, Baseline | null> {
  const sorted = [...videos].sort((a, b) => Date.parse(a.publishedAt) - Date.parse(b.publishedAt));
  const mature = sorted.map((v) => ageDays(v.publishedAt, opts.now) >= opts.matureDays);
  const out = new Map<string, Baseline | null>();
  for (let i = 0; i < sorted.length; i++) {
    const views: number[] = [];
    for (let d = 1; views.length < opts.neighbours && (i - d >= 0 || i + d < sorted.length); d++) {
      for (const j of [i - d, i + d]) {
        if (j >= 0 && j < sorted.length && mature[j] && views.length < opts.neighbours) views.push(sorted[j].views);
      }
    }
    // A floor of 1 keeps a dead channel's 0-view median from dividing by zero.
    out.set(sorted[i].id, views.length >= opts.minSamples ? { median: Math.max(1, median(views)), samples: views.length } : null);
  }
  return out;
}

export function scoreShorts(
  channels: ChannelInfo[],
  videosByChannel: Map<string, VideoInfo[]>,
  opts: ScoreOpts,
): ScoreResult {
  const all: Outlier[] = [];
  let channelsScored = 0;
  let channelsWithoutBaseline = 0;
  let channelsBelowMinBaseline = 0;

  for (const channel of channels) {
    const videos = videosByChannel.get(channel.id) ?? [];
    if (videos.length === 0) continue;
    const baselines = neighbourBaselines(videos, opts);
    const known = [...baselines.values()].filter((b): b is Baseline => b !== null);
    if (known.length === 0) {
      channelsWithoutBaseline++;
      continue;
    }
    channelsScored++;
    if (median(known.map((b) => b.median)) < opts.minBaseline) {
      channelsBelowMinBaseline++;
      continue;
    }
    for (const video of videos) {
      const baseline = baselines.get(video.id);
      if (!baseline || baseline.median < opts.minBaseline) continue;
      const age = ageDays(video.publishedAt, opts.now);
      if (age > opts.windowDays) continue;
      if (video.views < opts.minViews) continue;
      if (opts.match && !opts.match.test([video.title, video.description, ...video.tags].join('\n'))) continue;
      const score = video.views / baseline.median;
      if (score < opts.minScore) continue;
      const interactions = (video.likes ?? 0) + (video.comments ?? 0);
      all.push({
        video,
        channel,
        score,
        baseline,
        ageDays: age,
        viewsPerDay: video.views / Math.max(age, 1 / 24),
        engagement: video.likes === null && video.comments === null ? null : interactions / Math.max(1, video.views),
        subsRatio: channel.subscribers ? video.views / channel.subscribers : null,
        rising: age < opts.matureDays,
        moreFromChannel: 0,
      });
    }
  }

  all.sort((a, b) => b.score - a.score || b.video.views - a.video.views);

  const outliers: Outlier[] = [];
  const kept = new Map<string, Outlier[]>();
  for (const o of all) {
    const mine = kept.get(o.channel.id) ?? [];
    if (opts.maxPerChannel > 0 && mine.length >= opts.maxPerChannel) {
      mine[mine.length - 1].moreFromChannel++;
      continue;
    }
    mine.push(o);
    kept.set(o.channel.id, mine);
    outliers.push(o);
  }

  return { outliers, channelsScored, channelsWithoutBaseline, channelsBelowMinBaseline };
}
