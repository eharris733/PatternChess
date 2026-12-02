// Feature 7: milestones.
//   decision stage  MilestoneCandidate[] for rules/milestone.ts: milestones
//                   reached in the last MILESTONE_WINDOW_MS (72 h), best first (the
//                   rule skips ones already in ctx.extras.sentKeys).
//   content stage   EmailData.milestone for the one being sent (its id is in
//                   LoaderRow.decision.meta.milestone), with the position for
//                   first-mastered.
//
// Milestones (id → when it counts as "just reached"):
//   first-mastered   a position reached the mastered rung (cycle_number >= 4)
//                    in the window and no other position was mastered before.
//                    "Just mastered" = drilled in the window AND its next
//                    review is the 56-day maintenance gap from that drill
//                    (a practice-ahead drill moves last_drilled_at but not
//                    next_drill_at) AND not a clean maintenance repeat
//                    (times_correct <= 4, or it was missed along the way).
//   path-rung-<N>    lifetime positions trained (sum of
//                    training_sessions.blunders_attempted, the path's metric)
//                    crossed rung N in the window (PATH_RUNGS, highest one).
//   streak-<N>       current streak reached N (7, 30, 100) in the last 3 local
//                    days (still alive: trained today or yesterday).
//   ach-<id>         an achievement under RARE_PCT % of players (the app's
//                    achievement_rarity_cache, only with >= 20 players)
//                    recorded in the window, except the ones above (streak,
//                    first mastery) and except a player's first recorded
//                    batch (that is the backlog of an old account opening
//                    the app since recording began, 2026-11-23).
// Everything is "recent", so deploying this sends no backlog, and each id
// goes out once (dedupe key milestone:<id>).
//
// Order (best first): score() below — 100-day streak, the high path rungs,
// rare achievements, a 30-day streak, first mastered, the low rungs, a 7-day streak.
import { uciToSan } from '../board/san';
import { all, first } from '../db';
import { milestoneEn } from '../copy/milestone/en';
import type { MilestoneFacts } from '../templates/types';
import { ACHIEVEMENTS } from '../../../../src/lib/achievements';
import { allForUsers, chunk } from './batch';
import { PATH_RUNGS } from './reportMath';
import type { CandidateFacts, ContentLoader, DecisionLoader } from './types';
import { localTime } from '../rules/time';

/** A reached milestone the rule may send. */
export type MilestoneCandidate = MilestoneFacts;

/** Copy of src/models/blunder.ts MASTERED_REVIEW_DAYS (parity-tested). */
export const MASTERED_REVIEW_DAYS = 56;
/** Copy of SPACED_REPETITION_DAYS.length: the mastered rung (parity-tested). */
export const MASTERED_CYCLE = 4;
export const STREAK_MILESTONES = [7, 30, 100] as const;
/** "Rare" = held by fewer than this share of players (the app's "Rare" tag). */
export const RARE_PCT = 5;
/** Copy of functions/_shared/rpc/achievements.ts RARITY_MIN_PLAYERS (parity-tested). */
export const RARITY_MIN_PLAYERS = 20;
/** How recent a milestone must be: two days, plus one for a send day taken by another email (the Sunday report). */
export const MILESTONE_WINDOW_MS = 72 * 3_600_000;

/** Achievement ids that are milestones of their own (never mailed twice). */
const OWN_MILESTONE_ACHIEVEMENTS: Record<string, string> = {
  'streak-7': 'streak-7',
  'streak-30': 'streak-30',
  'streak-100': 'streak-100',
  'master-1': 'first-mastered',
};
const ACHIEVEMENT_BY_ID = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));

export interface Rarity {
  players: number;
  pct: Record<string, number>;
}

/** Best first. */
export function score(m: Pick<MilestoneFacts, 'kind' | 'count' | 'rarityPct'>): number {
  switch (m.kind) {
    case 'streak':
      return (m.count ?? 0) >= 100 ? 100 : (m.count ?? 0) >= 30 ? 60 : 25;
    case 'path-rung':
      return 30 + 8 * Math.max(0, PATH_RUNGS.indexOf(m.count ?? 0));
    case 'rare-achievement':
      return 65 - Math.min(RARE_PCT, m.rarityPct ?? RARE_PCT);
    case 'first-mastered':
      return 50;
  }
}

/** A rarity the app would show (>= RARITY_MIN_PLAYERS counted), else null. */
export function shownRarity(rarity: Rarity | null, achievementId: string): number | null {
  if (!rarity || rarity.players < RARITY_MIN_PLAYERS) return null;
  const p = rarity.pct[achievementId];
  return typeof p === 'number' && Number.isFinite(p) ? p : null;
}

export function streakMilestone(streak: number): number | null {
  for (const n of [...STREAK_MILESTONES].reverse()) if (streak >= n && streak - n <= 2) return n;
  return null;
}

