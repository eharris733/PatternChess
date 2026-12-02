// Feature 1: the player's most overdue live tactic/endgame position
// (EmailData.featured): the board image, "You played Nc3 here. What's
// stronger?" and a deep link to that drill (/training?b=<id>). One statement
// per chunk of ≤ 90 players: the lowest next_drill_at that is due, per
// player (openings and retired rows excluded, as in the due queue), joined to
// its game for the date, time control and opening.
//
// blunders.played_move is UCI ('b1c3'); board/san.ts turns it into SAN
// without chess.js. A row whose FEN or move doesn't parse is skipped (the
// email goes out without the board). The engine's best move is never loaded:
// nothing here can leak the answer before the drill.

import { parseFen } from '../board/fen';
import { uciToSan } from '../board/san';
import type { FeaturedPosition } from '../templates/types';
import { allForUsers } from './batch';
import type { ContentLoader } from './types';

interface Row {
  user_id: string;
  id: string;
  fen: string;
  move_number: number;
  played_move: string;
  side_to_move: string;
  played_at: string | null;
  time_control: string | null;
  time_category: string | null;
  opening_name: string | null;
}

const CATEGORY: Record<string, string> = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', classical: 'Classical' };

/** 'Blitz 3+2' from games.time_control ('180+2') and time_category; null when neither says anything. */
export function timeControlLabel(timeControl: string | null, category: string | null): string | null {
  const cat = category ? (CATEGORY[category] ?? null) : null;
  const m = timeControl ? /^(\d+)(?:\+(\d+))?$/.exec(timeControl.trim()) : null;
  if (!m) return cat;
  const minutes = Number(m[1]) / 60;
  const base = Number.isInteger(minutes) ? String(minutes) : String(Number(minutes.toFixed(2)));
  const clock = `${base}+${m[2] ?? '0'}`;
  return cat ? `${cat} ${clock}` : clock;
}

/** The FeaturedPosition for a row, or null when its FEN/move don't parse. */
export function featuredFrom(r: Omit<Row, 'user_id'>): FeaturedPosition | null {
  const pos = parseFen(r.fen);
  if (!pos) return null;
  const playedSan = uciToSan(r.fen, r.played_move);
  if (!playedSan) return null;
  const side = pos.turn === 'w' ? 'white' : 'black';
  return {
    blunderId: r.id,
    fen: r.fen,
    playedSan,
    moveNumber: Number(r.move_number) || pos.fullmove,
    sideToMove: side,
    gameDate: r.played_at && /^\d{4}-\d{2}-\d{2}/.test(r.played_at) ? r.played_at.slice(0, 10) : null,
    timeControl: timeControlLabel(r.time_control, r.time_category),
    openingName: r.opening_name ?? null,
    orientation: side,
  };
}

export const featuredLoader: ContentLoader<'featured'> = {
  field: 'featured',
  kinds: ['daily_plan', 'streak_at_risk', 'winback', 'ready'],
  async load(db, rows, now) {
    const found = await allForUsers<Row & { rn: number }>(
      db,
      rows.map((r) => r.userId),
      (ph) => `SELECT * FROM (
                 SELECT b.user_id, b.id, b.fen, b.move_number, b.played_move, b.side_to_move,
                        g.played_at, g.time_control, g.time_category, g.opening_name,
                        row_number() OVER (PARTITION BY b.user_id ORDER BY b.next_drill_at, b.id) AS rn
                 FROM blunders b LEFT JOIN games g ON g.id = b.game_id
                 WHERE b.retired_at IS NULL AND b.kind IN ('tactic', 'endgame')
                   AND b.next_drill_at <= ? AND b.user_id IN (${ph})
               ) WHERE rn <= 3`,
      [now.toISOString()],
    );
    // Up to three candidates each, most overdue first: the first that parses wins.
    const out = new Map<string, FeaturedPosition>();
    for (const r of found.sort((a, b) => a.rn - b.rn)) {
      if (out.has(r.user_id)) continue;
      const f = featuredFrom(r);
      if (f) out.set(r.user_id, f);
    }
    return out;
  },
};
