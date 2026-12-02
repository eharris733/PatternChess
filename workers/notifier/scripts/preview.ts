// Render every email kind with sample data (src/preview/sample.ts) to files
// for review: <kind>.html / .txt / .json, plus <kind>.min.* without any
// feature payloads.
//   npm run email:preview -- <out-dir>
// (bundles this script with esbuild, then runs it with node). Set
// EVENTS_STATE=MA to use that state's live listing from events.patternchess.com
// in the weekly report. Board images are signed URLs (src/board/url.ts): they
// load only from a Worker with the same secret, so point EMAIL_URL at one and
// pass its ADMIN_SECRET (or LINK_SECRET), e.g. the local `wrangler dev` on
// :8791 with workers/notifier/.dev.vars; /admin/preview needs none of this.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EVENTS_SITE, regionEventsLoader, regionEventsUrl, regionName } from '../src/events';
import { boardSecret } from '../src/links';
import { buildLinks } from '../src/outbox';
import { SAMPLE_FULL, SAMPLE_MINIMAL } from '../src/preview/sample';
import { EMAIL_KINDS, renderEmail, type EmailData } from '../src/templates';

const outDir = process.argv[2] ?? 'email-previews';
mkdirSync(outDir, { recursive: true });

const full: EmailData = { ...SAMPLE_FULL };
const liveState = process.env.EVENTS_STATE?.toUpperCase();
if (liveState) {
  const region = `US-${liveState}`;
  const today = new Date().toISOString().slice(0, 10);
  const live = await regionEventsLoader(fetch)(region, today);
  if (live?.length && regionName(region)) {
    full.nearbyEvents = { stateName: regionName(region)!, items: live, seeAllUrl: regionEventsUrl(EVENTS_SITE, region) };
  } else console.warn(`events API unavailable or empty for ${region}; using sample listings`);
}

const bases = {
  app: 'https://patternchess.com',
  email: (process.env.EMAIL_URL ?? 'https://email.patternchess.com').replace(/\/$/, ''),
  boardSecret: boardSecret({ LINK_SECRET: process.env.LINK_SECRET, ADMIN_SECRET: process.env.ADMIN_SECRET }),
};
for (const kind of EMAIL_KINDS) {
  for (const [suffix, data] of [['', full], ['.min', SAMPLE_MINIMAL]] as const) {
    const e = renderEmail(kind, data, buildLinks(bases, kind, 'preview', kind === 'confirm' ? 'preview' : undefined));
    const name = `${kind}${suffix}`;
    writeFileSync(join(outDir, `${name}.html`), e.html);
    writeFileSync(join(outDir, `${name}.txt`), e.text);
    writeFileSync(join(outDir, `${name}.json`), JSON.stringify({ subject: e.subject, preheader: e.preheader, variant: e.variant }));
    console.log(`${name}: ${e.subject}${e.variant ? `  [${e.variant}]` : ''}`);
  }
}
