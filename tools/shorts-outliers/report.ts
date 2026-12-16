// Renders a run as a self-contained HTML page and a CSV.

import type { Outlier } from './score.ts';
import type { RunResult } from './run.ts';
import type { Playbook, VideoAnalysis } from './analyze.ts';
import { songOf, trendingSounds, type TrendingSound } from './sound.ts';

const quoted = (s: string) => `"${s.trim().replace(/^["“'‘]+|["”'’]+$/g, '')}"`;

export interface ReportExtras {
  analyses?: Map<string, VideoAnalysis>;
  playbook?: Playbook | null;
  /** Sound label per video id (sound.ts). */
  sounds?: Map<string, string | null>;
}

export interface ReportMeta {
  niche: string;
  generatedAt: Date;
  windowDays: number;
  minViews: number;
  minScore: number;
  minBaseline: number;
}

const shortUrl = (id: string) => `https://www.youtube.com/shorts/${id}`;
const channelUrl = (o: Outlier) =>
  o.channel.handle ? `https://www.youtube.com/${o.channel.handle}/shorts` : `https://www.youtube.com/channel/${o.channel.id}/shorts`;

export function compact(n: number): string {
  if (n >= 1e9) return `${trim(n / 1e9)}B`;
  if (n >= 1e6) return `${trim(n / 1e6)}M`;
  if (n >= 1e3) return `${trim(n / 1e3)}K`;
  return String(Math.round(n));
}
const trim = (x: number) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1).replace(/\.0$/, '') : x.toFixed(2).replace(/\.?0+$/, ''));

const age = (days: number) => (days < 1 ? `${Math.max(1, Math.round(days * 24))}h` : `${Math.round(days)}d`);
const pct = (x: number | null) => (x === null ? '–' : `${(x * 100).toFixed(1)}%`);

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function stealDetails(a: VideoAnalysis, niche: string, videoId: string): string {
  return `
        <details class="steal">
          <summary><span class="fmt">${esc(a.format)}</span> ${esc(a.formatName)}</summary>
          <p><b>Hook (${esc(a.hook.type)}):</b> ${esc(a.hook.firstSeconds)}</p>
          <p class="why">${esc(a.hook.whyItStops)}</p>
          <ol class="beats">${a.beats.map((b) => `<li><b>${esc(b.at)}</b> ${esc(b.what)}</li>`).join('')}</ol>
          <p><b>Recipe</b></p><pre>${esc(a.recipe)}</pre>
          <ul>${a.whyItWorked.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
          ${a.usesOthersFootage ? '<p class="warnline">Built from other creators\' clips: reuse the format only.</p>' : ''}
          <p><b>For you (${esc(a.adaptation.fit)}):</b> ${esc(a.adaptation.idea)}</p>
          <p><b>Your hook:</b> ${esc(quoted(a.adaptation.hook))}</p>
          <p class="why">${esc(a.adaptation.note)}</p>
          <p class="cmd">Full scripts: <code>npm run outliers -- --niche ${esc(niche)} --steal ${videoId}</code></p>
        </details>`;
}

