import story from './lord-of-the-board.json';
import { BOTS, isBotUnlocked as isLadderBotUnlocked, nextBot as nextLadderBot } from './roster';
import type { PlayStyle } from './maiaPolicy';
import type { QuoteKind } from './roster';

/**
 * Play has two pathways: the Checkham City ladder (src/bots/roster.json,
 * fixed-strength villains, also bundled by iOS) and The Lord of the Board,
 * a story by Kaleth (src/bots/lord-of-the-board.json, web only for now) whose
 * challengers play relative to the player's own rating (src/bots/strength.ts).
 *
 * Pure and shared by the client and the server (`bots.recordGame` enforces
 * the unlock rules with `isAnyBotUnlocked`).
 */

export type PathwayId = 'checkham-city' | 'lord-of-the-board';
export const PATHWAY_IDS: readonly PathwayId[] = ['checkham-city', 'lord-of-the-board'];

export function isPathwayId(v: unknown): v is PathwayId {
  return typeof v === 'string' && (PATHWAY_IDS as readonly string[]).includes(v);
}

export type SceneId =
  | 'portal'
  | 'village'
  | 'forest'
  | 'classroom'
  | 'night-woods'
  | 'sanctuary'
  | 'keep'
  | 'citadel'
  | 'radiance'
  | 'starfield'
  | 'chaos'
  | 'ninth-gate'
  | 'home';

export interface StoryBot {
  id: string;
  name: string;
  epithet: string;
  /** Rating relative to the player's (Lichess scale). */
  offset: number;
  color: string;
  scene: SceneId;
  /** No words: the bubble shows chittering, and a whisper plays instead of a voice. */
  silent?: boolean;
  style: PlayStyle;
  /** Opening lines in SAN, space separated, from move 1; the bot follows one while the game matches. */
  openings: string[];
  /** Kaleth's text (verbatim; `*word*` is emphasis). */
  intro: string;
  /** The reward line exactly as the story words it. */
  rewardText: string;
  /** The panel after the first win. */
  defeat: string;
  quotes: Record<QuoteKind, string[]>;
}

export interface StoryChapter {
  id: string;
  number: number;
  title: string;
  place: string;
  requiresSupporter?: boolean;
  botIds: string[];
}

export interface Story {
  id: 'lord-of-the-board';
  title: string;
  byline: string;
  hero: { id: string; name: string; tagline: string; quotes: Record<'win' | 'loss' | 'draw', string[]> };
  prologue: { scene: SceneId; title: string; text: string };
  chapters: StoryChapter[];
  interlude: { afterChapter: string; title: string; status: string };
  epilogue: { home: string; deal: string; dealDone: string };
  deal: { botId: string; positions: number; offeredAfter: string };
  bots: StoryBot[];
}

export const STORY: Story = story as Story;
export const STORY_BOTS: readonly StoryBot[] = STORY.bots;

/** Signed out, a guest may play the first challenger (nothing is saved). */
export const GUEST_STORY_BOTS = 1;

export function storyBotById(id: string): StoryBot | undefined {
  return STORY_BOTS.find((b) => b.id === id);
}

export function storyIndex(id: string): number {
  return STORY_BOTS.findIndex((b) => b.id === id);
}

export function chapterOf(id: string): StoryChapter | undefined {
  return STORY.chapters.find((c) => c.botIds.includes(id));
}

export function pathwayOfBot(id: string): PathwayId | null {
  if (BOTS.some((b) => b.id === id)) return 'checkham-city';
  if (storyBotById(id)) return 'lord-of-the-board';
  return null;
}

export type StoryLock = 'previous' | 'supporter' | null;

/**
 * Why a story challenger is closed, or null when open. The path is strictly
 * in order for everyone (supporters don't skip ahead); a chapter marked
 * `requiresSupporter` also needs Supporter perks.
 */
