import type { TimeControlCategory } from '../services/chessApiService';
import { openingScore, type OpeningResults } from './openingElo';
import { defaultOpeningFocus, openingKey, type OpeningFocus } from './openingFocus';

/**
 * The /openings cards' numbers (2026-12-16 review, item 6): per opening
 * (family + the player's colour) how many games, the W/L/D record and the
 * last ten results, in the time controls the player picked. Pure: fed the
 * game stat rows with each game's outcome and time category resolved.
 */

export type GameOutcomeCode = 'W' | 'L' | 'D';

export interface OpeningGameRow {
  id: string;
  family: string | null;
  color: 'white' | 'black' | null;
  category: TimeControlCategory | null;
  outcome: 'win' | 'loss' | 'draw' | null;
  playedAt: string | null;
}

export interface OpeningRow extends OpeningResults {
  family: string;
  /** Up to the last ten results, oldest first (the newest is on the right). */
  recent: GameOutcomeCode[];
  gameIds: Set<string>;
}

export interface OpeningTable {
  rows: OpeningRow[];
  /** The time controls the table covers, when the player narrowed it; null = all games. */
  timeControls: TimeControlCategory[] | null;
}

export const RECENT_RESULTS = 10;
const ALL_CATEGORIES = 4;

const CODE = { win: 'W', loss: 'L', draw: 'D' } as const;

function group(games: readonly OpeningGameRow[]): OpeningRow[] {
  const map = new Map<string, { row: OpeningRow; dated: { at: number; code: GameOutcomeCode }[] }>();
  for (const g of games) {
    const family = g.family?.trim();
    if (!family || !g.color || !g.outcome) continue;
    const key = openingKey(family, g.color);
    let entry = map.get(key);
    if (!entry) {
      entry = {
        row: { key, family, color: g.color, games: 0, wins: 0, draws: 0, losses: 0, recent: [], gameIds: new Set() },
        dated: [],
      };
      map.set(key, entry);
    }
    const r = entry.row;
    r.games++;
    r.gameIds.add(g.id);
    if (g.outcome === 'win') r.wins++;
    else if (g.outcome === 'draw') r.draws++;
    else r.losses++;
    const at = g.playedAt ? Date.parse(g.playedAt) : NaN;
    entry.dated.push({ at: Number.isFinite(at) ? at : 0, code: CODE[g.outcome] });
  }
  const rows: OpeningRow[] = [];
  for (const { row, dated } of map.values()) {
    dated.sort((a, b) => a.at - b.at);
    row.recent = dated.slice(-RECENT_RESULTS).map((d) => d.code);
    rows.push(row);
  }
  // Most played first; ties by name so the order never flickers.
  return rows.sort((a, b) => b.games - a.games || a.key.localeCompare(b.key));
}

/**
 * Group the player's games by opening. With some (not all) time controls
 * picked, only those games count; when that leaves nothing, every game does.
 */
export function openingTable(games: readonly OpeningGameRow[], preferred: readonly TimeControlCategory[]): OpeningTable {
  const narrowed = preferred.length > 0 && new Set(preferred).size < ALL_CATEGORIES;
  if (narrowed) {
    const allowed = new Set(preferred);
    const rows = group(games.filter((g) => g.category != null && allowed.has(g.category)));
    if (rows.length > 0) return { rows, timeControls: [...allowed] };
  }
  return { rows: group(games), timeControls: null };
}

/** How many openings get a card on /openings; the rest fold under "Other openings". */
export const TOP_OPENINGS = 4;

/**
 * The focus a player who never chose starts with: the lowest-scoring of their
 * top openings as Working on. /openings saves it on the first visit; the daily
 * plan uses the same pick before that, so day one's Openings step has a focus.
 */
export function defaultFocusForTable(table: OpeningTable | null): OpeningFocus | null {
  if (!table) return null;
  return defaultOpeningFocus(table.rows.slice(0, TOP_OPENINGS).map((r) => ({ key: r.key, score: openingScore(r) })));
}