function playbookSection(playbook: Playbook, byId: Map<string, Outlier>): string {
  const formats = playbook.formats
    .map((f, i) => {
      const examples = f.exampleVideoIds
        .map((id) => byId.get(id))
        .filter((o): o is Outlier => !!o)
        .slice(0, 6)
        .map(
          (o) =>
            `<a class="ex" href="${shortUrl(o.video.id)}" target="_blank" rel="noopener" title="${esc(o.video.title)}">${
              o.video.thumbnail ? `<img src="${esc(o.video.thumbnail)}" alt="" loading="lazy">` : ''
            }<span>${o.score.toFixed(0)}×</span></a>`,
        )
        .join('');
      return `
    <section class="pb">
      <h3>${i + 1}. ${esc(f.name)} <span class="fmt">${esc(f.format)}</span> <span class="fit fit-${esc(f.fit)}">fit: ${esc(f.fit)}</span></h3>
      <p>${esc(f.summary)}</p>
      <p><b>Why it works.</b> ${esc(f.whyItWorks)}</p>
      <pre>${esc(f.recipe)}</pre>
      <div class="cols">
        <div><b>Hooks</b><ul>${f.hookTemplates.map((h) => `<li>${esc(h)}</li>`).join('')}</ul><p><b>Production.</b> ${esc(f.production)}</p></div>
        <div><b>Your versions</b><ul>${f.ideas.map((x) => `<li><b>${esc(x.title)}</b>: ${esc(quoted(x.hook))} ${esc(x.outline)}</li>`).join('')}</ul></div>
      </div>
      <div class="examples">${examples}</div>
    </section>`;
    })
    .join('');
  const skip = playbook.skip.length
    ? `<section class="pb skip"><h3>Breaking out, but skip</h3><ul>${playbook.skip
        .map((s) => `<li><b>${esc(s.name)}</b>: ${esc(s.why)}</li>`)
        .join('')}</ul></section>`
    : '';
  return `<div class="playbook"><h2>Playbook: formats breaking out</h2>${formats}${skip}</div>`;
}

/** The songs more than one outlier used: the sounds to pick when posting. */
function soundsSection(list: TrendingSound[], sounds: Map<string, string | null>, total: number): string {
  const known = [...sounds.values()];
  const own = known.filter((s) => s !== null && !songOf(s)).length;
  const head = `<p>Sound found for ${known.length} of ${total} outliers. ${own} use their own audio (voice or uncredited music).</p>`;
  if (!list.length) return `<div class="playbook"><h2>Trending sounds</h2>${head}<p>No song is on more than one outlier yet.</p></div>`;
  const rows = list
    .map((t) => `<tr><td class="n">${t.videos}</td><td><b>${esc(t.song)}</b><br><span class="why">${t.channels} channel${t.channels === 1 ? '' : 's'} · ${compact(t.views)} views</span></td><td><div class="examples">${t.examples
      .slice(0, 6)
      .map((o) => `<a class="ex" href="${shortUrl(o.video.id)}" target="_blank" rel="noopener">${o.video.thumbnail ? `<img src="${esc(o.video.thumbnail)}" alt="" loading="lazy">` : ''}<span>${compact(o.video.views)}</span></a>`)
      .join('')}</div></td></tr>`)
    .join('');
  return `<div class="playbook"><h2>Trending sounds</h2>${head}<section class="pb"><table class="sounds"><tr><th>Outliers</th><th>Song</th><th>Examples</th></tr>${rows}</table></section></div>`;
}

