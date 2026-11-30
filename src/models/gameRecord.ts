export type GamePhase = 'opening' | 'middlegame' | 'endgame';

export interface GameRecord {
  id: string;
  platform: string;
  username: string;
  opponent: string;
  pgn: string;
  timeControl: string | null;
  rated: boolean;
  result: string | null;
  playedAt: Date | null;
  createdAt: Date;
  analyzedAt: Date | null;
  eco: string | null;
  /** Full classified variation, e.g. "Sicilian Defense: Najdorf Variation". */
  openingName: string | null;
  /** Classified opening family — the grouping key, e.g. "Sicilian Defense". */
  openingFamily: string | null;
  openingClassifiedAt: Date | null;
  userColor: 'white' | 'black' | null;
  userRating: number | null;
  opponentRating: number | null;
  clockPerPly: number[] | null;
  totalPlies: number | null;
  parsedMetadataAt: Date | null;
  /** The site's game id (`games.get` only; list queries omit it). Bot games are `bot:<uuid>`. */
  externalGameId?: string | null;
}

export function parseColor(v: unknown): 'white' | 'black' | null {
  return v === 'white' || v === 'black' ? v : null;
}

/**
 * Player names ordered by chess convention: White on the left. Falls back to
 * user-first when the user's color is unknown (e.g. unmatched PGN uploads).
 */
export function orderedPlayers(
  username: string,
  opponent: string,
  userColor: 'white' | 'black' | null,
): [string, string] {
  return userColor === 'black' ? [opponent, username] : [username, opponent];
}

function parseClockPerPly(v: unknown): number[] | null {
  if (!Array.isArray(v)) return null;
  const out: number[] = [];
  for (const item of v) {
    if (typeof item === 'number' && Number.isFinite(item)) out.push(item);
  }
  return out;
}

export function gameRecordFromJson(json: any): GameRecord {
  return {
    id: json.id as string,
    platform: json.platform as string,
    username: json.username as string,
    opponent: json.opponent as string,
    // List/insight queries omit `pgn` and `clock_per_ply` to keep the payload
    // small (full PGN is only needed for replay via getGame). Default to empty
    // so the light row shape still satisfies GameRecord.
    pgn: (json.pgn as string | null) ?? '',
    timeControl: (json.time_control as string | null) ?? null,
    rated: (json.rated as boolean | null) ?? false,
    result: (json.result as string | null) ?? null,
    playedAt: json.played_at ? new Date(json.played_at as string) : null,
    createdAt: new Date(json.created_at as string),
    analyzedAt: json.analyzed_at ? new Date(json.analyzed_at as string) : null,
    eco: (json.eco as string | null) ?? null,
    openingName: (json.opening_name as string | null) ?? null,
    openingFamily: (json.opening_family as string | null) ?? null,
    openingClassifiedAt: json.opening_classified_at
      ? new Date(json.opening_classified_at as string)
      : null,
    userColor: parseColor(json.user_color),
    userRating: (json.user_rating as number | null) ?? null,
    opponentRating: (json.opponent_rating as number | null) ?? null,
    clockPerPly: parseClockPerPly(json.clock_per_ply),
    totalPlies: (json.total_plies as number | null) ?? null,
    parsedMetadataAt: json.parsed_metadata_at ? new Date(json.parsed_metadata_at as string) : null,
    externalGameId: (json.external_game_id as string | null | undefined) ?? null,
  };
}

/** A game against one of the PatternChess bots (functions/_shared/rpc/bots.ts). */
export function isBotGame(game: Pick<GameRecord, 'externalGameId'>): boolean {
  return !!game.externalGameId?.startsWith('bot:');
}

export type GameOutcome = 'win' | 'loss' | 'draw';

/** chess.com per-player `result` codes that mean a draw. */
const CHESS_COM_DRAW_TERMS = new Set([
  'stalemate',
  'agreed',
  'repetition',
  'insufficient',
  '50move',
  'timevsinsufficient',
]);

/**
 * Resolve a game's result to the user's outcome. chess.com stores a per-player
 * status code (`win` / `resigned` / `timeout` / …); lichess and uploaded PGNs
 * store the PGN result (`1-0` / `0-1` / `1/2-1/2`), interpreted relative to the
 * user's color. Returns null when the result is unknown/in-progress (`*`).
 */
export function resolveOutcome(
  platform: string | null,
  result: string | null,
  userColor: 'white' | 'black' | null,
): GameOutcome | null {
  if (!result) return null;

  if (platform === 'chess.com') {
    if (result === 'win') return 'win';
    if (CHESS_COM_DRAW_TERMS.has(result)) return 'draw';
    return 'loss';
  }

  // lichess / uploaded PGN: PGN-format result, relative to the user's side.
  if (result === '1/2-1/2') return 'draw';
  if (result === '1-0') return userColor === 'white' ? 'win' : userColor === 'black' ? 'loss' : null;
  if (result === '0-1') return userColor === 'black' ? 'win' : userColor === 'white' ? 'loss' : null;

  // Defensive fallback for any other storage format.
  if (result === 'win') return 'win';
  if (result === 'loss' || result === 'lose') return 'loss';
  if (result === 'draw') return 'draw';
  return null;
}

