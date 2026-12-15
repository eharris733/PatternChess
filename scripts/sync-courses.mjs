// Personalised YouTube courses (/courses).
//
//   content/courses/catalog.json         public catalog: every course, its topic,
//                                         creator, permission, days 1-2 in full and
//                                         the titles of the later days (committed)
//   content/supporter/courses/<slug>.json days 3+ (youtubeId/start/end/takeaway/lesson),
//                                         gitignored: this repo is public
//   src/generated/courses-catalog.json   what the app bundles (committed)
//   KV patternchess-content              `course-day:<slug>:<n>` → JSON day content
//                                         (with its built lesson as `lessonStudy`),
//                                         served by the courses.dayContent RPC:
//                                         days 3+ to supporters only, every day
//                                         to the iOS app (the web bundles 1-2)
//
//   npm run courses:sync                 write the JSON and upload every day to KV
//   npm run courses:sync -- --dry        write the JSON only
//   npm run courses:sync -- --local      write the JSON and fill the local KV
//                                         (.wrangler/state or $STATE, for scripts/dev-api.sh)
//
// Run by hand, never in `build`. Every course is synced whatever its
// permission status; the app shows only `granted` courses in production
// builds (pending ones in dev and on the preview environment).

import { readFileSync, readdirSync, writeFileSync, existsSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const KV_NAMESPACE_ID = 'd4683ee908184d24a880ed39b4ebedaf';
const KEY_PREFIX = 'course-day:';
const PHASES = ['opening', 'middlegame', 'endgame'];
const PERMISSION_STATUSES = ['granted', 'pending', 'declined'];

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const catalogPath = join(root, 'content', 'courses', 'catalog.json');
const supporterDir = join(root, 'content', 'supporter', 'courses');
const out = join(root, 'src', 'generated', 'courses-catalog.json');
const dry = process.argv.includes('--dry');
const local = process.argv.includes('--local');

// Label sources stay in TS; read their keys from the source text.
function keysOf(file, constName) {
  const text = readFileSync(join(root, file), 'utf8');
  const m = new RegExp(`${constName}[^=]*=\\s*([\\[{][\\s\\S]*?[\\]}]);`).exec(text);
  if (!m) throw new Error(`${constName} not found in ${file}`);
  return new Set([...m[1].matchAll(/^\s*'?([A-Za-z-]+)'?\s*[:,]/gm)].map((x) => x[1]));
}
const MOTIFS = keysOf('src/chess/motifs.ts', 'export const MOTIF_LABEL');
const ENDGAME_TYPES = keysOf('src/chess/endgameType.ts', 'export const ENDGAME_TYPE_LABEL');
const FAMILIES = new Set(
  Object.values(JSON.parse(readFileSync(join(root, 'src', 'generated', 'openingBook.json'), 'utf8')).entries).map((v) => {
    const name = String(v).split('|')[1] ?? '';
    return (name.split(':')[0] ?? name).trim();
  }),
);

const catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
const freeDays = Number(catalog.freeDays);
if (!Number.isInteger(freeDays) || freeDays < 0) throw new Error('catalog.freeDays must be a whole number');

const fail = (slug, msg) => {
  throw new Error(`${slug}: ${msg}`);
};

/** Built lesson JSON for a free day (bundled) or a supporter day (KV only, never in the repo). */
const lessonFile = (lesson, supporter) =>
  supporter
    ? join(root, 'content', 'supporter', 'courses', 'built', `${lesson}.json`)
    : join(root, 'src', 'generated', 'course-lessons', `${lesson}.json`);

function checkSegment(slug, n, d, supporter = false) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(String(d.youtubeId ?? ''))) fail(slug, `day ${n} needs an 11-character youtubeId`);
  for (const k of ['start', 'end']) {
    if (d[k] != null && !(Number.isInteger(d[k]) && d[k] >= 0)) fail(slug, `day ${n} ${k} must be whole seconds`);
  }
  if (d.start != null && d.end != null && d.end <= d.start) fail(slug, `day ${n} ends before it starts`);
  if (!String(d.takeaway ?? '').trim()) fail(slug, `day ${n} needs a takeaway`);
  if (d.lesson != null) {
    // The interactive lesson: an annotated PGN built by `npm run learn:sync`
    // (an unlisted content/learn/catalog.json entry, permission kind `course`)
    // into src/generated/course-lessons/.
    if (!/^[a-z0-9-]{1,80}$/.test(String(d.lesson))) fail(slug, `day ${n} lesson must be a slug`);
    if (!existsSync(lessonFile(d.lesson, supporter))) {
      fail(
        slug,
        `day ${n} lesson "${d.lesson}" is not built: add it to content/learn/catalog.json (unlisted${supporter ? ', supporterOnly' : ''}) and run npm run learn:sync`,
      );
    }
  }
  return {
    youtubeId: d.youtubeId,
    ...(d.start != null ? { start: d.start } : {}),
    ...(d.end != null ? { end: d.end } : {}),
    takeaway: String(d.takeaway).trim(),
    ...(d.lesson != null ? { lesson: String(d.lesson) } : {}),
    // A supporter day carries its lesson in KV: the public bundle never has it.
    ...(d.lesson != null && supporter ? { lessonStudy: JSON.parse(readFileSync(lessonFile(d.lesson, true), 'utf8')) } : {}),
  };
}

