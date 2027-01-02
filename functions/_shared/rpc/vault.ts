import { all, batch, insertManyStmts, nowIso, placeholders, run, scalar, uuid } from '../db';
import { BRILLIANT_MAX_EVAL_BEFORE_CP } from '../../../src/review/reviewLogic';
import { argString, argStringArray, badRequest, userRpc, type RpcRegistry } from './core';
import { selectIn } from './training';

/**
 * Vault export: the few game fields an exported position needs that the
 * games list leaves out (the site's game id, for a link back to the game).
 * Only the caller's games come back; unknown or foreign ids are skipped.
 */

export interface GameLinkRow {
  id: string;
  platform: string;
  external_game_id: string;
  time_control: string | null;
}

/** At most this many ids per call (the Vault exports one filtered set at a time). */
export const MAX_LINK_IDS = 5000;

type Args = Record<string, unknown>;

export const handlers: RpcRegistry = {
  /** getGameLinks: platform + site game id for the given games. */
  'vault.gameLinks': userRpc<Args>(async (ctx, args) =>
    selectIn<GameLinkRow>(
      ctx.db,
      argStringArray(args, 'ids', MAX_LINK_IDS),
      (ph) =>
        `SELECT id, platform, external_game_id, time_control FROM games WHERE user_id = ? AND id IN (${ph})`,
      [ctx.user.id],
    ),
  ),
};

/**
 * Brilliant and Great moves (D1 `brilliancies`, migration 0025): the Vault's
 * Brilliant tab. Rows come from sync analysis and game review; the server
 * re-checks the class and keeps every row scoped to the caller's own games.
 */
export interface BrillianceRow {
  id: string;
  game_id: string;
  ply: number;
  fen: string;
  played_uci: string;
  played_san: string;
  best_uci: string | null;
  eval_before: number;
  eval_after: number;
  sacrifice_pawns: number;
  class: 'brilliant' | 'great';
  source: 'analysis' | 'review';
  created_at: string;
}

/** One unscanned game for the brilliant-move backfill. */
export interface UnscannedGameRow {
  id: string;
  pgn: string;
  username: string | null;
  user_color: 'white' | 'black' | null;
}

/** Games per `brilliancies.unscannedGames` call. */
export const MAX_UNSCANNED_GAMES = 20;
/** Ids per `brilliancies.markScanned` call (+2 params stays under D1's 100). */
export const MAX_MARK_SCANNED = 50;

/** At most this many rows per upsert call. */
export const MAX_BRILLIANCE_ROWS = 200;
const BRILLIANCE_CLASSES = new Set(['brilliant', 'great']);
const BRILLIANCE_SOURCES = new Set(['analysis', 'review']);
const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

