// node --test tools/shorts-outliers/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { neighbourBaselines, median, scoreShorts, DEFAULT_SCORE_OPTS } from './score.ts';
import { emptyState, runNiche } from './run.ts';
import { renderCsv, renderHtml, compact } from './report.ts';
import { parseIsoDuration, YouTubeError, type ChannelInfo, type VideoInfo, type YouTubeApi } from './youtube.ts';

const NOW = new Date('2026-12-14T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const opts = { ...DEFAULT_SCORE_OPTS, now: NOW };

let n = 0;
function video(channelId: string, views: number, age: number, extra: Partial<VideoInfo> = {}): VideoInfo {
  return {
    id: `v${++n}`, channelId, title: `Short ${n}`, description: '', tags: [], publishedAt: daysAgo(age), durationSec: 30,
    views, likes: Math.round(views * 0.05), comments: 10, thumbnail: null, ...extra,
  };
}
const channel = (id: string, subs: number | null = 1000): ChannelInfo => ({ id, title: id, handle: null, subscribers: subs, thumbnail: null });

test('median', () => {
  assert.equal(median([]), 0);
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test('ISO durations', () => {
  assert.equal(parseIsoDuration('PT59S'), 59);
  assert.equal(parseIsoDuration('PT1M5S'), 65);
  assert.equal(parseIsoDuration('PT3M'), 180);
  assert.equal(parseIsoDuration('P0D'), 0);
  assert.equal(parseIsoDuration('garbage'), 0);
});

test('baseline: nearest mature neighbours, never young Shorts', () => {
  const vids = [10, 20, 30, 40, 50].map((k, i) => video('A', k * 1000, 30 - i)); // ages 30..26
  const young = [video('A', 1e6, 2), video('A', 1e6, 1)];
  const few = neighbourBaselines([...vids, ...young], { ...opts, minSamples: 6 });
  assert.equal(few.get(young[1].id), null); // only 5 mature neighbours
  const b = neighbourBaselines([...vids, ...young], { ...opts, minSamples: 5 });
  assert.deepEqual(b.get(young[1].id), { median: 30_000, samples: 5 });
  // A Short's own views never count toward its baseline, and young ones never do.
  const own = neighbourBaselines([...vids, ...young], { ...opts, minSamples: 4 });
  assert.deepEqual(own.get(vids[0].id), { median: 35_000, samples: 4 });
});

test('a growing channel is judged on its current form', () => {
  const old = [...Array(12)].map((_, i) => video('G', 2_000, 80 - i)); // months ago: ~2K
  const recent = [...Array(12)].map((_, i) => video('G', 35_000, 28 - i)); // now: ~35K
  const hit = video('G', 400_000, 12);
  const res = scoreShorts([channel('G')], new Map([['G', [...old, ...recent, hit]]]), { ...opts, maxPerChannel: 0 });
  assert.deepEqual(res.outliers.map((o) => o.video.id), [hit.id]);
  assert.ok(res.outliers[0].score > 10 && res.outliers[0].score < 12);
});

test('channels with a tiny usual Short are skipped', () => {
  const vids = [...Array(10)].map(() => video('T', 100, 20)).concat(video('T', 700_000, 3));
  const res = scoreShorts([channel('T')], new Map([['T', vids]]), opts);
  assert.equal(res.outliers.length, 0);
  assert.equal(res.channelsBelowMinBaseline, 1);
});

test('keeps the best few per channel and counts the rest', () => {
  const base = [...Array(10)].map(() => video('H', 5_000, 25));
  const hits = [60_000, 50_000, 40_000, 30_000, 20_000].map((v) => video('H', v, 10));
  const res = scoreShorts([channel('H')], new Map([['H', [...base, ...hits]]]), opts);
  assert.deepEqual(res.outliers.map((o) => o.video.views), [60_000, 50_000, 40_000]);
  assert.equal(res.outliers[2].moreFromChannel, 2);
});

test('scores against the channel, not raw views', () => {
  // Big channel: usual 1M, one 2M Short (2x, not an outlier).
  const big = [...Array(8)].map(() => video('BIG', 1_000_000, 20));
  const bigHit = video('BIG', 2_000_000, 10);
  // Small channel: usual 5K, one 100K Short (20x, an outlier).
  const small = [...Array(8)].map(() => video('SMALL', 5_000, 20));
  const smallHit = video('SMALL', 100_000, 3);
  const res = scoreShorts(
    [channel('BIG'), channel('SMALL')],
    new Map([['BIG', [...big, bigHit]], ['SMALL', [...small, smallHit]]]),
    opts,
  );
  assert.deepEqual(res.outliers.map((o) => o.video.id), [smallHit.id]);
  assert.equal(res.outliers[0].score, 20);
  assert.equal(res.outliers[0].rising, true);
  assert.equal(res.channelsScored, 2);
});

test('window, min views and channels without a baseline', () => {
  const base = [...Array(8)].map(() => video('A', 1_000, 40));
  const old = video('A', 90_000, 45); // outside the 30-day window
  const tiny = video('A', 8_000, 5); // 8x but under 10K views
  const ok = video('A', 12_000, 5);
  const res = scoreShorts(
    [channel('A'), channel('NEW')],
    new Map([['A', [...base, old, tiny, ok]], ['NEW', [video('NEW', 1e6, 2)]]]),
    opts,
  );
  assert.deepEqual(res.outliers.map((o) => o.video.id), [ok.id]);
  assert.equal(res.channelsWithoutBaseline, 1);
});

class FakeYouTube implements YouTubeApi {
  units = 0;
  searches: string[] = [];
  quotaAfterChannels = Infinity;
  private fetched = 0;
  private chans: ChannelInfo[];
  private vids: VideoInfo[];
  private searchMap: Record<string, string[]>;
  private handles: Record<string, string>;
  constructor(chans: ChannelInfo[], vids: VideoInfo[], searchMap: Record<string, string[]>, handles: Record<string, string> = {}) {
    this.chans = chans;
    this.vids = vids;
    this.searchMap = searchMap;
    this.handles = handles;
  }
  async searchShorts(q: string) {
    this.units += 100;
    this.searches.push(q);
    return (this.searchMap[q] ?? []).map((channelId, i) => ({ videoId: `s${i}`, channelId }));
  }
  async resolveHandle(h: string) {
    this.units++;
    return this.handles[h] ?? null;
  }
  async channels(ids: string[]) {
    this.units++;
    return this.chans.filter((c) => ids.includes(c.id));
  }
  async recentShortIds(channelId: string) {
    if (this.fetched++ >= this.quotaAfterChannels) throw new YouTubeError(403, 'quota', 'quotaExceeded');
    this.units++;
    return this.vids.filter((v) => v.channelId === channelId).map((v) => v.id);
  }
  async videos(ids: string[]) {
    this.units++;
    return this.vids.filter((v) => ids.includes(v.id));
  }
}

const CHAN_A = 'UC' + 'a'.repeat(22);
const CHAN_B = 'UC' + 'b'.repeat(22);
const CHAN_X = 'UC' + 'x'.repeat(22);

function fixture() {
  const vids = [
    ...[...Array(8)].map(() => video(CHAN_A, 2_000, 20)),
    video(CHAN_A, 50_000, 4),
    ...[...Array(8)].map(() => video(CHAN_B, 10_000, 20)),
    video(CHAN_B, 200_000, 9),
    ...[...Array(8)].map(() => video(CHAN_X, 1e6, 20)),
  ];
  return new FakeYouTube([channel(CHAN_A), channel(CHAN_B), channel(CHAN_X)], vids, { 'chess tips': [CHAN_B, CHAN_X, CHAN_B] }, { '@seed': CHAN_A });
}

const runOpts = { score: opts, discover: 'auto' as const, rediscoverDays: 7, maxChannels: 250, perChannel: 100 };

test('pipeline: seeds + discovery, excludes, ranks, remembers what it reported', async () => {
  const yt = fixture();
  const state = emptyState();
  const config = { queries: ['chess tips'], channels: ['@seed'], exclude: [CHAN_X] };

  const first = await runNiche(yt, config, state, runOpts);
  assert.deepEqual(first.outliers.map((o) => o.channel.id), [CHAN_A, CHAN_B]); // 25x, 20x
  assert.equal(first.newIds.size, 2);
  assert.equal(state.channels[CHAN_B].hits, 2);
  assert.equal(state.channels[CHAN_X], undefined);
  assert.equal(state.handles['@seed'], CHAN_A);
  assert.equal(first.stoppedEarly, null);

  // Second run: discovery is fresh, so no search; nothing is new.
  const second = await runNiche(yt, config, state, { ...runOpts, score: { ...opts, now: new Date(NOW.getTime() + 86_400_000) } });
  assert.equal(yt.searches.length, 1);
  assert.equal(second.outliers.length, 2);
  assert.equal(second.newIds.size, 0);
});

test('pipeline: quota mid-run reports partial results instead of crashing', async () => {
  const yt = fixture();
  yt.quotaAfterChannels = 1;
  const res = await runNiche(yt, { queries: ['chess tips'], channels: ['@seed'] }, emptyState(), runOpts);
  assert.match(res.stoppedEarly ?? '', /quota/);
  assert.ok(res.outliers.length <= 1);
});

test('reports escape titles and defuse CSV formulas', async () => {
  const yt = new FakeYouTube(
    [channel(CHAN_A)],
    [...[...Array(8)].map(() => video(CHAN_A, 1_000, 20)), video(CHAN_A, 90_000, 3, { title: '=HYPERLINK("x") <b>"wow"</b>' })],
    {},
  );
  const res = await runNiche(yt, { queries: [], channels: [CHAN_A] }, emptyState(), { ...runOpts, discover: 'never' });
  const html = renderHtml(res, { niche: 'chess', generatedAt: NOW, windowDays: 30, minViews: 10_000, minScore: 3, minBaseline: 1_000 });
  assert.ok(html.includes('&lt;b&gt;'));
  assert.ok(!html.includes('<b>"wow"'));
  assert.ok(renderCsv(res).includes(`"'=HYPERLINK(""x"")`));
  assert.equal(compact(1_234_567), '1.23M');
  assert.equal(compact(45_000), '45K');
});

import { parseVideoId } from './steal.ts';
import { json3ToText, sheetTimes } from './media.ts';

test('parses every kind of YouTube link', () => {
  for (const u of [
    'https://www.youtube.com/shorts/JErT7j7-S3E',
    'https://youtube.com/shorts/JErT7j7-S3E?si=abc',
    'https://www.youtube.com/watch?v=JErT7j7-S3E&t=3',
    'https://youtu.be/JErT7j7-S3E',
    'JErT7j7-S3E',
  ]) assert.equal(parseVideoId(u), 'JErT7j7-S3E', u);
  assert.equal(parseVideoId('https://example.com/foo'), null);
  assert.equal(parseVideoId('not a link'), null);
});

test('contact sheet times: three hook frames, the rest spread to the end', () => {
  const t = sheetTimes(56);
  assert.equal(t.length, 10);
  assert.deepEqual(t.slice(0, 3), [0, 1, 2.5]);
  assert.equal(t.at(-1), 55.5);
  assert.ok(t.every((x, i) => i === 0 || x > t[i - 1]));
  assert.ok(sheetTimes(2).every((x) => x <= 3));
});

test('captions become timestamped lines', () => {
  const raw = JSON.stringify({ events: [{ tStartMs: 100, segs: [{ utf8: 'If you always play ' }, { utf8: 'e4,' }] }, { tStartMs: 3490, segs: [{ utf8: '\n' }] }, { tStartMs: 65_000, segs: [{ utf8: 'try d4.' }] }] });
  assert.equal(json3ToText(raw), '[0:00] If you always play e4,\n[1:05] try d4.');
  assert.equal(json3ToText('not json'), null);
});

test('sounds: parsed from the page, own audio is not a song, trending needs 2+', async () => {
  const { parseSound, songOf, trendingSounds } = await import('./sound.ts');
  const page = (label: string, icon = 'MUSIC_NOTE_SYMBOL') =>
    `<script>var ytInitialData = {"x":{"titleFormatted":{"content":"${label}"},"iconImage":{"clientResource":{"imageName":"${icon}"}}}};</script>`;
  assert.equal(parseSound(page("God\\u0027s Plan · Drake")), "God's Plan · Drake");
  assert.equal(parseSound('<script>var ytInitialData = {"soundAttributionTitle":{"content":"Original Sound"}};</script>'), 'Original Sound');
  assert.equal(parseSound('<html>nothing here</html>'), null);
  assert.equal(songOf('Original Sound'), null);
  assert.equal(songOf('Original Sound (Contains music from: E.T. · Toy-Box)'), 'E.T. · Toy-Box');
  assert.equal(songOf("God's Plan · Drake"), "God's Plan · Drake");

  const vids = [video('a', 9000, 10), video('b', 5000, 10), video('c', 7000, 10), video('d', 3000, 10)];
  const outs = vids.map((v, i) => ({
    video: v, channel: channel(v.channelId), score: 10 - i, baseline: { median: 100, n: 20 }, ageDays: 10, viewsPerDay: 1, engagement: null, rising: false, moreFromChannel: 0,
  })) as unknown as import('./score.ts').Outlier[];
  const sounds = new Map<string, string | null>([
    [vids[0].id, "God's Plan · Drake"],
    [vids[1].id, 'Original Sound (Contains music from: God\'s Plan · Drake)'],
    [vids[2].id, 'Original Sound'],
    [vids[3].id, 'Panic · EsDeeKid'],
  ]);
  const t = trendingSounds(outs, sounds);
  assert.equal(t.length, 1);
  assert.equal(t[0].song, "God's Plan · Drake");
  assert.equal(t[0].videos, 2);
  assert.equal(t[0].views, 14000);
  assert.equal(trendingSounds(outs, sounds, 1).length, 2);
});