const seen = new Set();
const kvEntries = [];
const courses = catalog.courses.map((c) => {
  const slug = String(c.slug ?? '');
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) fail(slug || '(no slug)', 'slug must be a-z, 0-9, -');
  if (seen.has(slug)) fail(slug, 'duplicate slug');
  seen.add(slug);
  for (const k of ['title', 'summary']) if (!String(c[k] ?? '').trim()) fail(slug, `missing ${k}`);
  if (!c.creator?.name || !/^https:\/\/(www\.)?youtube\.com\//.test(c.creator?.channelUrl ?? '')) {
    fail(slug, 'creator needs a name and a youtube.com channelUrl');
  }
  if (!PERMISSION_STATUSES.includes(c.permission?.status)) fail(slug, `permission.status must be ${PERMISSION_STATUSES.join(' | ')}`);

  const t = c.topic ?? {};
  if (!Array.isArray(t.keys) || t.keys.length === 0) fail(slug, 'topic.keys must be a non-empty array');
  const known = { opening: FAMILIES, motif: MOTIFS, phase: new Set(PHASES) }[t.type];
  if (!known) fail(slug, `topic.type must be opening | motif | phase`);
  for (const k of t.keys) if (!known.has(k)) fail(slug, `unknown ${t.type} key "${k}"`);
  if (t.color != null && t.color !== 'white' && t.color !== 'black') fail(slug, 'topic.color must be white | black');
  if (t.endgameType != null && !ENDGAME_TYPES.has(t.endgameType)) fail(slug, `unknown endgameType "${t.endgameType}"`);

  // The video the course is cut from, with its public view count as printed
  // ("2.7 million"): a claim about the creator's video, so it needs the date read.
  const v = c.video;
  if (v != null) {
    if (!String(v.title ?? '').trim()) fail(slug, 'video needs a title');
    if (v.views != null && !/^\d+(\.\d)?( (thousand|million|billion)|[KMB])$/.test(String(v.views))) {
      fail(slug, 'video.views must read like "2.7 million" or "850K"');
    }
    if (v.views != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(v.viewsAsOf ?? ''))) fail(slug, 'video.views needs viewsAsOf (YYYY-MM-DD)');
  }

  const supporterFile = join(supporterDir, `${slug}.json`);
  const locked = existsSync(supporterFile) ? JSON.parse(readFileSync(supporterFile, 'utf8')).days ?? {} : null;
  if (!Array.isArray(c.days) || c.days.length === 0) fail(slug, 'needs days');

  const days = c.days.map((d, i) => {
    const n = i + 1;
    if (!String(d.title ?? '').trim()) fail(slug, `day ${n} needs a title`);
    if (n <= freeDays) {
      const seg = checkSegment(slug, n, d);
      // The iOS app has no bundle of the free lessons: it reads every day
      // through courses.dayContent, so free days go to KV too (with their
      // public lesson). The web keeps reading free days from the bundle.
      const study = seg.lesson ? { lessonStudy: JSON.parse(readFileSync(lessonFile(seg.lesson, false), 'utf8')) } : {};
      kvEntries.push({ key: `${KEY_PREFIX}${slug}:${n}`, value: JSON.stringify({ ...seg, ...study }) });
      return { day: n, title: d.title.trim(), ...seg };
    }
    if (d.youtubeId || d.takeaway) fail(slug, `day ${n} is supporter-only: move its video and takeaway to content/supporter/courses/${slug}.json`);
    if (!locked) fail(slug, `content/supporter/courses/${slug}.json is missing (gitignored; restore it first)`);
    if (!locked[String(n)]) fail(slug, `content/supporter/courses/${slug}.json has no day ${n}`);
    kvEntries.push({ key: `${KEY_PREFIX}${slug}:${n}`, value: JSON.stringify(checkSegment(slug, n, locked[String(n)], true)) });
    return { day: n, title: d.title.trim(), locked: true };
  });
  if (locked) {
    for (const n of Object.keys(locked)) {
      if (Number(n) <= freeDays || Number(n) > days.length) fail(slug, `content/supporter/courses/${slug}.json has an extra day ${n}`);
    }
  }

  return {
    slug,
    title: c.title.trim(),
    summary: c.summary.trim(),
    topic: {
      type: t.type,
      keys: t.keys,
      ...(t.color ? { color: t.color } : {}),
      ...(t.endgameType ? { endgameType: t.endgameType } : {}),
    },
    creator: { name: c.creator.name, channelUrl: c.creator.channelUrl },
    ...(v != null
      ? { video: { title: String(v.title).trim(), ...(v.views != null ? { views: String(v.views), viewsAsOf: v.viewsAsOf } : {}) } }
      : {}),
    permission: { status: c.permission.status, date: c.permission.date ?? null },
    // Listed only when every day has an interactive lesson (visibleCourses):
    // nobody lands on a video-only day.
    interactive: c.days.every((d, i) => (i + 1 <= freeDays ? d.lesson != null : locked?.[String(i + 1)]?.lesson != null)),
    days,
  };
});

