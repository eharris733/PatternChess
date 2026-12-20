import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openTestD1, type TestD1 } from './rpc/testD1';
import { knownTitle, refreshChessTitle, TITLE_TTL_MS } from './chessTitle';

let db: TestD1;

function addUser(p: Record<string, string | null>) {
  db.sqlite
    .prepare(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u', 'u', 'u@example.com', 0, '2026', '2026')`)
    .run();
  const row = { id: 'u', referral_code: 'uuuuuuuu', ...p };
  const cols = Object.keys(row) as (keyof typeof row)[];
  db.sqlite
    .prepare(`INSERT INTO profiles (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .run(...cols.map((c) => row[c]));
}

const stored = () =>
  ({ ...(db.sqlite.prepare('SELECT chess_title, chess_title_for, chess_title_checked_at FROM profiles').get() as object) }) as {
    chess_title: string | null;
    chess_title_for: string | null;
    chess_title_checked_at: string | null;
  };

/** Answers per host; `undefined` = the site is down. */
const site = (titles: { lichess?: string | null; chesscom?: string | null }) =>
  vi.fn(async (url: string) => {
    const host = url.includes('lichess.org') ? 'lichess' : 'chesscom';
    if (!(host in titles)) return new Response('busy', { status: 503 });
    const title = titles[host as 'lichess' | 'chesscom'];
    return new Response(JSON.stringify(title ? { title } : {}), { status: 200 });
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

beforeEach(async () => {
  db = await openTestD1();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  db.close();
  vi.restoreAllMocks();
});

describe('chess titles', () => {
  it('knows the real titles only', () => {
    expect(knownTitle('NM')).toBe('NM');
    expect(knownTitle('wfm')).toBe('WFM');
    for (const v of ['BOT', 'LM', 'Grandmaster', '', null, 3]) expect(knownTitle(v)).toBeNull();
  });

  it('reads Lichess first, then Chess.com', async () => {
    addUser({ lichess_username: 'Eagle', chesscom_username: 'EagleCC' });
    await refreshChessTitle(db, 'u', site({ lichess: null, chesscom: 'NM' }));
    expect(stored()).toMatchObject({ chess_title: 'NM', chess_title_for: 'eagle|eaglecc' });
  });

  it('asks again only after a week or when a username changes', async () => {
    addUser({ lichess_username: 'Eagle' });
    const f = site({ lichess: 'FM' });
    await refreshChessTitle(db, 'u', f);
    await refreshChessTitle(db, 'u', f);
    expect(f).toHaveBeenCalledTimes(1);
    await refreshChessTitle(db, 'u', f, Date.now() + TITLE_TTL_MS + 1000);
    expect(f).toHaveBeenCalledTimes(2);
    db.sqlite.prepare(`UPDATE profiles SET lichess_username = 'someone'`).run();
    await refreshChessTitle(db, 'u', site({ lichess: null }));
    expect(stored()).toMatchObject({ chess_title: null, chess_title_for: 'someone|' });
  });

  it("keeps the title when the site is down, but never another account's", async () => {
    addUser({ lichess_username: 'Eagle', chess_title: 'NM', chess_title_for: 'eagle|', chess_title_checked_at: '2026-01-01T00:00:00.000Z' });
    await refreshChessTitle(db, 'u', site({}));
    expect(stored().chess_title).toBe('NM');
    db.sqlite.prepare(`UPDATE profiles SET lichess_username = 'someone'`).run();
    await refreshChessTitle(db, 'u', site({}));
    expect(stored()).toEqual({ chess_title: null, chess_title_for: 'someone|', chess_title_checked_at: null });
  });
});
