import { first, nowIso, run } from '../db';
import { argNumber, argString, badRequest, notFound, userRpc, type RpcRegistry } from './core';

/**
 * The question-led game review (src/review/): the player's answers on five
 * key moves, and the plan's "Review a game" step (the newest game from the
 * last 48 hours not reviewed yet). D1 `game_reviews` (0011).
 */

const MAX_ANSWERS_JSON = 20_000;
const CANDIDATE_WINDOW_MS = 48 * 3_600_000;

export const handlers: RpcRegistry = {
  /** Save (or replace) the review of one of the player's games. */
  'reviews.save': userRpc(async (ctx, args) => {
    const gameId = argString(args, 'gameId');
    const score = argNumber(args, 'score');
    const maxScore = argNumber(args, 'maxScore');
    if (!Number.isInteger(score) || !Number.isInteger(maxScore) || score < 0 || maxScore <= 0 || score > maxScore) {
      throw badRequest('Bad score');
    }
    const answers = JSON.stringify(args.answers ?? []);
    if (!Array.isArray(args.answers) || answers.length > MAX_ANSWERS_JSON) throw badRequest('Bad answers');
    const game = await first(ctx.db, 'SELECT id FROM games WHERE id = ? AND user_id = ?', [gameId, ctx.user.id]);
    if (!game) throw notFound('Game not found');
    await run(
      ctx.db,
      `INSERT INTO game_reviews (user_id, game_id, answers, score, max_score, completed_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, game_id) DO UPDATE SET
         answers = excluded.answers, score = excluded.score,
         max_score = excluded.max_score, completed_at = excluded.completed_at`,
      [ctx.user.id, gameId, answers, score, maxScore, nowIso()],
    );
    return { ok: true };
  }),

  /** A finished review of this game, if any (the review screen opens on the result). */
  'reviews.get': userRpc(async (ctx, args) =>
    first(
      ctx.db,
      'SELECT game_id, answers, score, max_score, completed_at FROM game_reviews WHERE user_id = ? AND game_id = ?',
      [ctx.user.id, argString(args, 'gameId')],
      'game_reviews',
    ),
  ),

  /** The plan's review step: the newest unreviewed game played in the last 48 hours. */
  'reviews.candidate': userRpc(async (ctx) => {
    const since = new Date(Date.now() - CANDIDATE_WINDOW_MS).toISOString();
    return (
      (await first(
        ctx.db,
        `SELECT g.id AS game_id, g.opponent, g.played_at, g.platform
         FROM games g
         WHERE g.user_id = ? AND g.played_at >= ?
           AND NOT EXISTS (SELECT 1 FROM game_reviews r WHERE r.user_id = g.user_id AND r.game_id = g.id)
         ORDER BY g.played_at DESC
         LIMIT 1`,
        [ctx.user.id, since],
      )) ?? null
    );
  }),
};
