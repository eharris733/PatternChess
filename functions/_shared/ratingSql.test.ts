import { beforeEach, describe, expect, it } from 'vitest';
import { openTestD1, type TestD1 } from './rpc/testD1';
import { ELO_GAINED_SQL, estimatedSecondsSql, ratingPoolSql } from './ratingSql';
import { estimatedSeconds, ratingPool, seriesChange } from '../../src/lib/ratingPool';

/** Every time control in production games (2026-12-30), rated or not, plus odd ones. */
const TIME_CONTROLS = [
  // chess.com
  '1/1209600', '1/259200', '1/432000', '1/604800', '1/86400', '10+0.1', '120', '120+1', '1200', '180', '180+1', '180+2',
  '180+3', '1800', '1810', '20+1', '260+2', '30', '300', '300+1', '300+2', '300+3', '300+5', '3600', '3600+60', '60',
  '60+1', '60+10', '600', '600+10', '600+2', '600+5', '600+6', '7200', '900', '900+10', '900+3',
  // lichess
  '-', '0+1', '0+12', '0+15', '0+180', '0+2', '0+20', '0+3', '0+4', '0+5', '0+6', '0+8', '1 day per move', '1020+3',
  '1080+11', '10800+0', '1140+19', '120+0', '120+2', '120+3', '120+5', '120+6', '1200+0', '1200+1', '1200+10',
  '1200+15', '1200+19', '1200+20', '1200+3', '1200+5', '1200+6', '1200+60', '1200+7', '1200+8', '15+0', '15+1', '15+4',
  '15+5', '15+60', '1500+0', '1500+1', '1500+10', '1500+15', '1500+20', '1500+25', '1500+5', '180+0', '180+35',
  '180+4', '180+5', '180+7', '1800+0', '1800+10', '1800+15', '1800+18', '1800+180', '1800+20', '1800+25', '1800+30',
  '1800+5', '2100+10', '2100+20', '240+0', '240+10', '240+5', '2400+20', '2700+10', '2700+30', '2700+45', '30+0',
  '30+1', '30+11', '30+3', '30+4', '30+6', '300+0', '300+10', '300+20', '300+4', '300+6', '300+7', '300+8', '360+0',
  '360+2', '360+3', '360+4', '360+6', '360+8', '3600+0', '3600+10', '3600+15', '3600+30', '3600+45', '420+0', '420+2',
  '420+3', '420+5', '420+7', '420+8', '45+0', '45+3', '480+0', '480+2', '480+3', '480+9', '540+10', '540+150', '540+2',
  '540+25', '5400+30', '60+0', '60+2', '60+3', '60+8', '600+0', '600+1', '600+12', '600+3', '600+30', '600+4', '600+8',
  '600+9', '660+0', '660+9', '720+0', '720+10', '720+15', '720+5', '840+2', '90+1', '90+2', '900+0', '900+12',
  '900+15', '900+16', '900+2', '900+20', '900+40', '900+5', '900+7', '960+180',
  // uploads and junk
  '60|d10', '', 'abc', '3 days per move', '29+0', '179+0', '479+0', '1499+0', '599', '599+0.1',
];

let db: TestD1;
beforeEach(async () => {
  db = await openTestD1();
});

describe('ratingPoolSql / estimatedSecondsSql', () => {
  it('match ratingPool / estimatedSeconds for every production time control on every platform', () => {
    const pool = db.sqlite.prepare(`SELECT ${ratingPoolSql('?1', '?2')} AS pool`);
    const est = db.sqlite.prepare(`SELECT ${estimatedSecondsSql('?1')} AS est`);
    const mismatches: string[] = [];
    for (const tc of [...TIME_CONTROLS, null]) {
      for (const platform of ['lichess', 'chess.com', 'pgn']) {
        const sql = (pool.get(platform, tc) as { pool: string | null }).pool;
        if (sql !== ratingPool(platform, tc)) mismatches.push(`${platform} ${tc}: sql ${sql}, ts ${ratingPool(platform, tc)}`);
      }
      const e = (est.get(tc) as { est: number | null }).est;
      if (e !== estimatedSeconds(tc)) mismatches.push(`est ${tc}: sql ${e}, ts ${estimatedSeconds(tc)}`);
    }
    expect(mismatches).toEqual([]);
  });
});