export function renderHtml(result: RunResult, meta: ReportMeta, extras: ReportExtras = {}): string {
  const analyses = extras.analyses ?? new Map<string, VideoAnalysis>();
  const byId = new Map(result.outliers.map((o) => [o.video.id, o]));
  const formatCounts = new Map<string, number>();
  for (const a of analyses.values()) formatCounts.set(a.format, (formatCounts.get(a.format) ?? 0) + 1);
  const cards = result.outliers
    .map((o, i) => {
      const isNew = result.newIds.has(o.video.id);
      const a = analyses.get(o.video.id);
      const sound = extras.sounds?.get(o.video.id);
      return `
    <article class="card" data-format="${a ? esc(a.format) : 'untagged'}" data-score="${o.score}" data-views="${o.video.views}" data-vpd="${o.viewsPerDay}" data-age="${o.ageDays}" data-eng="${o.engagement ?? 0}">
      <a class="thumb" href="${shortUrl(o.video.id)}" target="_blank" rel="noopener">
        ${o.video.thumbnail ? `<img src="${esc(o.video.thumbnail)}" alt="" loading="lazy">` : ''}
        <span class="score">${o.score.toFixed(1)}×</span>
        ${isNew ? '<span class="tag new">New</span>' : ''}
        ${o.rising ? '<span class="tag rising">Rising</span>' : ''}
      </a>
      <div class="body">
        <div class="rank">#${i + 1}</div>
        <a class="title" href="${shortUrl(o.video.id)}" target="_blank" rel="noopener">${esc(o.video.title)}</a>
        <a class="channel" href="${channelUrl(o)}" target="_blank" rel="noopener">${esc(o.channel.title)}${
          o.channel.subscribers !== null ? ` · ${compact(o.channel.subscribers)} subs` : ''
        }</a>
        <dl>
          <div><dt>Views</dt><dd>${compact(o.video.views)}</dd></div>
          <div><dt>Usual</dt><dd>${compact(o.baseline.median)}</dd></div>
          <div><dt>Age</dt><dd>${age(o.ageDays)}</dd></div>
          <div><dt>Per day</dt><dd>${compact(o.viewsPerDay)}</dd></div>
          <div><dt>Engaged</dt><dd>${pct(o.engagement)}</dd></div>
          <div><dt>Length</dt><dd>${o.video.durationSec}s</dd></div>
        </dl>
        ${sound ? `<div class="sound${songOf(sound) ? ' song' : ''}">Sound: ${esc(sound)}</div>` : ''}
        ${o.moreFromChannel ? `<div class="more">+${o.moreFromChannel} more from this channel</div>` : ''}
        ${a ? stealDetails(a, meta.niche, o.video.id) : ''}
      </div>
    </article>`;
    })
    .join('');

  const summary = [
    `${result.outliers.length} outliers`,
    `${result.newIds.size} new`,
    `${result.channelsScored} channels scored`,
    result.channelsWithoutBaseline ? `${result.channelsWithoutBaseline} skipped (too few Shorts)` : null,
    result.channelsBelowMinBaseline ? `${result.channelsBelowMinBaseline} skipped (usual Short under ${compact(meta.minBaseline)} views)` : null,
    `${result.units} API units`,
  ]
    .filter(Boolean)
    .join(' · ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shorts outliers: ${esc(meta.niche)}</title>
<style>
  :root { --bg:#f6f4ef; --ink:#1d1b18; --muted:#5c5850; --line:#d9d4c8; --gold:#c9972e; --green:#2f7d4f; --blue:#2c5d8f; }
  * { box-sizing: border-box; }
  body { margin:0; font:15px/1.45 system-ui,-apple-system,sans-serif; background:var(--bg); color:var(--ink); }
  header { padding:28px 32px 8px; }
  h1 { margin:0 0 6px; font-size:26px; }
  .meta { color:var(--muted); font-size:14px; }
  .warn { margin-top:10px; padding:8px 12px; border:1px solid var(--gold); background:#fff7e3; display:inline-block; }
  main { display:grid; grid-template-columns:repeat(auto-fill,minmax(230px,1fr)); gap:20px; padding:20px 32px 48px; }
  .card[hidden] { display:none; }
  .card { background:#fff; border:1px solid var(--line); border-radius:10px; overflow:hidden; display:flex; flex-direction:column; }
  .thumb { position:relative; display:block; aspect-ratio:9/16; background:#222; }
  .thumb img { width:100%; height:100%; object-fit:cover; display:block; }
  .score { position:absolute; left:10px; bottom:10px; background:var(--ink); color:#fff; font:700 20px/1 ui-monospace,monospace; padding:6px 9px; border-radius:6px; }
  .tag { position:absolute; top:10px; font:600 12px/1 system-ui; padding:5px 8px; border-radius:99px; color:#fff; }
  .tag.new { left:10px; background:var(--green); }
  .tag.rising { right:10px; background:var(--blue); }
  .body { padding:12px 14px 14px; display:flex; flex-direction:column; gap:4px; }
  .rank { font:600 12px ui-monospace,monospace; color:var(--muted); }
  .title { color:var(--ink); font-weight:600; text-decoration:none; }
  .title:hover, .channel:hover { text-decoration:underline; }
  .channel { color:var(--muted); font-size:13px; text-decoration:none; }
  dl { display:grid; grid-template-columns:repeat(3,1fr); gap:6px 8px; margin:8px 0 0; }
  dt { font-size:11px; color:var(--muted); }
  dd { margin:0; font:600 14px ui-monospace,monospace; }
  .more { margin-top:6px; font-size:12px; color:var(--muted); }
  .controls { margin-top:14px; font-size:14px; }
  .controls select { font:inherit; padding:4px 6px; }
  .empty { padding:32px; }
  .fmt { display:inline-block; font:600 11px/1 ui-monospace,monospace; text-transform:lowercase; background:#efe7d3; color:var(--ink); padding:4px 6px; border-radius:4px; vertical-align:middle; }
  .steal { margin-top:10px; border-top:1px solid var(--line); padding-top:8px; font-size:13px; }
  .steal summary { cursor:pointer; font-weight:600; }
  .steal[open] { grid-column: 1 / -1; }
  .steal p, .steal ul, .steal ol { margin:6px 0; }
  .steal ol, .steal ul { padding-left:18px; }
  pre { white-space:pre-wrap; background:#f3efe6; border:1px solid var(--line); padding:8px; border-radius:6px; font:12.5px/1.45 ui-monospace,monospace; margin:6px 0; }
  .why { color:var(--muted); }
  .warnline { color:#8a5a00; }
  .cmd { font-size:12px; color:var(--muted); }
  .card:has(.steal[open]) { grid-column: span 2; }
  .filters { margin-top:10px; display:flex; flex-wrap:wrap; gap:6px; }
  .filters button { font:600 12px ui-monospace,monospace; border:1px solid var(--line); background:#fff; padding:5px 9px; border-radius:99px; cursor:pointer; }
  .filters button.on { background:var(--ink); color:#fff; border-color:var(--ink); }
  .sound { font-size:12px; color:var(--muted); margin-top:6px; }
  .sound.song { color:var(--ink); font-weight:600; }
  .sounds td, .sounds th { text-align:left; padding:4px 12px 4px 0; vertical-align:top; }
  .sounds .n { font:600 13px ui-monospace,monospace; }
  .playbook { padding:8px 32px 4px; }
  .playbook h2 { font-size:20px; margin:12px 0; }
  .pb { background:#fff; border:1px solid var(--line); border-radius:10px; padding:16px 18px; margin-bottom:14px; max-width:1100px; }
  .pb h3 { margin:0 0 8px; font-size:17px; }
  .pb p { margin:6px 0; }
  .pb .cols { display:grid; grid-template-columns:1fr 1.4fr; gap:20px; }
  .pb ul { padding-left:18px; margin:6px 0; }
  .pb li { margin:3px 0; }
  .fit { font:600 11px ui-monospace,monospace; padding:3px 6px; border-radius:4px; vertical-align:middle; }
  .fit-great { background:#dcefe2; color:var(--green); } .fit-ok { background:#efe7d3; } .fit-poor { background:#f3dcdc; color:#8f2c2c; }
  .examples { display:flex; gap:8px; margin-top:10px; flex-wrap:wrap; }
  .ex { position:relative; width:72px; aspect-ratio:9/16; background:#222; border-radius:6px; overflow:hidden; display:block; }
  .ex img { width:100%; height:100%; object-fit:cover; }
  .ex span { position:absolute; left:4px; bottom:4px; background:var(--ink); color:#fff; font:600 10px ui-monospace,monospace; padding:2px 4px; border-radius:3px; }
  @media (max-width: 700px) { .pb .cols { grid-template-columns:1fr; } .card:has(.steal[open]) { grid-column: auto; } }
</style>
</head>
<body>
<header>
  <h1>Shorts outliers: ${esc(meta.niche)}</h1>
  <div class="meta">${esc(summary)}<br>
  Shorts from the last ${meta.windowDays} days with ≥ ${compact(meta.minViews)} views and ≥ ${meta.minScore}× what their channel's Shorts were getting at the time.
  Generated ${esc(meta.generatedAt.toLocaleString())}.</div>
  ${result.stoppedEarly ? `<div class="warn">Stopped early: ${esc(result.stoppedEarly)}</div>` : ''}
  <div class="controls"><label>Sort by <select id="sort">
    <option value="score">Outlier score</option>
    <option value="views">Views</option>
    <option value="vpd">Views per day</option>
    <option value="age">Newest</option>
    <option value="eng">Engagement</option>
  </select></label></div>
  ${formatCounts.size ? `<div class="filters"><button class="on" data-f="all">all</button>${[...formatCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([f, n]) => `<button data-f="${esc(f)}">${esc(f)} ${n}</button>`)
    .join('')}<button data-f="untagged">untagged</button></div>` : ''}
</header>
${extras.sounds ? soundsSection(trendingSounds(result.outliers, extras.sounds), extras.sounds, result.outliers.length) : ''}
${extras.playbook ? playbookSection(extras.playbook, byId) : ''}
${result.outliers.length ? `<main>${cards}</main>` : '<p class="empty">No outliers this run. Try a lower --min-score or --min-views, or more queries.</p>'}
<script>
  document.getElementById('sort').addEventListener('change', (e) => {
    const key = e.target.value;
    const main = document.querySelector('main');
    if (!main) return;
    const cards = [...main.children];
    cards.sort((a, b) => key === 'age' ? a.dataset.age - b.dataset.age : b.dataset[key] - a.dataset[key]);
    for (const c of cards) main.append(c);
  });
  for (const b of document.querySelectorAll('.filters button')) {
    b.addEventListener('click', () => {
      for (const x of document.querySelectorAll('.filters button')) x.classList.toggle('on', x === b);
      for (const c of document.querySelectorAll('.card')) c.hidden = b.dataset.f !== 'all' && c.dataset.format !== b.dataset.f;
    });
  }
</script>
</body>
</html>
`;
}

export function renderCsv(result: RunResult, sounds?: Map<string, string | null>): string {
  const header = [
    'rank', 'score', 'views', 'channel_median', 'age_days', 'views_per_day', 'engagement',
    'duration_sec', 'new', 'title', 'channel', 'subscribers', 'url', 'published_at', 'sound',
  ];
  const rows = result.outliers.map((o, i) => [
    i + 1,
    o.score.toFixed(2),
    o.video.views,
    Math.round(o.baseline.median),
    o.ageDays.toFixed(1),
    Math.round(o.viewsPerDay),
    o.engagement === null ? '' : o.engagement.toFixed(4),
    o.video.durationSec,
    result.newIds.has(o.video.id) ? 'yes' : '',
    o.video.title,
    o.channel.title,
    o.channel.subscribers ?? '',
    shortUrl(o.video.id),
    o.video.publishedAt,
    sounds?.get(o.video.id) ?? '',
  ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

function csvCell(v: string | number): string {
  let s = String(v);
  if (/^[=+\-@]/.test(s)) s = `'${s}`; // keep spreadsheets from running it as a formula
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function renderTerminal(result: RunResult, top: number): string {
  return result.outliers
    .slice(0, top)
    .map((o, i) => {
      const flags = [result.newIds.has(o.video.id) ? 'NEW' : '', o.rising ? 'rising' : ''].filter(Boolean).join(' ');
      return `${String(i + 1).padStart(3)}. ${o.score.toFixed(1).padStart(6)}×  ${compact(o.video.views).padStart(6)} views  ${age(
        o.ageDays,
      ).padStart(4)}  ${o.channel.title.slice(0, 22).padEnd(22)}  ${o.video.title.slice(0, 60)}${flags ? `  [${flags}]` : ''}\n       ${shortUrl(o.video.id)}`;
    })
    .join('\n');
}
