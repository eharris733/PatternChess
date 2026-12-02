// Tiny helpers over the app D1 database (`patternchess-app`, bound as DB).
// Self-contained on purpose: the Worker bundles only workers/notifier/src.
// Timestamps are ISO 8601 UTC TEXT with milliseconds (what toISOString()
// prints), so string comparison in SQL equals time order; booleans are 0/1.

export type Param = string | number | boolean | null | undefined;

function bindValue(v: Param): string | number | null {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

export function stmt(db: D1Database, sql: string, params: readonly Param[] = []): D1PreparedStatement {
  const s = db.prepare(sql);
  return params.length ? s.bind(...params.map(bindValue)) : s;
}

export async function all<T>(db: D1Database, sql: string, params: readonly Param[] = []): Promise<T[]> {
  const { results } = await stmt(db, sql, params).all<T>();
  return (results ?? []) as T[];
}

export async function first<T>(db: D1Database, sql: string, params: readonly Param[] = []): Promise<T | null> {
  return (await stmt(db, sql, params).first<T>()) ?? null;
}

export async function run(db: D1Database, sql: string, params: readonly Param[] = []): Promise<D1Meta> {
  return (await stmt(db, sql, params).run()).meta;
}

/**
 * D1's limit on queries per Worker invocation (Workers Paid; 50 on Free). A
 * db.batch() counts as one. https://developers.cloudflare.com/d1/platform/limits/
 */
export const D1_QUERIES_PER_INVOCATION = 1000;

export interface QueryCounter {
  /** The same database; every prepare() on it is counted. */
  db: D1Database;
  /** Statements prepared so far (a batch counts each statement: an over-estimate, on the safe side). */
  readonly used: number;
}

/** Wraps `db` to count the statements a run issues (the hourly run's query budget, index.ts runOutbox). */
export function countQueries(db: D1Database): QueryCounter {
  let used = 0;
  const counted = new Proxy(db, {
    get(target, prop) {
      if (prop === 'prepare') {
        return (sql: string) => {
          used++;
          return target.prepare(sql);
        };
      }
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
  return {
    db: counted,
    get used() {
      return used;
    },
  };
}
