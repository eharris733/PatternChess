/**
 * Assisted chess.com win-back: chess.com has no messaging API, so this opens
 * each uncontacted chess.com lead's compose page in a real browser window with
 * the question already typed, and **you** read it, edit it if you like, and
 * press Send yourself. Back in the terminal, Enter marks the lead contacted
 * (`admin.markContacted`) and opens the next one.
 *
 * The script never clicks Send. Chess.com's rules forbid bots that post or
 * message, and its spam checks watch for the same text going to strangers, so
 * every message stays a human click. Keep the volume low (default --max 20).
 *
 *   npm run outreach:chesscom                 # production (patternchess.com)
 *   npm run outreach:chesscom -- --dry        # list leads + messages, no browser
 *   npm run outreach:chesscom -- --base http://localhost:5173 --max 5
 *
 * The browser keeps its own profile in the gitignored data/outreach-profile/:
 * the first run asks you to sign in to PatternChess (as an admin) and to
 * chess.com in that window; later runs stay signed in.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { chromium, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { outreachDraft } from '../../src/content/outreachTemplates.ts';
import type { OutreachFact } from '../../src/lib/outreachFacts.ts';

type Segment = 'demo_only' | 'connected_no_games' | 'synced_never_trained';
/** Segments whose leads can have a chess.com handle (signed_up_not_connected has none). */
const SEGMENTS: Segment[] = ['demo_only', 'connected_no_games', 'synced_never_trained'];

interface Lead {
  leadKey: string;
  platform: string | null;
  username: string | null;
  blunders: number | null;
  /** Server-side fact (accounts that never trained); demo leads get the plain wording here. */
  fact?: OutreachFact | null;
  contactedAt: string | null;
}

interface Item {
  lead: Lead & { username: string };
  segment: Segment;
  message: string;
  /** Message variant id (`outreachTemplates.ts`), stored with the send. */
  variant: string;
}

function parseArgs(argv: string[]) {
  const opts = { base: 'https://patternchess.com', max: 20, dry: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry') opts.dry = true;
    else if (a === '--base') opts.base = argv[++i].replace(/\/$/, '');
    else if (a === '--max') opts.max = Math.max(1, Number(argv[++i]) || 20);
    else if (a === '--help' || a === '-h') {
      console.log('Usage: npm run outreach:chesscom -- [--dry] [--base <url>] [--max <n>]');
      process.exit(0);
    } else throw new Error(`Unknown argument ${a}`);
  }
  return opts;
}

let rl: ReturnType<typeof createInterface> | null = null;
const ask = (q: string) => (rl ??= createInterface({ input: stdin, output: stdout })).question(q);

class NotSignedIn extends Error {}

async function rpc<T>(ctx: BrowserContext, base: string, name: string, args: Record<string, unknown>): Promise<T> {
  const res = await ctx.request.post(`${base}/api/rpc/${name}`, { data: args, failOnStatusCode: false });
  if (res.status() === 401 || res.status() === 403) throw new NotSignedIn();
  const body = (await res.json().catch(() => ({}))) as { data?: T; error?: { message?: string } };
  if (!res.ok() || body.error) throw new Error(`${name}: ${body.error?.message ?? res.status()}`);
  return body.data as T;
}

export async function loadItems(ctx: BrowserContext, base: string, max: number): Promise<Item[]> {
  const seen = new Set<string>();
  const items: Item[] = [];
  for (const segment of SEGMENTS) {
    const { rows = [] } = await rpc<{ rows?: Lead[] }>(ctx, base, 'admin.outreachLeads', { segment });
    for (const lead of rows) {
      if (lead.platform !== 'chesscom' || !lead.username || lead.contactedAt || seen.has(lead.leadKey)) continue;
      seen.add(lead.leadKey);
      const draft = outreachDraft(
        segment,
        { username: lead.username, blunders: lead.blunders, fact: lead.fact ?? null },
        lead.leadKey,
      );
      items.push({ lead: lead as Item['lead'], segment, message: draft.text, variant: draft.id });
    }
  }
  return items.slice(0, max);
}

