import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openTestD1, type TestD1 } from '../../../functions/_shared/rpc/testD1';
import { GUEST_MAX_AGE_DAYS as SERVER_MAX_AGE } from '../../../functions/_shared/guestMerge';
import { deleteStaleGuests, GUEST_MAX_AGE_DAYS } from './guestCleanup';

const D = 86400_000;
const NOW = new Date('2026-12-10T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

let db: TestD1;

function addUser(id: string, createdAt: string, guest: boolean) {
  db.sqlite
    .prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, isAnonymous) VALUES (?, ?, ?, 0, ?, ?, ?)')
    .run(id, id, guest ? `temp-${id}@guest.invalid` : `${id}@example.com`, createdAt, createdAt, guest ? 1 : 0);
  db.sqlite
    .prepare("INSERT INTO games (id, user_id, platform, username, opponent, pgn, external_game_id) VALUES (?, ?, 'lichess', 'x', 'y', '1. e4 *', ?)")
    .run(`g-${id}`, id, `ext-${id}`);
  db.sqlite
    .prepare(
      "INSERT INTO blunders (id, user_id, fen, move_number, played_move, eval_before, eval_after, eval_swing, side_to_move) VALUES (?, ?, ?, 10, 'e2e4', 0, -300, 40, 'white')",
    )
    .run(`b-${id}`, id, `fen-${id}`);
}

const count = (sql: string) => Number((db.sqlite.prepare(sql).get() as { n: number }).n);

describe('deleteStaleGuests', () => {
  beforeEach(async () => {
    db = await openTestD1();
    addUser('old-guest', ago(8 * D), true);
    addUser('new-guest', ago(2 * D), true);
    addUser('old-player', ago(400 * D), false);
  });
  afterEach(() => db.close());

  it('deletes guests past the age limit with their data, nobody else', async () => {
    expect(await deleteStaleGuests(db, NOW)).toBe(1);
    expect(count("SELECT count(*) AS n FROM user WHERE id = 'old-guest'")).toBe(0);
    expect(count("SELECT count(*) AS n FROM games WHERE id = 'g-old-guest'")).toBe(0);
    expect(count("SELECT count(*) AS n FROM blunders WHERE id = 'b-old-guest'")).toBe(0);
    expect(count('SELECT count(*) AS n FROM blunders WHERE user_id IS NULL')).toBe(0);
    expect(count('SELECT count(*) AS n FROM user')).toBe(2);
    expect(await deleteStaleGuests(db, NOW)).toBe(0);
  });

  it('uses the same age limit as the server', () => {
    expect(GUEST_MAX_AGE_DAYS).toBe(SERVER_MAX_AGE);
  });
});