export function storyLock(id: string, beaten: ReadonlySet<string>, supporter: boolean): StoryLock {
  const i = storyIndex(id);
  if (i < 0) return 'previous';
  if (i > 0 && !beaten.has(STORY_BOTS[i - 1].id)) return 'previous';
  if (chapterOf(id)?.requiresSupporter && !supporter) return 'supporter';
  return null;
}

export function isStoryBotUnlocked(id: string, beaten: ReadonlySet<string>, supporter: boolean): boolean {
  return storyLock(id, beaten, supporter) === null;
}

/** The first challenger not yet beaten (null once Apollyon is down). */
export function nextStoryBot(beaten: ReadonlySet<string>): StoryBot | null {
  return STORY_BOTS.find((b) => !beaten.has(b.id)) ?? null;
}

/** Either pathway's rule for any bot id (the server's single check). */
export function isAnyBotUnlocked(id: string, beaten: ReadonlySet<string>, supporter: boolean): boolean {
  const p = pathwayOfBot(id);
  if (p === 'checkham-city') return isLadderBotUnlocked(id, beaten, supporter);
  if (p === 'lord-of-the-board') return isStoryBotUnlocked(id, beaten, supporter);
  return false;
}

export interface DealState {
  dealAcceptedAt: string | null;
  /** Lifetime positions solved (sum of times_correct, the leaderboard's "solved"). */
  solved: number;
}

/** Whether Apollyon's deal can be taken: Supporter, Lady Imatra beaten, Apollyon not yet beaten. */
export function dealOffered(beaten: ReadonlySet<string>, supporter: boolean): boolean {
  return supporter && beaten.has(STORY.deal.offeredAfter) && !beaten.has(STORY.deal.botId);
}

export function dealComplete(deal: DealState): boolean {
  return deal.dealAcceptedAt !== null && deal.solved >= STORY.deal.positions;
}

/**
 * The story challengers whose rewards are earned: every one beaten, plus
 * Apollyon once the deal is done. Only a duel or the deal earns these;
 * Supporter perks never do.
 */
export function storyRewardsEarned(beaten: ReadonlySet<string>, deal: DealState): Set<string> {
  const out = new Set(STORY_BOTS.filter((b) => beaten.has(b.id)).map((b) => b.id));
  if (dealComplete(deal)) out.add(STORY.deal.botId);
  return out;
}

/** A quote for the moment; `rand` in [0, 1). */
export function storyQuote(bot: Pick<StoryBot, 'quotes'>, kind: QuoteKind, rand = Math.random()): string {
  const list = bot.quotes[kind] ?? [];
  return list.length ? list[Math.floor(rand * list.length) % list.length] : '';
}

export function jamesQuote(kind: 'win' | 'loss' | 'draw', rand = Math.random()): string {
  const list = STORY.hero.quotes[kind];
  return list[Math.floor(rand * list.length) % list.length];
}

const LAST_PATHWAY_KEY = 'pc:play-pathway';

/** Remembers the pathway the player opened last (the plan's Play step follows it). */
export function rememberPathway(id: PathwayId): void {
  try {
    localStorage.setItem(LAST_PATHWAY_KEY, id);
  } catch {
    /* private mode */
  }
}

export function lastPathway(): PathwayId {
  try {
    const v = localStorage.getItem(LAST_PATHWAY_KEY);
    return isPathwayId(v) ? v : 'checkham-city';
  } catch {
    return 'checkham-city';
  }
}

/** The next opponent in the pathway played last (falls back to the other when it's finished). */
export function nextOpponent(beaten: ReadonlySet<string>, pathway: PathwayId = lastPathway()): { id: string; name: string } | null {
  const story = nextStoryBot(beaten);
  const ladder = nextLadderBot(beaten);
  const pick = pathway === 'lord-of-the-board' ? (story ?? ladder) : (ladder ?? story);
  return pick ? { id: pick.id, name: pick.name } : null;
}
