import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openTestD1, type TestD1 } from '../../../functions/_shared/rpc/testD1';
import { all, countQueries, first, run, stmt } from './db';

// The hourly run's query counter (index.ts runOutbox keeps under D1's per-invocation limit with it).

let db: TestD1;
beforeEach(async () => {
  db = await openTestD1();
});
afterEach(() => db.close());

describe('countQueries', () => {
  it('counts every statement and passes results through', async () => {
    const q = countQueries(db);
    expect(q.used).toBe(0);
    expect(await first<{ n: number }>(q.db, 'SELECT 1 AS n')).toEqual({ n: 1 });
    expect(await all<{ n: number }>(q.db, 'SELECT ? AS n', [2])).toEqual([{ n: 2 }]);
    await run(q.db, 'CREATE TABLE t (x INTEGER)');
    expect(q.used).toBe(3);
    // A batch is one query for D1; counting its statements over-estimates, on the safe side.
    await q.db.batch([stmt(q.db, 'INSERT INTO t VALUES (1)'), stmt(q.db, 'INSERT INTO t VALUES (2)')]);
    expect(q.used).toBe(5);
    expect(await first<{ n: number }>(db, 'SELECT count(*) AS n FROM t')).toEqual({ n: 2 });
  });

  it('counts per wrapper', async () => {
    const a = countQueries(db);
    const b = countQueries(db);
    await first(a.db, 'SELECT 1');
    expect([a.used, b.used]).toEqual([1, 0]);
  });
});