/** Load leads, asking you to sign in to PatternChess in the window when the session is missing. */
async function loadItemsSignedIn(ctx: BrowserContext, page: Page, base: string, max: number): Promise<Item[]> {
  for (;;) {
    try {
      return await loadItems(ctx, base, max);
    } catch (e) {
      if (!(e instanceof NotSignedIn)) throw e;
      await page.goto(`${base}/login`);
      await ask('Sign in to PatternChess as an admin in the browser window, then press Enter here. ');
    }
  }
}

/** The compose page's message box: a textarea, a contenteditable editor, or one inside an iframe. */
export async function findMessageBox(page: Page): Promise<Locator | null> {
  const candidates: Locator[] = [
    page.locator('textarea[name*="message" i]'),
    page.locator('textarea[placeholder*="message" i]'),
    page.locator('[contenteditable="true"][aria-label*="message" i]'),
    page.locator('.ProseMirror[contenteditable="true"]'),
    page.frameLocator('iframe[id*="tiny" i], iframe.tox-edit-area__iframe').locator('body[contenteditable="true"]'),
    page.locator('[contenteditable="true"]'),
    page.locator('textarea'),
  ];
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    for (const c of candidates) {
      const first = c.first();
      if (await first.isVisible().catch(() => false)) return first;
    }
    await page.waitForTimeout(400);
  }
  return null;
}

async function copyToClipboard(page: Page, text: string): Promise<boolean> {
  try {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://www.chess.com' });
    await page.evaluate((t) => navigator.clipboard.writeText(t), text);
    return true;
  } catch {
    return false;
  }
}

async function openCompose(page: Page, username: string): Promise<void> {
  const url = `https://www.chess.com/messages/compose/${encodeURIComponent(username)}`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  while (/\/login/.test(new URL(page.url()).pathname)) {
    await ask('Sign in to chess.com in the browser window, then press Enter here. ');
    await page.goto(url, { waitUntil: 'domcontentloaded' });
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const profileDir = resolve('data/outreach-profile');
  mkdirSync(profileDir, { recursive: true });

  const launch = (channel?: string) =>
    chromium.launchPersistentContext(profileDir, { headless: false, channel, viewport: null });
  const ctx = await launch('chrome').catch(() => launch());
  const page = ctx.pages()[0] ?? (await ctx.newPage());

  try {
    const items = await loadItemsSignedIn(ctx, page, opts.base, opts.max);
    if (items.length === 0) {
      console.log('No uncontacted chess.com leads.');
      return;
    }
    console.log(`${items.length} chess.com lead(s) to message (max ${opts.max}).\n`);

    if (opts.dry) {
      for (const it of items) console.log(`${it.lead.username} [${it.segment}]\n  ${it.message}\n`);
      return;
    }

    let sent = 0;
    for (const [i, it] of items.entries()) {
      const who = it.lead.username;
      console.log(`\n[${i + 1}/${items.length}] ${who} (${it.segment})`);
      await openCompose(page, who);

      const box = await findMessageBox(page);
      if (box) {
        await box.click();
        await box.fill(it.message);
        console.log('Message typed in. Read it, edit if you like, and press Send in the browser.');
      } else {
        const copied = await copyToClipboard(page, it.message);
        console.log(
          copied
            ? "Couldn't find the message box, so the message is on your clipboard: paste it (Cmd+V) and press Send."
            : `Couldn't find the message box. Paste this and press Send:\n\n${it.message}\n`,
        );
      }

      const answer = (await ask('Enter = sent (mark contacted) · s = skip · q = quit: ')).trim().toLowerCase();
      if (answer === 'q') break;
      if (answer === 's') continue;
      try {
        await rpc(ctx, opts.base, 'admin.markContacted', {
          leadKey: it.lead.leadKey,
          segment: it.segment,
          note: 'chess.com (assisted)',
          variant: it.variant,
        });
        sent++;
        console.log(`Marked ${who} contacted.`);
      } catch (e) {
        console.error(`Sent, but marking ${who} contacted failed: ${(e as Error).message}. Mark it on /analytics.`);
      }
    }
    console.log(`\nDone: ${sent} marked contacted.`);
  } finally {
    rl?.close();
    await ctx.close();
  }
}

if (import.meta.main) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
