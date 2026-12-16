// Shorts outlier finder.
//
//   node tools/shorts-outliers/cli.ts --init
//   node tools/shorts-outliers/cli.ts --niche chess [--days 30] [--min-score 3] [--open]
//   node tools/shorts-outliers/cli.ts --all
//   node tools/shorts-outliers/cli.ts --niche chess --tag [--tag-top 40]
//   node tools/shorts-outliers/cli.ts --niche chess --steal <youtube url or id>
//
// See README.md next to this file.

import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DEFAULT_SCORE_OPTS } from './score.ts';
import { emptyState, runNiche, type NicheConfig, type NicheState } from './run.ts';
import { compact, renderCsv, renderHtml, renderTerminal } from './report.ts';
import { YouTube } from './youtube.ts';
import { synthesizePlaybook, type CreatorContext, type Playbook } from './analyze.ts';
import { playbookMarkdown, stealMarkdown } from './markdown.ts';
import { stealVideo, tagOutliers } from './steal.ts';
import { SoundCache, soundsFor, trendingSounds } from './sound.ts';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = resolve(process.env.SHORTS_OUTLIERS_DIR ?? join(here, '../../data/shorts-outliers'));
const configPath = join(dataDir, 'niches.json');

const { values: args } = parseArgs({
  options: {
    init: { type: 'boolean' },
    niche: { type: 'string', short: 'n' },
    all: { type: 'boolean' },
    days: { type: 'string' },
    'min-views': { type: 'string' },
    'min-score': { type: 'string' },
    'min-baseline': { type: 'string' },
    'max-per-channel': { type: 'string' },
    discover: { type: 'boolean' },
    'no-discover': { type: 'boolean' },
    'max-channels': { type: 'string' },
    'per-channel': { type: 'string' },
    'max-units': { type: 'string' },
    top: { type: 'string' },
    open: { type: 'boolean' },
    tag: { type: 'boolean' },
    'tag-top': { type: 'string' },
    steal: { type: 'string' },
    scripts: { type: 'string' },
    model: { type: 'string' },
    'no-sounds': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
});

function usage(): never {
  console.log(`Shorts outlier finder

  --init                 create ${configPath} from the example
  --niche, -n <name>     run one niche from niches.json
  --all                  run every niche
  --days <n>             only Shorts from the last n days (default ${DEFAULT_SCORE_OPTS.windowDays})
  --min-views <n>        default ${DEFAULT_SCORE_OPTS.minViews} (or the niche's minViews)
  --min-score <x>        views ÷ the channel's usual Short at the time, default ${DEFAULT_SCORE_OPTS.minScore}
  --min-baseline <n>     skip channels whose usual Short gets fewer views, default ${DEFAULT_SCORE_OPTS.minBaseline}
  --max-per-channel <n>  best outliers kept per channel, default ${DEFAULT_SCORE_OPTS.maxPerChannel} (0 = all)
  --discover             run search now (100 units per query page)
  --no-discover          skip search, rescore the known channels only
  --max-channels <n>     channels per run, default 250
  --per-channel <n>      recent Shorts per channel, default 100
  --max-units <n>        stop before spending more API units, default 5000
  --top <n>              rows printed to the terminal, default 15
  --open                 open the HTML report when done
  --no-sounds            skip reading each outlier's sound from its Shorts page
                         (on by default: one page fetch per new outlier, no API units)

  --tag                  have Claude break the top outliers down into formats and
                         merge them into a playbook (Claude Code CLI, your subscription)
  --tag-top <n>          how many outliers to tag, default 40 (cached, so reruns are cheap)
  --steal <url|id>       one video → its format + ready-to-shoot scripts for you
                         (uses the niche's "creator" brief; works on any Short)
  --scripts <n>          scripts per --steal, default 3
  --model <name>         Claude model for --tag/--steal, default sonnet

Needs YOUTUBE_API_KEY (env, .env.local, or ${join(dataDir, '.env')}).`);
  process.exit(0);
}

if (args.help) usage();

if (args.init) {
  mkdirSync(dataDir, { recursive: true });
  if (existsSync(configPath)) console.log(`${configPath} already exists.`);
  else {
    copyFileSync(join(here, 'niches.example.json'), configPath);
    console.log(`Created ${configPath}. Edit the queries and seed channels, then run --niche chess.`);
  }
  process.exit(0);
}

if (!args.niche && !args.all && !args.steal) usage();

for (const envFile of [join(dataDir, '.env'), join(here, '../../.env.local')]) {
  if (!process.env.YOUTUBE_API_KEY && existsSync(envFile)) {
    try {
      process.loadEnvFile(envFile);
    } catch {
      /* unreadable env file: fall through to the missing-key message */
    }
  }
}
const key = process.env.YOUTUBE_API_KEY;
if (!key) {
  console.error('Missing YOUTUBE_API_KEY. See tools/shorts-outliers/README.md ("API key").');
  process.exit(1);
}

if (!existsSync(configPath)) {
  console.error(`No ${configPath}. Run with --init first.`);
  process.exit(1);
}
const config = JSON.parse(readFileSync(configPath, 'utf8')) as Record<string, NicheConfig>;
const niches = args.all ? Object.keys(config).filter((n) => !n.startsWith('_')) : [args.niche!];

const int = (v: string | undefined, d: number) => (v === undefined ? d : Number(v));
const maxUnits = int(args['max-units'], 5000);
const yt = new YouTube(key, maxUnits);
const model = args.model ?? process.env.SHORTS_OUTLIERS_MODEL ?? 'sonnet';
const outDir = join(dataDir, 'out');
const contextFor = (niche: string | undefined): CreatorContext => ({
  niche: niche ?? 'general',
  creator: (niche && config[niche]?.creator) || 'A small creator who wants to make original Shorts in this niche. Assume simple production: phone camera, screen recordings, text overlays, voiceover.',
});

if (args.steal) {
  if (args.niche && !config[args.niche]) {
    console.error(`No niche "${args.niche}" in ${configPath}.`);
    process.exit(1);
  }
  const ctx = contextFor(args.niche);
  console.log(`\nsteal${args.niche ? ` (for ${args.niche})` : ''}`);
  const { outlier, plan, scored } = await stealVideo(yt, args.steal, ctx, {
    model,
    dataDir,
    scripts: int(args.scripts, 3),
    log: (m) => console.log(m),
  });
  mkdirSync(outDir, { recursive: true });
  const md = stealMarkdown(outlier, plan, scored);
  const mdPath = join(outDir, `steal-${outlier.video.id}.md`);
  writeFileSync(mdPath, md);
  console.log(`\n${md}\n  ${mdPath}`);
  if (args.open) execFile('open', [mdPath]);
  process.exit(0);
}

for (const niche of niches) {
  const nicheConfig = config[niche];
  if (!nicheConfig) {
    console.error(`No niche "${niche}" in ${configPath}. Have: ${Object.keys(config).join(', ')}`);
    process.exit(1);
  }

  const statePath = join(dataDir, 'state', `${niche}.json`);
  const state: NicheState = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : emptyState();
  const now = new Date();
  const score = {
    ...DEFAULT_SCORE_OPTS,
    now,
    windowDays: int(args.days, DEFAULT_SCORE_OPTS.windowDays),
    minViews: int(args['min-views'], nicheConfig.minViews ?? DEFAULT_SCORE_OPTS.minViews),
    minScore: int(args['min-score'], nicheConfig.minScore ?? DEFAULT_SCORE_OPTS.minScore),
    minBaseline: int(args['min-baseline'], nicheConfig.minBaseline ?? DEFAULT_SCORE_OPTS.minBaseline),
    maxPerChannel: int(args['max-per-channel'], DEFAULT_SCORE_OPTS.maxPerChannel),
    match: nicheConfig.match ? new RegExp(nicheConfig.match, 'i') : undefined,
  };

  console.log(`\n${niche}`);
  const unitsBefore = yt.units;
  const result = await runNiche(yt, nicheConfig, state, {
    score,
    discover: args.discover ? 'always' : args['no-discover'] ? 'never' : 'auto',
    rediscoverDays: 7,
    maxChannels: int(args['max-channels'], 250),
    perChannel: int(args['per-channel'], 100),
    log: (m) => console.log(m),
  });
  result.units = yt.units - unitsBefore;

  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, JSON.stringify(state, null, 2));

  const stamp = now.toISOString().slice(0, 10);
  mkdirSync(outDir, { recursive: true });

  const sounds = args['no-sounds'] || !result.outliers.length
    ? undefined
    : await soundsFor(result.outliers.map((o) => o.video.id), new SoundCache(join(dataDir, 'sounds.json')), { log: (m) => console.log(m) });

  let analyses = undefined as Awaited<ReturnType<typeof tagOutliers>> | undefined;
  let playbook: Playbook | null = null;
  if (args.tag && result.outliers.length) {
    const ctx = contextFor(niche);
    const picks = result.outliers.slice(0, int(args['tag-top'], 40));
    console.log(`\n  tagging ${picks.length} outliers with Claude (${model})…`);
    analyses = await tagOutliers(picks, ctx, { model, dataDir, log: (m) => console.log(m) });
    if (analyses.size >= 3) {
      console.log('  writing the playbook…');
      try {
        const items = picks.filter((o) => analyses!.has(o.video.id)).map((o) => ({ outlier: o, analysis: analyses!.get(o.video.id)! }));
        playbook = await synthesizePlaybook(items, ctx, { model });
        const byId = new Map(result.outliers.map((o) => [o.video.id, o]));
        writeFileSync(join(outDir, `${niche}-${stamp}-playbook.md`), playbookMarkdown(niche, stamp, playbook, byId));
        writeFileSync(join(outDir, `${niche}-${stamp}-playbook.json`), JSON.stringify(playbook, null, 2));
      } catch (e) {
        console.log(`  playbook failed: ${(e as Error).message.slice(0, 200)}`);
      }
    }
  }
  const meta = {
    niche, generatedAt: now, windowDays: score.windowDays, minViews: score.minViews, minScore: score.minScore, minBaseline: score.minBaseline,
  };
  const htmlPath = join(outDir, `${niche}-${stamp}.html`);
  writeFileSync(htmlPath, renderHtml(result, meta, { analyses, playbook, sounds }));
  writeFileSync(join(outDir, `${niche}-${stamp}.csv`), renderCsv(result, sounds));

  if (!result.outliers.length) console.log('  (no outliers)');
  else if (int(args.top, 15) > 0) console.log(renderTerminal(result, int(args.top, 15)));
  console.log(
    `\n  ${result.outliers.length} outliers (${result.newIds.size} new) from ${result.channelsScored} channels` +
      (result.discovered ? `, ${result.discovered} channels discovered` : '') +
      (result.channelsWithoutBaseline ? `, ${result.channelsWithoutBaseline} skipped with too few Shorts` : '') +
      (result.channelsBelowMinBaseline ? `, ${result.channelsBelowMinBaseline} under ${score.minBaseline} views a Short` : '') +
      `. ${result.units} units.`,
  );
  if (result.stoppedEarly) console.log(`  Stopped early: ${result.stoppedEarly}`);
  if (sounds) {
    const trending = trendingSounds(result.outliers, sounds).slice(0, 8);
    if (trending.length) {
      console.log('\n  Trending sounds (songs on 2+ outliers):');
      for (const t of trending) console.log(`  ${String(t.videos).padStart(3)}  ${t.song}  (${t.channels} channels, ${compact(t.views)} views)`);
    }
  }
  console.log(`  ${htmlPath}`);
  if (playbook) {
    console.log(`  ${join(outDir, `${niche}-${stamp}-playbook.md`)}\n\n  Formats breaking out:`);
    playbook.formats.forEach((f, i) => console.log(`  ${i + 1}. ${f.name} (${f.format}, fit: ${f.fit}, ${f.exampleVideoIds.length} examples)`));
  }
  if (args.open) execFile('open', [htmlPath]);
}