// Supporter files for courses no longer in the catalog are a mistake worth flagging.
if (existsSync(supporterDir)) {
  for (const f of readdirSync(supporterDir).filter((n) => n.endsWith('.json'))) {
    if (!seen.has(f.replace(/\.json$/, ''))) console.warn(`  warning: ${f} has no catalog entry`);
  }
}

writeFileSync(out, JSON.stringify({ freeDays, courses }, null, 2) + '\n');
const granted = courses.filter((c) => c.permission.status === 'granted').length;
const interactive = courses.filter((c) => c.interactive).map((c) => c.slug);
console.log(`wrote ${courses.length} course(s) (${granted} granted, ${interactive.length} interactive) to src/generated/courses-catalog.json`);
const videoOnly = courses.filter((c) => !c.interactive).map((c) => c.slug);
if (videoOnly.length > 0) console.log(`  hidden until every day has a lesson: ${videoOnly.join(', ')}`);
if (dry) process.exit(0);

const wrangler = (...args) =>
  execFileSync(
    'npx',
    ['wrangler', 'kv', ...args, '--namespace-id', KV_NAMESPACE_ID, ...(local ? ['--local', '--persist-to', process.env.STATE ?? '.wrangler/state'] : ['--remote'])],
    { cwd: root, encoding: 'utf8' },
  );

const tmp = mkdtempSync(join(tmpdir(), 'pc-courses-'));
if (kvEntries.length > 0) {
  writeFileSync(join(tmp, 'put.json'), JSON.stringify(kvEntries));
  wrangler('bulk', 'put', join(tmp, 'put.json'));
}
const listed = JSON.parse(wrangler('key', 'list', '--prefix', KEY_PREFIX));
const keep = new Set(kvEntries.map((e) => e.key));
const stale = listed.map((k) => k.name).filter((name) => !keep.has(name));
if (stale.length > 0) {
  writeFileSync(join(tmp, 'delete.json'), JSON.stringify(stale));
  wrangler('bulk', 'delete', join(tmp, 'delete.json'), '--force');
}
console.log(`synced ${kvEntries.length} course day(s) to ${local ? 'local' : 'remote'} KV; removed ${stale.length} stale key(s)`);
