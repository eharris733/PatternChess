import {
  CHESSCOM_BLITZ_FROM,
  CHESSCOM_RAPID_FROM,
  ESTIMATE_MOVES,
  LICHESS_BLITZ_FROM,
  LICHESS_BULLET_FROM,
  LICHESS_CLASSICAL_FROM,
  LICHESS_RAPID_FROM,
  MIN_SERIES_GAMES,
  SETTLED_SWING,
} from '../../src/lib/ratingPool';

/**
 * `estimatedSeconds(time_control)` (src/lib/ratingPool.ts) as a SQLite
 * expression: NULL unless it starts with a digit, else the leading number plus
 * 40 × the leading number after '+'. CAST(… AS REAL) reads a leading numeric
 * prefix exactly like the TypeScript parseFloat.
 */
export function estimatedSecondsSql(tc: string): string {
  return `(CASE WHEN ${tc} GLOB '[0-9]*' THEN CAST(${tc} AS REAL) + ${ESTIMATE_MOVES} * (CASE WHEN instr(${tc}, '+') > 0 THEN CAST(substr(${tc}, instr(${tc}, '+') + 1) AS REAL) ELSE 0 END) END)`;
}

/**
 * `ratingPool(platform, time_control)` (src/lib/ratingPool.ts) as a SQLite
 * expression, so the rating aggregates stay in one query. `est` is the
 * estimated seconds; pass a column already holding `estimatedSecondsSql(tc)`
 * to evaluate it once per row. Parity with the TypeScript rule is asserted
 * over every time control seen in production (ratingSql.test.ts).
 */
export function ratingPoolSql(platform: string, tc: string, est = estimatedSecondsSql(tc)): string {
  return `(CASE
    WHEN ${platform} = 'chess.com' THEN CASE
      WHEN instr(${tc}, '/') > 0 OR lower(${tc}) LIKE '%day%' THEN 'daily'
      WHEN ${est} < ${CHESSCOM_BLITZ_FROM} THEN 'bullet'
      WHEN ${est} < ${CHESSCOM_RAPID_FROM} THEN 'blitz'
      WHEN ${est} IS NOT NULL THEN 'rapid'
    END
    WHEN ${platform} = 'lichess' THEN CASE
      WHEN ${tc} = '-' OR instr(${tc}, '/') > 0 OR lower(${tc}) LIKE '%day%' THEN 'correspondence'
      WHEN ${est} < ${LICHESS_BULLET_FROM} THEN 'ultrabullet'
      WHEN ${est} < ${LICHESS_BLITZ_FROM} THEN 'bullet'
      WHEN ${est} < ${LICHESS_RAPID_FROM} THEN 'blitz'
      WHEN ${est} < ${LICHESS_CLASSICAL_FROM} THEN 'rapid'
      WHEN ${est} IS NOT NULL THEN 'classical'
    END
  END)`;
}

/**
 * Elo gained per user as SQL (the rule in src/lib/ratingPool.ts): series =
 * (user, platform, account, pool) over every rated lichess / chess.com game,
 * ordered by played_at, id. A game is a settled start when its next ≤ 3
 * rating changes (at least one) are all ≤ SETTLED_SWING; a series counts from
 * the later of its first settled start and its first game at or after
 * max(joined, `?1`), needs ≥ MIN_SERIES_GAMES games from there, and adds
 * max(latest − start, 0). One bound parameter: the window start (ISO, '' for
 * all time).
 */
export const ELO_GAINED_SQL = `
WITH rg AS MATERIALIZED (
  SELECT g.id, g.user_id, g.platform, lower(g.username) AS account, g.time_control AS tc,
    ${estimatedSecondsSql('g.time_control')} AS est,
    g.played_at, g.user_rating,
    CASE WHEN g.played_at >= max(coalesce(p.created_at, ''), ?1) THEN 1 ELSE 0 END AS in_window
  FROM games g JOIN profiles p ON p.id = g.user_id
  WHERE g.rated = 1 AND g.user_rating IS NOT NULL AND g.played_at IS NOT NULL
    AND g.platform IN ('lichess', 'chess.com')
),
seq AS (
  SELECT user_id, platform, account, pool, user_rating, in_window,
    row_number() OVER w AS rn,
    lead(user_rating, 1) OVER w AS r1,
    lead(user_rating, 2) OVER w AS r2,
    lead(user_rating, 3) OVER w AS r3
  FROM (SELECT *, ${ratingPoolSql('platform', 'tc', 'est')} AS pool FROM rg) WHERE pool IS NOT NULL
  WINDOW w AS (PARTITION BY user_id, platform, account, pool ORDER BY played_at, id)
),
flagged AS (
  SELECT *,
    min(CASE WHEN r1 IS NOT NULL AND abs(r1 - user_rating) <= ${SETTLED_SWING}
              AND (r2 IS NULL OR abs(r2 - r1) <= ${SETTLED_SWING})
              AND (r3 IS NULL OR abs(r3 - r2) <= ${SETTLED_SWING})
         THEN rn END) OVER (PARTITION BY user_id, platform, account, pool) AS settled_rn
  FROM seq
),
counted AS (
  SELECT user_id, platform, account, pool,
    count(*) OVER s AS n,
    first_value(user_rating) OVER s AS first_rating,
    last_value(user_rating) OVER s AS last_rating
  FROM flagged
  WHERE in_window = 1 AND settled_rn IS NOT NULL AND rn >= settled_rn
  WINDOW s AS (PARTITION BY user_id, platform, account, pool ORDER BY rn
               ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
),
series AS (
  SELECT user_id, max(n) AS n, max(last_rating - first_rating) AS delta
  FROM counted GROUP BY user_id, platform, account, pool
)
SELECT user_id, sum(max(delta, 0)) AS value FROM series WHERE n >= ${MIN_SERIES_GAMES} GROUP BY user_id`;
