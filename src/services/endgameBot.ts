import type { Chess } from 'chess.js';
import { BOTS, botById, type Bot } from '../bots/roster';
import { targetElo } from '../bots/strength';
import type { StoryBot } from '../bots/pathways';
import type { OpponentMover } from '../state/endgamePlayoutStore';

/**
 * The /endgames opponent (2026-12-16 review, item 7): a Play bot about 200
 * above the player, the same rule /play's story challengers use
 * (`targetElo`), played through the /play engine path (`chooseStoryMove`:
 * Maia nets, styled, Stockfish-vetted above 2100). The card names the roster
 * villain nearest that rating; the player may pick any villain instead (the
 * ladder locks don't apply here), remembered per user in localStorage.
 */

export const ENDGAME_BOT_OFFSET = 200;
/** Strength assumed when there is no rating yet (no rated games, no pick). */
export const ENDGAME_FALLBACK_RATING = 1500;

export interface EndgameOpponent {
  bot: Bot;
  /** The rating it plays at: the target for the default, the villain's own otherwise. */
  elo: number;
  /** True for the default "you + 200" pick. */
  isDefault: boolean;
}

/** The roster villain nearest `elo`; a tie goes to the stronger one. */
export function nearestRosterBot(elo: number, bots: readonly Bot[] = BOTS): Bot {
  let best = bots[0];
  for (const b of bots) {
    const d = Math.abs(b.elo - elo);
    const bestD = Math.abs(best.elo - elo);
    if (d < bestD || (d === bestD && b.elo > best.elo)) best = b;
  }
  return best;
}

/** The default opponent for a player rated `rating`: nearest villain, playing at rating + 200. */
export function defaultEndgameOpponent(rating: number): EndgameOpponent {
  const elo = targetElo(rating, ENDGAME_BOT_OFFSET);
  return { bot: nearestRosterBot(elo), elo, isDefault: true };
}

/** The opponent for this play-out: the saved pick when it names a villain, else the default. */
export function endgameOpponent(rating: number, overrideId: string | null): EndgameOpponent {
  const def = defaultEndgameOpponent(rating);
  const pick = overrideId ? botById(overrideId) : undefined;
  if (!pick || pick.id === def.bot.id) return def;
  return { bot: pick, elo: pick.elo, isDefault: false };
}

const storageKey = (userId: string) => `pc:endgame-bot:${userId}`;

/** The saved villain id (null = the default). */
export function readEndgameBot(userId: string | null | undefined): string | null {
  if (!userId) return null;
  try {
    const id = localStorage.getItem(storageKey(userId));
    return id && botById(id) ? id : null;
  } catch {
    return null;
  }
}

/** Save the pick; null (or the default villain) clears it. */
export function writeEndgameBot(userId: string | null | undefined, botId: string | null): void {
  if (!userId) return;
  try {
    if (botId) localStorage.setItem(storageKey(userId), botId);
    else localStorage.removeItem(storageKey(userId));
  } catch {
    // storage blocked: this visit only
  }
}

/** The play-out's reply function for `opp` (loads the bot engine lazily). */
export function endgameBotMover(opp: EndgameOpponent): OpponentMover {
  return async (fens: readonly string[], chess: Chess) => {
    const { chooseStoryMove } = await import('../bots/storyEngine');
    // The story engine reads only the style and the opening lines (none in an endgame).
    const asStory = { style: opp.bot.style, openings: [] } as Pick<StoryBot, 'style' | 'openings'> as StoryBot;
    return chooseStoryMove(asStory, opp.elo, fens, chess);
  };
}

/** Fetch the net this opponent needs while the player looks at the board. */
export function preloadEndgameBot(opp: EndgameOpponent): void {
  void import('../bots/storyEngine').then((m) => m.preloadStoryEngine(opp.elo)).catch(() => {});
}
