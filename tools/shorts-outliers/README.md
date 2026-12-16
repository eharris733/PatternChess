# Shorts outlier finder

Finds YouTube Shorts in a niche that got far more views than their channel
usually gets, and ranks them. Uses the free YouTube Data API v3. It's
self-contained (no imports from the app, no npm dependencies; Node 22.6+), so
the folder can move to its own repo as is.

**The score** is a Short's views divided by what that channel's Shorts were
getting at the time: the median of its 20 nearest Shorts in posting order
that are at least 7 days old. "20×" means the idea beat the channel's form
twenty times over, so it's worth studying whatever the channel's size. A
lifetime median doesn't work: Shorts channels grow in steps, so against old
2K-view Shorts every recent 35K Short looked like an outlier.

- A Short needs 6 mature neighbours to be scored.
- Channels whose usual Short gets under 1K views are skipped (`--min-baseline`),
  so one lucky hit on a dead channel can't top the list.
- Each channel shows its best 3 (`--max-per-channel`); the card says how many
  more it had, which flags a channel on a hot streak.
- "Rising" marks Shorts under 7 days old, whose score is still climbing.
- Expect scores in the hundreds at the top: Shorts views are that skewed.

## API key

1. In [Google Cloud console](https://console.cloud.google.com/), create a
   project (or reuse one) and enable **YouTube Data API v3**.
2. APIs & Services → Credentials → Create credentials → **API key**. Restrict
   it to the YouTube Data API v3.
3. Put `YOUTUBE_API_KEY=…` in `.env.local` or in `data/shorts-outliers/.env`
   (both gitignored).

The free quota is 10,000 units a day. Search costs 100 units per query; every
other call costs 1 unit per 50 channels or videos. A first run of a niche with
7 queries and ~200 channels costs about 1,200 units. Reruns within 7 days skip
search and cost a few hundred units.

## Use

```sh
npm run outliers -- --init              # data/shorts-outliers/niches.json from the example
npm run outliers -- --niche chess --open
npm run outliers -- --all
npm run outliers -- --niche chess --days 14 --min-score 5
npm run outliers -- --niche chess --discover   # run search again now
```

Each run writes `data/shorts-outliers/out/<niche>-<date>.html` (thumbnail grid)
and a `.csv` next to it, and prints the top 15. Shorts this niche hasn't
reported before are tagged **New**.

## From outlier to your own video

```sh
npm run outliers -- --niche chess --tag            # top 40 → formats + playbook
npm run outliers -- --niche chess --steal <url>    # one video → recipe + 3 scripts
```

**`--tag`** downloads a small copy of each top outlier with yt-dlp, cuts a
contact sheet of 10 frames (0s, 1s and 2.5s for the hook, the rest spread to
the end), deletes the video, and grabs its original-language auto captions.
Claude then breaks each one down: format, hook, beats with timing, production,
why it worked, a recipe with `[SLOTS]`, and one idea for you. A second pass
merges them into a **playbook**: the formats breaking out in the niche,
strongest first, each with a recipe, hook templates and 3 ideas for your
channel, plus the ones to skip. The report gains a playbook section, format
filters and a "Steal this format" panel on each card, and the playbook is also
written as Markdown (`out/<niche>-<date>-playbook.md`).

**`--steal <url>`** works on any Short, not only outliers from a run: it scores
the video against its channel, then writes the breakdown and ready-to-shoot
scripts (hook, beats with what's on screen and what the voiceover says, caption,
what to make) to `out/steal-<id>.md`.

Both write for the niche's **`creator`** brief: who you are, what you can
produce and what material you have. The better the brief, the more usable the
ideas. Ideas copy structure only; Claude is told never to reuse the original's
footage, voice, characters or script, and flags videos built from other
creators' clips.

Claude runs through the Claude Code CLI (`claude -p`, your subscription), with
`--model sonnet` by default. Breakdowns are cached per video in
`data/shorts-outliers/analysis/` and redone only when the brief changes; frames
and captions are cached in `data/shorts-outliers/media/`. A tag run of 40 takes
about 10 minutes the first time.

Scripts in a chess niche contain move sequences. Check them on a board before
filming; the model is usually right about famous traps, not always.

## Adding a niche (for a friend)

Add an entry to `niches.json`:

- `queries`: 4–8 phrases a viewer would search ("easy dinner recipe"). Search
  only finds channels; the scores come from each channel's own Shorts.
- `channels`: `@handles` to always track (the big names in the niche).
- `exclude`: channels search keeps finding that aren't really in the niche.
- `match`: a case-insensitive regex a Short's title, description or tags must
  match (`barber|haircut|fade`). Use it when search finds general entertainment
  channels that posted one video in the niche.
- `minViews` and `minScore` per niche (bigger niches want a higher `minViews`).
- `creator`: who `--tag` and `--steal` write ideas for, in a few sentences: the
  channel, what it can film or render, what material it has, the goal.

Channels found by search are kept in `data/shorts-outliers/state/<niche>.json`,
so the pool grows from run to run.

## How Shorts are found

Every channel has a Shorts-only uploads playlist: `UUSH` followed by the
channel id without its `UC` prefix. Reading it costs 1 unit per 50 Shorts.
Google doesn't document this playlist. If it ever stops resolving, the client
falls back to the regular uploads playlist and keeps videos of 3 minutes or
less.

## Tests

```sh
node --test tools/shorts-outliers/outliers.test.ts
```