/** The highest rung crossed going from `before` to `now` positions trained, or null. */
export function rungCrossed(before: number, now: number): number | null {
  const crossed = PATH_RUNGS.filter((r) => before < r && r <= now);
  return crossed.length ? crossed[crossed.length - 1] : null;
}

const nextOf = (xs: readonly number[], n: number) => xs.find((x) => x > n) ?? null;

export function streakCandidate(n: number, rarity: Rarity | null): MilestoneCandidate {
  return {
    id: `streak-${n}`,
    kind: 'streak',
    label: milestoneEn.name.streak(n),
    detail: milestoneEn.detail.streak(n),
    count: n,
    nextAt: nextOf(STREAK_MILESTONES, n),
    rarityPct: shownRarity(rarity, `streak-${n}`),
  };
}

export function rungCandidate(n: number): MilestoneCandidate {
  const next = nextOf(PATH_RUNGS, n);
  return {
    id: `path-rung-${n}`,
    kind: 'path-rung',
    label: milestoneEn.name['path-rung'](n),
    detail: milestoneEn.detail['path-rung'](n, next),
    count: n,
    nextAt: next,
  };
}

export function firstMasteredCandidate(mastered: number, rarity: Rarity | null): MilestoneCandidate {
  return {
    id: 'first-mastered',
    kind: 'first-mastered',
    label: milestoneEn.name['first-mastered'](),
    detail: milestoneEn.detail['first-mastered'](),
    count: mastered,
    rarityPct: shownRarity(rarity, 'master-1'),
  };
}

export function achievementCandidate(id: string, rarity: Rarity | null): MilestoneCandidate | null {
  const a = ACHIEVEMENT_BY_ID.get(id);
  const p = shownRarity(rarity, id);
  if (!a || OWN_MILESTONE_ACHIEVEMENTS[id] || p == null || p >= RARE_PCT) return null;
  return {
    id: `ach-${id}`,
    kind: 'rare-achievement',
    label: milestoneEn.name['rare-achievement'](a.title),
    detail: milestoneEn.detail['rare-achievement'](a.description),
    title: a.title,
    description: a.description,
    rarityPct: p,
  };
}

/** The positions a just-mastered row needs (see the header). Binds one `?` (window start). */
const JUST_MASTERED = `(b.cycle_number >= ${MASTERED_CYCLE} AND b.last_drilled_at >= ?
  AND abs(julianday(b.next_drill_at) - julianday(b.last_drilled_at) - ${MASTERED_REVIEW_DAYS}) < 1
  AND (b.times_correct <= ${MASTERED_CYCLE} OR b.times_attempted > b.times_correct))`;

interface CountsRow {
  user_id: string;
  trained: number | null;
  trained_before: number | null;
  just_mastered: number | null;
  mastered_before: number | null;
  first_ach: string | null;
}

async function loadRarity(db: D1Database): Promise<Rarity | null> {
  const row = await first<{ payload: string }>(db, 'SELECT payload FROM achievement_rarity_cache WHERE id = 1');
  if (!row) return null;
  try {
    const p = JSON.parse(row.payload) as { players?: unknown; pct?: unknown };
    return { players: Number(p.players) || 0, pct: (p.pct && typeof p.pct === 'object' ? p.pct : {}) as Record<string, number> };
  } catch {
    return null;
  }
}

type FactsLike = Pick<CandidateFacts, 'id' | 'current_streak_days' | 'last_drill_local_date' | 'timezone'>;

