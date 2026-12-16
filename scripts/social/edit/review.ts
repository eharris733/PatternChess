// A local review page for the planned edits: each preview (with its sound, never
// uploaded), the date, the sound and why, and the three reminder texts exactly as
// Buffer will get them. Writes marketing/social/out/edit/review.html.
//   node scripts/social/edit/review.ts [--open]
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLIPS, onScreen } from './formats.ts';
import { PLATFORMS, reminderText, youtubeTitle } from './posts.ts';
import { dueAtFor } from './schedule.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '../../../marketing/social/out/edit');
const plan = JSON.parse(readFileSync(join(HERE, 'schedule.json'), 'utf8')) as Record<string, string>;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// what is still to come, then clips nobody has approved yet, on the days after the plan
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const planned = Object.entries(plan).sort(([a], [b]) => a.localeCompare(b));
const next = new Date(`${planned[planned.length - 1][0]}T12:00:00Z`);
const proposed = CLIPS.filter((c) => c.id !== 'e1-stafford' && !Object.values(plan).includes(c.id)).map((c) => {
  next.setUTCDate(next.getUTCDate() + 1);
  return [next.toISOString().slice(0, 10), c.id] as [string, string];
});
const rows = [...proposed.map((x) => [...x, true] as const), ...planned.filter(([d]) => d > today).map((x) => [...x, false] as const)];

const cards = rows
  .map(([date, id, isNew]) => {
    const e = CLIPS.find((x) => x.id === id)!;
    const day = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
    const texts = PLATFORMS.map(
      (p) => `<details${p === 'instagram' ? ' open' : ''}><summary>${p}${p === 'youtube' ? ` · title: ${esc(youtubeTitle(e))}` : ''}</summary><pre>${esc(reminderText(e, p))}</pre></details>`,
    ).join('');
    return `<section><video src="${id}-preview.mp4" controls playsinline preload="metadata"></video>
<div class="meta"><h2>${isNew ? '<span class="new">NEW: needs your OK</span> ' : ''}${esc(day)} · 7:30 pm</h2><p class="id">${id}</p>
<p><b>Sound:</b> ${esc(e.sound.name)}<br><b>Why:</b> ${esc(e.sound.proof)} (<a href="https://www.youtube.com/shorts/${e.sound.ref}" target="_blank">reference</a>)</p>
<p><b>Hook:</b> ${esc(e.post.hook)}<br><b>On screen:</b> ${esc(onScreen(e))}</p>
<p class="due">Reminder at ${dueAtFor(date)}</p>${texts}</div></section>`;
  })
  .join('\n');

const html = `<!doctype html><meta charset="utf-8"><title>Edits to review</title>
<style>body{font:15px/1.45 -apple-system,system-ui,sans-serif;background:#111;color:#eee;margin:24px;max-width:1100px}
h1{font-size:22px}section{display:flex;gap:24px;padding:20px 0;border-top:1px solid #333}
video{width:300px;height:533px;background:#000;border-radius:10px;flex:none}.meta{flex:1;min-width:0}
h2{margin:0 0 2px;font-size:18px}.id{color:#C49B2A;margin:0 0 10px;font-family:ui-monospace,monospace}
pre{white-space:pre-wrap;background:#1c1c1c;padding:10px;border-radius:8px;font-size:13px}

.new{background:#C49B2A;color:#111;border-radius:6px;padding:2px 8px;font-size:13px}summary{cursor:pointer;margin:6px 0;font-weight:600}a{color:#7FD8C4}.due{color:#aaa;font-size:13px}</style>
<h1>Videos to review: new ones first, then the approved ones still to come</h1>
<p>Previews play with each sound for review only (the uploaded files are silent). Reminders go to Instagram, TikTok and YouTube at 7:30 pm.</p>
${cards}`;
const file = join(OUT, 'review.html');
writeFileSync(file, html);
console.log(file);
if (process.argv.includes('--open')) execFileSync('open', [file]);
