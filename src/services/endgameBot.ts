import type { Chess } from 'chess.js';
import { BOTS, type Bot } from '../bots/roster';
import { targetElo } from '../bots/strength';
import { STORY_BOTS, type StoryBot } from '../bots/pathways';
import type { OpponentMover } from '../state/endgamePlayoutStore';

/**
 * The /endgames opponent (2026-12-16 review, item 7): a Play bot about 200
 * above the player, the same rule /play's story challengers use
 * (`targetElo`), played through the /play engine path (`chooseStoryMove`:
 * Maia nets, styled, Stockfish-vetted above 2100). The card names the roster
 * villain nearest that rating; the player may pick Stockfish at full strength
 * or any character of the two /play stories instead (the ladder locks don't
 * apply here), remembered per user in localStorage.
 */

export const ENDGAME_BOT_OFFSET = 200;
/** Strength assumed when there is no rating yet (no rated games, no pick). */
export const ENDGAME_FALLBACK_RATING = 1500;

/** Someone to play an ending against. */
export interface Rival {
  id: string;
  name: string;
  /** One line about them; Stockfish's comes from the catalogs. */
  about: string;
  from: 'stockfish' | 'city' | 'story';
  style: Bot['style'];
}

export const STOCKFISH_ID = 'stockfish';
const STOCKFISH: Rival = { id: STOCKFISH_ID, name: 'Stockfish', about: '', from: 'stockfish', style: {} as Bot['style'] };
const villain = (b: Bot): Rival => ({ id: b.id, name: b.name, about: b.tagline, from: 'city', style: b.style });
const challenger = (b: StoryBot): Rival => ({ id: b.id, name: b.name, about: b.epithet, from: 'story', style: b.style });

/** Everyone you can pick, with the rating each plays at for a player rated `rating` (null = full strength). */
export function rivals(rating: number): { rival: Rival; elo: number | null }[] {
  return [
    { rival: STOCKFISH, elo: null },
    ...BOTS.map((b) => ({ rival: villain(b), elo: b.elo })),
    ...STORY_BOTS.map((b) => ({ rival: challenger(b), elo: targetElo(rating, b.offset) })),
  ];
}

const known = (id: string) => id === STOCKFISH_ID || [...BOTS, ...STORY_BOTS].some((b) => b.id === id);

export interface EndgameOpponent {
  bot: Rival;
  /** The rating it plays at: the target for the default, their own otherwise; null = full strength. */
  elo: number | null;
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

/** The story character every play-out defaults to (walkthrough P11: a face from the lore, not Checkham City). */
export const DEFAULT_ENDGAME_RIVAL_ID = 'graegan';

/** The default opponent for a player rated `rating`: the Graegan, playing at rating + 200. */
export function defaultEndgameOpponent(rating: number): EndgameOpponent {
  const elo = targetElo(rating, ENDGAME_BOT_OFFSET);
  const graegan = STORY_BOTS.find((b) => b.id === DEFAULT_ENDGAME_RIVAL_ID);
  return { bot: graegan ? challenger(graegan) : villain(nearestRosterBot(elo)), elo, isDefault: true };
}

/** The opponent for this play-out: the saved pick when it names a villain, else the default. */
export function endgameOpponent(rating: number, overrideId: string | null): EndgameOpponent {
  const def = defaultEndgameOpponent(rating);
  const pick = overrideId ? rivals(rating).find((r) => r.rival.id === overrideId) : undefined;
  if (!pick || pick.rival.id === def.bot.id) return def;
  return { bot: pick.rival, elo: pick.elo, isDefault: false };
}

const storageKey = (userId: string) => `pc:endgame-bot:${userId}`;

/** The saved villain id (null = the default). */
export function readEndgameBot(userId: string | null | undefined): string | null {
  if (!userId) return null;
  try {
    const id = localStorage.getItem(storageKey(userId));
    return id && known(id) ? id : null;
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
  // Stockfish replies itself: the play-out's engine answers when this returns no move.
  const { elo } = opp;
  if (elo == null) return async () => '';
  return async (fens: readonly string[], chess: Chess) => {
    const { chooseStoryMove } = await import('../bots/storyEngine');
    // The story engine reads only the style and the opening lines (none in an endgame).
    const asStory = { style: opp.bot.style, openings: [] } as Pick<StoryBot, 'style' | 'openings'> as StoryBot;
    return chooseStoryMove(asStory, elo, fens, chess);
  };
}

/** Fetch the net this opponent needs while the player looks at the board. */
export function preloadEndgameBot(opp: EndgameOpponent): void {
  const { elo } = opp;
  if (elo == null) return;
  void import('../bots/storyEngine').then((m) => m.preloadStoryEngine(elo)).catch(() => {});
}