/** Every recent milestone per player, best first (players with none are absent). */
export async function recentMilestones(
  db: D1Database,
  facts: readonly FactsLike[],
  now: Date,
): Promise<Map<string, MilestoneCandidate[]>> {
  const out = new Map<string, MilestoneCandidate[]>();
  if (facts.length === 0) return out;
  const since = new Date(now.getTime() - MILESTONE_WINDOW_MS).toISOString();
  const ids = facts.map((f) => f.id);
  const [counts, achRows, rarity] = await Promise.all([
    allForUsers<CountsRow>(
      db,
      ids,
      (ph) => `SELECT p.id AS user_id,
          (SELECT coalesce(sum(t.blunders_attempted), 0) FROM training_sessions t WHERE t.user_id = p.id) AS trained,
          (SELECT coalesce(sum(t.blunders_attempted), 0) FROM training_sessions t WHERE t.user_id = p.id AND t.started_at < ?) AS trained_before,
          (SELECT count(*) FROM blunders b WHERE b.user_id = p.id AND ${JUST_MASTERED}) AS just_mastered,
          (SELECT count(*) FROM blunders b WHERE b.user_id = p.id AND b.cycle_number >= ${MASTERED_CYCLE} AND NOT coalesce(${JUST_MASTERED}, 0)) AS mastered_before,
          (SELECT min(a.earned_at) FROM user_achievements a WHERE a.user_id = p.id) AS first_ach
        FROM profiles p WHERE p.id IN (${ph})`,
      [since, since, since],
    ),
    allForUsers<{ user_id: string; achievement_id: string; earned_at: string }>(
      db,
      ids,
      (ph) => `SELECT user_id, achievement_id, earned_at FROM user_achievements WHERE earned_at >= ? AND user_id IN (${ph})`,
      [since],
    ),
    loadRarity(db),
  ]);
  const countsBy = new Map(counts.map((c) => [c.user_id, c]));
  const achBy = new Map<string, Array<{ achievement_id: string; earned_at: string }>>();
  for (const a of achRows) achBy.set(a.user_id, [...(achBy.get(a.user_id) ?? []), a]);

  for (const f of facts) {
    const list: MilestoneCandidate[] = [];
    const local = localTime(now, f.timezone);
    const alive = f.last_drill_local_date === local.today || f.last_drill_local_date === local.yesterday;
    const n = alive ? streakMilestone(Number(f.current_streak_days) || 0) : null;
    if (n) list.push(streakCandidate(n, rarity));

    const c = countsBy.get(f.id);
    if (c) {
      const rung = rungCrossed(Number(c.trained_before) || 0, Number(c.trained) || 0);
      if (rung) list.push(rungCandidate(rung));
      const just = Number(c.just_mastered) || 0;
      if (just > 0 && (Number(c.mastered_before) || 0) === 0) list.push(firstMasteredCandidate(just, rarity));
    }

    for (const a of achBy.get(f.id) ?? []) {
      // The first recorded batch is an old account's backlog, never news.
      if (c?.first_ach != null && a.earned_at <= c.first_ach) continue;
      const cand = achievementCandidate(a.achievement_id, rarity);
      if (cand) list.push(cand);
    }

    if (list.length) out.set(f.id, list.sort((x, y) => score(y) - score(x)));
  }
  return out;
}

export const milestonesDecisionLoader: DecisionLoader<'milestones'> = {
  field: 'milestones',
  load: (db, facts, now) => recentMilestones(db, facts, now),
};

interface PositionRow {
  user_id: string;
  id: string;
  fen: string;
  side_to_move: 'white' | 'black';
  played_move: string;
  move_number: number;
  times_correct: number;
  opening_name: string | null;
}

/** The latest just-mastered position per player (one statement per chunk). */
async function masteredPositions(db: D1Database, ids: readonly string[], since: string): Promise<Map<string, PositionRow>> {
  const out = new Map<string, PositionRow>();
  for (const part of chunk([...new Set(ids)], 90)) {
    const ph = part.map(() => '?').join(', ');
    const rows = await all<PositionRow & { rn: number }>(
      db,
      `SELECT * FROM (
         SELECT b.user_id, b.id, b.fen, b.side_to_move, b.played_move, b.move_number, b.times_correct,
                g.opening_name,
                row_number() OVER (PARTITION BY b.user_id ORDER BY b.last_drilled_at DESC) AS rn
         FROM blunders b LEFT JOIN games g ON g.id = b.game_id
         WHERE ${JUST_MASTERED} AND b.user_id IN (${ph})
       ) WHERE rn = 1`,
      [since, ...part],
    );
    for (const r of rows) out.set(r.user_id, r);
  }
  return out;
}

export const milestoneLoader: ContentLoader<'milestone'> = {
  field: 'milestone',
  kinds: ['milestone'],
  async load(db, rows, now) {
    const out = new Map<string, MilestoneFacts>();
    const all = await recentMilestones(db, rows.map((r) => r.facts), now);
    const picked = new Map<string, MilestoneFacts>();
    for (const r of rows) {
      const list = all.get(r.userId) ?? [];
      const want = typeof r.decision.meta?.milestone === 'string' ? r.decision.meta.milestone : null;
      const m = (want ? list.find((x) => x.id === want) : null) ?? (want ? null : list[0]) ?? null;
      if (m) picked.set(r.userId, m);
    }
    const needPos = [...picked].filter(([, m]) => m.kind === 'first-mastered').map(([id]) => id);
    const positions = needPos.length
      ? await masteredPositions(db, needPos, new Date(now.getTime() - MILESTONE_WINDOW_MS).toISOString())
      : new Map<string, PositionRow>();
    for (const [userId, m] of picked) {
      const p = positions.get(userId);
      out.set(
        userId,
        p
          ? {
              ...m,
              position: {
                blunderId: p.id,
                fen: p.fen,
                sideToMove: p.side_to_move,
                // blunders.played_move is UCI; feature 1's converter, raw on failure.
                playedSan: uciToSan(p.fen, p.played_move) ?? p.played_move,
                moveNumber: Number(p.move_number),
                timesCorrect: Number(p.times_correct),
                openingName: p.opening_name ?? null,
              },
            }
          : m,
      );
    }
    return out;
  },
};
