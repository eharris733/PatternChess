import { achievementGold } from '../../../src/lib/achievements';
import type { RpcHandlers } from './api';

// A player with a knight (B2 dashboard specs + screenshots): two squares into
// the hamlet holding the Mill, gear worn, gold, and achievements waiting for
// Collect, with a stateful achievements.collect.

const PAST = new Date(Date.now() - 86_400_000).toISOString();
const STARTPOS = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const KNIGHT_PROFILE = {
  id: 'e2e-user',
  display_name: 'E2E User',
  avatar_url: null,
  lichess_username: 'tester',
  chesscom_username: null,
  created_at: PAST,
  current_streak_days: 4,
  longest_streak_days: 9,
  last_drill_local_date: new Date(Date.now() - 86_400_000).toLocaleDateString('en-CA'),
  timezone: null,
};

export const KNIGHT_BLUNDERS = [1, 2, 3].map((n) => ({
  id: `b${n}`,
  game_id: 'g1',
  fen: STARTPOS,
  move_number: n * 10,
  played_move: 'e2e4',
  correct_moves: [{ move: 'd2d4', eval: 20 }],
  eval_before: 10,
  eval_after: -200,
  eval_swing: 210,
  side_to_move: 'white',
  cycle_number: n - 1,
  last_drilled_at: n > 1 ? PAST : null,
  next_drill_at: PAST,
  times_correct: n - 1,
  times_attempted: n - 1,
  last_drill_failed: false,
  created_at: PAST,
  phase: 'middlegame',
}));

/** A knight two squares into the hamlet, holding the Mill, some gear worn, gold to spend. */
export function knightWorld(opts: { ready?: string[]; gold?: number; newItem?: boolean; rent?: boolean } = {}) {
  const ready = [...(opts.ready ?? ['review-1', 'connect-lichess'])];
  const collected: Array<{ id: string; amount: number; at: string }> = [{ id: 'streak-3', amount: achievementGold('streak-3'), at: PAST }];
  let balance = opts.gold ?? 180;
  const items = [
    { id: 'kettle-hat', level: 1, equipped: true },
    { id: 'patched-tunic', level: 1, equipped: true },
    { id: 'iron-mace', level: 1, equipped: true },
    ...(opts.newItem ? [{ id: 'buckler', level: 1, equipped: false }] : []),
  ];
  const view = () => ({
    gold: balance,
    baron: false,
    currentMap: 'hamlet',
    maps: [
      { id: 'hamlet', open: true, at: 'c3', claimed: ['a3', 'c3'] },
      { id: 'village', open: false, at: 'a1', claimed: [] },
      { id: 'city', open: false, at: 'd1', claimed: [] },
      { id: 'kingdom', open: false, at: 'e1', claimed: [] },
    ],
    items,
    hammers: 0,
    introAt: PAST,
    hiddenSlots: [],
    firstJump: false,
    rentPerDay: opts.rent === false ? 0 : 10,
    rentThrough: opts.rent === false ? null : new Date(Date.now() - 3 * 86_400_000).toLocaleDateString('en-CA'),
    perks: { positions: 0, endgames: 0, openings: 0, mastery: 0, all: 0, rent: 0, jumps: 0 },
  });
  const handlers: RpcHandlers = {
    'journey.state': () => ({ ...view(), paid: [] }),
    'gold.state': () => ({ balance, rank: 2, paid: [] }),
    'profile.trainingTotals': () => ({ minutes: 95, activeDays: 6, positions: 64 }),
    'achievements.ready': () => ({ ready: ready.map((id) => ({ id, amount: achievementGold(id) })), collected }),
    'achievements.collect': (args) => {
      const ids = (args.ids as string[]) ?? [];
      const paid = ids.filter((id) => ready.includes(id)).map((id) => ({ id, amount: achievementGold(id) }));
      for (const p of paid) {
        ready.splice(ready.indexOf(p.id), 1);
        collected.unshift({ ...p, at: new Date().toISOString() });
        balance += p.amount;
      }
      return { paid, total: paid.reduce((n, p) => n + p.amount, 0), balance, ready: ready.map((id) => ({ id, amount: achievementGold(id) })) };
    },
  };
  return { handlers, ready, collected, balance: () => balance };
}

