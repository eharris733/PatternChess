/**
 * The two Baron launch-day jobs, run against the production D1 (shared with
 * the preview): founder seats for every current Baron (live Stripe mode) and
 * the one-time gold back-pay for every account, so veterans are on Richest.
 *
 *   npx tsx scripts/baron-launch.ts           # dry run: writes nothing
 *   npx tsx scripts/baron-launch.ts --write   # pays and seats, once
 *
 * Run --write only after the Baron code is live on production: back-pay is
 * paid once per account from lifetime solves, so gold trained on a build
 * without gold (before launch) would never be paid. Both jobs are idempotent.
 * Needs CLOUDFLARE_ACCOUNT_ID (from .env.local) and wrangler's OAuth login.
 */
import { getPlatformProxy } from 'wrangler';
import { backfillFounderSeats } from '../functions/_shared/baronOffers';
import { handlers } from '../functions/_shared/rpc/gold';

const write = process.argv.includes('--write');
const proxy = await getPlatformProxy<{ DB: D1Database }>({
  configPath: new URL('./baron-launch.wrangler.jsonc', import.meta.url).pathname,
});
const db = proxy.env.DB;

const seats = await backfillFounderSeats(db, { live: true, dryRun: !write });
console.log(`${write ? 'Seated' : 'Would seat'} ${seats.given.length} Barons; ${seats.left} seats left, ${seats.unseated} without one.`);
for (const g of seats.given) console.log(`  seat ${g.seat}: ${g.source} since ${g.since.slice(0, 10)} (${g.userId})`);

const backfill = handlers['admin.goldBackfill'].handler;
let after = '';
let accounts = 0;
let gold = 0;
for (;;) {
  const res = (await backfill({ db, env: {}, user: { id: 'baron-launch', email: null } } as never, { dryRun: !write, after })) as {
    players: Array<{ gold: number }>;
    gold: number;
    next: string | null;
  };
  accounts += res.players.length;
  gold += res.gold;
  if (!res.next) break;
  after = res.next;
}
console.log(`${write ? 'Paid' : 'Would pay'} ${gold.toLocaleString('en-US')} gold across ${accounts} accounts.`);
await proxy.dispose();
