/**
 * One true, specific fact about a win-back lead's own games, for the opening
 * line of an outreach message (`src/content/outreachTemplates.ts`). Pure and
 * shared: the server computes `blunderFact` for leads with an account
 * (`admin.outreachLeads`), the admin panel computes `openingFact` from a
 * lead's public games on demand (`fetchOpeningFact`). A fact only exists when
 * the numbers make it worth saying; otherwise the templates fall back to a
 * plain question, never to a vague or invented claim.
 */
import { ALL_MOTIFS, type Motif } from '../chess/motifs';
import { winPercent } from '../chess/winningChances';

/** "You missed the same fork 6 times, 2 of them when you were winning." */
export interface BlunderFact {
  kind: 'motif';
  motif: Motif;
  count: number;
  /** How many of those came from a winning position (≥ 75% win chance before the move). */
  whileWinning: number;
}

/** "You've lost 7 of your last 10 games as Black in the Caro-Kann Defense." */
export interface OpeningFact {
  kind: 'opening';
  opening: string;
  color: 'white' | 'black';
  lost: number;
  played: number;
}

export type OutreachFact = BlunderFact | OpeningFact;

/** A motif has to repeat this often before it's "the same mistake". */
export const MIN_MOTIF_REPEATS = 3;
/** Same threshold as `classifyGameState`'s missed win. */
const WINNING_PCT = 75;

const MOTIFS = new Set<string>(ALL_MOTIFS);

/** The player's most repeated motif among live tactic rows, if it repeats enough. */
export function blunderFact(
  rows: readonly { motifs: readonly string[]; eval_before: number }[],
): BlunderFact | null {
  const tally = new Map<Motif, { count: number; whileWinning: number }>();
  for (const r of rows) {
    const winning = winPercent(r.eval_before) >= WINNING_PCT;
    for (const m of new Set(r.motifs)) {
      if (!MOTIFS.has(m)) continue;
      const t = tally.get(m as Motif) ?? { count: 0, whileWinning: 0 };
      t.count += 1;
      if (winning) t.whileWinning += 1;
      tally.set(m as Motif, t);
    }
  }
  let best: BlunderFact | null = null;
  for (const [motif, t] of tally) {
    if (t.count < MIN_MOTIF_REPEATS) continue;
    if (
      !best ||
      t.count > best.count ||
      (t.count === best.count && t.whileWinning > best.whileWinning)
    ) {
      best = { kind: 'motif', motif, count: t.count, whileWinning: t.whileWinning };
    }
  }
  return best;
}

/** Openings need this many recent games before a loss rate means anything. */
export const MIN_OPENING_GAMES = 5;

export interface RecentGame {
  /** Opening family from the board (`classifyPgnWithBook`), null when unclassified. */
  opening: string | null;
  color: 'white' | 'black' | null;
  outcome: 'win' | 'loss' | 'draw' | null;
}

/**
 * The (opening, colour) the player loses most in, when they lost at least
 * half of ≥ MIN_OPENING_GAMES games and at least 3. Most losses wins a tie.
 */
export function openingFact(games: readonly RecentGame[]): OpeningFact | null {
  const groups = new Map<string, OpeningFact>();
  for (const g of games) {
    if (!g.opening || !g.color || !g.outcome) continue;
    const key = `${g.opening}|${g.color}`;
    const f = groups.get(key) ?? { kind: 'opening' as const, opening: g.opening, color: g.color, lost: 0, played: 0 };
    f.played += 1;
    if (g.outcome === 'loss') f.lost += 1;
    groups.set(key, f);
  }
  let best: OpeningFact | null = null;
  for (const f of groups.values()) {
    if (f.played < MIN_OPENING_GAMES || f.lost < 3 || f.lost * 2 < f.played) continue;
    if (!best || f.lost > best.lost || (f.lost === best.lost && f.played < best.played)) best = f;
  }
  return best;
}

/** chess.com's per-side result codes that mean a draw. */
const CHESSCOM_DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

/**
 * The player's outcome. `result` is what `ImportedGame.result` holds: the PGN
 * Result ("1-0") for Lichess, the player's own result code ("win",
 * "resigned", "agreed", …) for chess.com.
 */
export function outcomeFor(result: string | null, color: 'white' | 'black' | null): RecentGame['outcome'] {
  if (!color || !result) return null;
  if (result === '1/2-1/2') return 'draw';
  if (result === '1-0') return color === 'white' ? 'win' : 'loss';
  if (result === '0-1') return color === 'black' ? 'win' : 'loss';
  if (result === '*') return null;
  if (result === 'win') return 'win';
  if (CHESSCOM_DRAWS.has(result)) return 'draw';
  return 'loss';
}

/** How many recent public games `fetchOpeningFact` reads. */
export const FACT_GAMES = 40;

/**
 * Read a lead's recent public games (Lichess or chess.com) and find an
 * opening fact. Browser only (admin panel): loads the opening book chunk.
 */
export async function fetchOpeningFact(
  platform: 'lichess' | 'chesscom',
  username: string,
): Promise<OpeningFact | null> {
  const [{ fetchLichessGames, fetchChessComGames }, { loadOpeningBook, classifyPgnWithBook }] = await Promise.all([
    import('../services/chessApiService'),
    import('../chess/openingClassifier'),
  ]);
  const games =
    platform === 'lichess'
      ? await fetchLichessGames(username, { maxGames: FACT_GAMES })
      : await fetchChessComGames(username, { maxGames: FACT_GAMES });
  const book = await loadOpeningBook();
  return openingFact(
    games.map((g) => ({
      opening: classifyPgnWithBook(book, g.pgn)?.family ?? null,
      color: g.user_color,
      outcome: outcomeFor(g.result, g.user_color),
    })),
  );
}