function cleanBrillianceRow(raw: unknown): Omit<BrillianceRow, 'id' | 'created_at'> {
  if (!raw || typeof raw !== 'object') throw badRequest('row must be an object');
  const r = raw as Record<string, unknown>;
  const str = (k: string, max: number) => {
    const v = r[k];
    if (typeof v !== 'string' || v.length === 0 || v.length > max) throw badRequest(`${k} must be a string`);
    return v;
  };
  const int = (k: string) => {
    const v = r[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw badRequest(`${k} must be a number`);
    return Math.round(v);
  };
  const cls = str('class', 16);
  if (!BRILLIANCE_CLASSES.has(cls)) throw badRequest('class must be brilliant or great');
  const source = str('source', 16);
  if (!BRILLIANCE_SOURCES.has(source)) throw badRequest('source must be analysis or review');
  const played = str('played_uci', 5);
  if (!UCI.test(played)) throw badRequest('played_uci must be UCI');
  const best = r.best_uci == null ? null : str('best_uci', 5);
  if (best != null && !UCI.test(best)) throw badRequest('best_uci must be UCI');
  const ply = int('ply');
  if (ply < 0 || ply > 2000) throw badRequest('ply out of range');
  return {
    game_id: str('game_id', 64),
    ply,
    fen: str('fen', 100),
    played_uci: played,
    played_san: str('played_san', 12),
    best_uci: best,
    eval_before: int('eval_before'),
    eval_after: int('eval_after'),
    sacrifice_pawns: Math.max(0, Math.min(39, int('sacrifice_pawns'))),
    class: cls as BrillianceRow['class'],
    source: source as BrillianceRow['source'],
  };
}

Object.assign(handlers, {
  /** Every Brilliant / Great move of the caller's, newest first. */
  'brilliancies.list': userRpc<Args>(async (ctx) =>
    all<BrillianceRow>(
      ctx.db,
      `SELECT b.id, b.game_id, b.ply, b.fen, b.played_uci, b.played_san, b.best_uci, b.eval_before, b.eval_after,
              b.sacrifice_pawns, b.class, b.source, b.created_at
         FROM brilliancies b
        WHERE b.user_id = ?
          -- Rows found before the +3 rule (src/review/reviewLogic.ts BRILLIANT_MAX_EVAL_BEFORE_CP).
          AND NOT (b.class = 'brilliant' AND b.eval_before >= ?)
        ORDER BY b.created_at DESC, b.ply ASC
        LIMIT 2000`,
      [ctx.user.id, BRILLIANT_MAX_EVAL_BEFORE_CP],
      'brilliancies',
    ),
  ),

  /**
   * Save found moves. Rows for games the caller doesn't own are dropped. A
   * review row wins over an analysis row for the same ply (it has the
   * second-best search, so it can say Great); an analysis row never
   * overwrites one.
   */
  'brilliancies.upsertMany': userRpc<Args>(async (ctx, args) => {
    const rawRows = args.rows;
    if (!Array.isArray(rawRows)) throw badRequest('rows must be an array');
    if (rawRows.length > MAX_BRILLIANCE_ROWS) throw badRequest(`at most ${MAX_BRILLIANCE_ROWS} rows`);
    const rows = rawRows.map(cleanBrillianceRow);
    if (rows.length === 0) return { saved: 0 };
    const owned = new Set(
      (
        await selectIn<{ id: string }>(
          ctx.db,
          [...new Set(rows.map((r) => r.game_id))],
          (ph) => `SELECT id FROM games WHERE user_id = ? AND id IN (${ph})`,
          [ctx.user.id],
        )
      ).map((g) => g.id),
    );
    const now = nowIso();
    const keep = rows
      .filter((r) => owned.has(r.game_id))
      .map((r) => ({ id: uuid(), user_id: ctx.user.id, created_at: now, ...r }));
    const review = keep.filter((r) => r.source === 'review');
    const analysis = keep.filter((r) => r.source === 'analysis');
    const cols = ['fen', 'played_uci', 'played_san', 'best_uci', 'eval_before', 'eval_after', 'sacrifice_pawns', 'class', 'source'];
    await batch(ctx.db, [
      ...insertManyStmts(ctx.db, 'brilliancies', review, {
        onConflict: { target: ['user_id', 'game_id', 'ply'], update: cols },
      }),
      ...insertManyStmts(ctx.db, 'brilliancies', analysis, { onConflict: 'ignore' }),
    ]);
    return { saved: keep.length };
  }),

  /** Remove one (e.g. a game review that no longer rates it). */
  'brilliancies.delete': userRpc<Args>(async (ctx, args) => {
    await run(ctx.db, 'DELETE FROM brilliancies WHERE user_id = ? AND id = ?', [ctx.user.id, argString(args, 'id')]);
    return { ok: true };
  }),

  /**
   * Brilliant-move backfill (0027): analyzed games of the caller's not yet
   * scanned for Brilliant moves (analyzed before 0025), newest first, with
   * what the scan needs to replay them and pick the player's side.
   */
  'brilliancies.unscannedGames': userRpc<Args>(async (ctx, args) => {
    const raw = args.limit == null ? MAX_UNSCANNED_GAMES : args.limit;
    if (typeof raw !== 'number' || !Number.isFinite(raw)) throw badRequest('limit must be a number');
    const limit = Math.max(1, Math.min(MAX_UNSCANNED_GAMES, Math.floor(raw)));
    return all<UnscannedGameRow>(
      ctx.db,
      `SELECT id, pgn, username, user_color FROM games
        WHERE user_id = ? AND analyzed_at IS NOT NULL AND brilliancy_scanned_at IS NULL
        ORDER BY played_at DESC NULLS LAST, id
        LIMIT ?`,
      [ctx.user.id, limit],
    );
  }),

  /** How many of the caller's analyzed games the backfill hasn't scanned yet (the Vault's "Checking…" line). */
  'brilliancies.unscannedCount': userRpc<Args>(async (ctx) => {
    const n = await scalar<number>(
      ctx.db,
      'SELECT COUNT(*) FROM games WHERE user_id = ? AND analyzed_at IS NOT NULL AND brilliancy_scanned_at IS NULL',
      [ctx.user.id],
    );
    return { count: n ?? 0 };
  }),

  /** Stamp scanned games (the caller's only). */
  'brilliancies.markScanned': userRpc<Args>(async (ctx, args) => {
    const ids = [...new Set(argStringArray(args, 'gameIds', MAX_MARK_SCANNED))];
    if (ids.length === 0) return { ok: true };
    await run(
      ctx.db,
      `UPDATE games SET brilliancy_scanned_at = ? WHERE user_id = ? AND id IN (${placeholders(ids.length)})`,
      [nowIso(), ctx.user.id, ...ids],
    );
    return { ok: true };
  }),

  /** Drop a game's rows at a ply set the review no longer rates (review re-runs). */
  'brilliancies.clearGame': userRpc<Args>(async (ctx, args) => {
    await run(ctx.db, "DELETE FROM brilliancies WHERE user_id = ? AND game_id = ? AND source = 'review'", [
      ctx.user.id,
      argString(args, 'gameId'),
    ]);
    return { ok: true };
  }),
} satisfies RpcRegistry);