describe('ELO_GAINED_SQL', () => {
  /** Deterministic PRNG so a failure reproduces. */
  function rng(seed: number) {
    return () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
  }

  it('equals the TypeScript rule (seriesChange per platform × account × pool) on random histories', async () => {
    const rand = rng(42);
    const joined = '2026-06-01T00:00:00.000Z';
    const since = '2026-09-01T00:00:00.000Z';
    type G = { user: string; platform: string; account: string; tc: string; at: string; rating: number; rated: number };
    const games: G[] = [];
    const tcs = ['60+0', '180+2', '300+5', '480+0', '600', '1800', '1/86400', '-', '900+15', '15+0'];
    let n = 0;
    for (let u = 0; u < 12; u++) {
      const user = `u${u}`;
      db.sqlite
        .prepare(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 0, ?, ?)`)
        .run(user, user, `${user}@example.com`, joined, joined);
      db.sqlite.prepare(`INSERT INTO profiles (id, created_at, referral_code) VALUES (?, ?, ?)`).run(user, joined, `${user}`.padEnd(8, 'x'));
      for (let s = 0; s < 4; s++) {
        const platform = rand() < 0.5 ? 'lichess' : 'chess.com';
        const account = rand() < 0.8 ? 'Main' : 'alt';
        const tc = tcs[Math.floor(rand() * tcs.length)];
        let rating = 400 + Math.floor(rand() * 1600);
        const fresh = rand() < 0.4;
        const len = 1 + Math.floor(rand() * 25);
        for (let i = 0; i < len; i++) {
          const swing = fresh && i < 8 ? 160 - i * 18 : 18;
          rating += Math.round((rand() * 2 - 1) * swing);
          const day = Math.floor(rand() * 300);
          const at = new Date(Date.parse('2026-03-01T00:00:00.000Z') + day * 86_400_000 + (n % 1000) * 1000).toISOString();
          games.push({ user, platform, account, tc, at, rating, rated: rand() < 0.9 ? 1 : 0 });
          n += 1;
        }
      }
    }
    games.forEach((g, i) =>
      db.sqlite
        .prepare(
          `INSERT INTO games (id, user_id, platform, username, opponent, pgn, time_control, rated, user_rating, played_at, external_game_id)
           VALUES (?, ?, ?, ?, 'opp', '', ?, ?, ?, ?, ?)`,
        )
        .run(`g${String(i).padStart(5, '0')}`, g.user, g.platform, g.account, g.tc, g.rated, g.rating, g.at, `e${i}`),
    );

    const reference = (windowStart: string) => {
      const series = new Map<string, { id: string; at: string; rating: number }[]>();
      games.forEach((g, i) => {
        if (!g.rated) return;
        const pool = ratingPool(g.platform, g.tc);
        if (!pool) return;
        const k = `${g.user}|${g.platform}|${g.account.toLowerCase()}|${pool}`;
        const list = series.get(k) ?? [];
        list.push({ id: `g${String(i).padStart(5, '0')}`, at: g.at, rating: g.rating });
        series.set(k, list);
      });
      const out = new Map<string, number>();
      for (const [k, list] of series) {
        list.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1));
        const from = windowStart > joined ? windowStart : joined;
        const change = seriesChange(
          list.map((x) => x.rating),
          list.findIndex((x) => x.at >= from),
        );
        if (change === null) continue;
        const user = k.split('|')[0];
        out.set(user, (out.get(user) ?? 0) + Math.max(change, 0));
      }
      return out;
    };

    for (const windowStart of ['', since]) {
      const rows = (await db.prepare(ELO_GAINED_SQL).bind(windowStart).all<{ user_id: string; value: number }>()).results;
      const sql = Object.fromEntries(rows.map((r) => [r.user_id, Number(r.value)]));
      expect(sql).toEqual(Object.fromEntries(reference(windowStart)));
      // Non-trivial: several players gain.
      expect(Object.keys(sql).length).toBeGreaterThanOrEqual(4);
    }
  });
});
