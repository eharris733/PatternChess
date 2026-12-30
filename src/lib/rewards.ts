/**
 * Cosmetic rewards: the themes, piece sets and avatar items that path rungs
 * (and, since 2026-12-29, the armory gear the old avatar's story skins,
 * wings and crowns became: `gear`, earned only, granted by the server)
 * (/path, `PATH_RUNGS` in progression.ts) and a few achievements unlock, plus
 * a streak freeze at some rungs. Everything not listed here is free; an
 * active supporter has every reward. Unlocks are client-checked, like flair,
 * because they are cosmetic; the streak freeze is the one real grant and goes
 * through the server (`profile.claimPathReward`, which re-checks the rung).
 *
 * The reveal modal (src/components/rewards/RewardRevealHost.tsx) shows each
 * newly unlocked reward once, from a per-user seen-set.
 */
import type { AvatarPart } from './avatar';
import { AVATAR_OPTIONS, AVATAR_SKINS } from './avatar';
import { FLAIRS } from './flair';
import { ITEM_NAME } from './equipment';

const FLAIR_TITLE: Record<string, string> = Object.fromEntries(FLAIRS.map((f) => [f.id, f.title]));
import { BOARD_THEME_LABEL, type BoardTheme } from './themeIds';
import { PIECE_SET_INFO, type PieceSet } from './pieceSets';
import { BOARD_SKIN_LABEL, type BoardSkin } from './boardSkins';

export type RewardItem =
  | { kind: 'theme'; id: BoardTheme }
  | { kind: 'pieceSet'; id: PieceSet }
  | { kind: 'board'; id: BoardSkin }
  | { kind: 'avatar'; part: AvatarPart; id: string }
  | { kind: 'flair'; id: string }
  /** Armory gear (src/lib/equipment.ts `earned`), granted by the server (functions/_shared/earnedGear.ts). */
  | { kind: 'gear'; id: string }
  | { kind: 'streakFreeze' };

/**
 * `story`: beat this challenger in The Lord of the Board (src/bots/pathways.ts;
 * Apollyon's deal counts for him). `by` names them for hints. Story rewards
 * are earned only, never granted by Supporter perks.
 */
export type RewardUnlock = { rung: number } | { achievement: string } | { story: string; by: string };

export interface Reward {
  /** Stable id for the seen-set (never reuse one for a different item). */
  id: string;
  item: RewardItem;
  unlock: RewardUnlock;
}

export const REWARDS: readonly Reward[] = [
  { id: 'rung-10-walnut', item: { kind: 'theme', id: 'walnut' }, unlock: { rung: 10 } },
  { id: 'rung-25-chessnut', item: { kind: 'pieceSet', id: 'chessnut' }, unlock: { rung: 25 } },
  { id: 'rung-50-beanie', item: { kind: 'avatar', part: 'accessory', id: 'beanie' }, unlock: { rung: 50 } },
  { id: 'rung-50-freeze', item: { kind: 'streakFreeze' }, unlock: { rung: 50 } },
  { id: 'rung-100-tournament', item: { kind: 'theme', id: 'tournament' }, unlock: { rung: 100 } },
  { id: 'rung-200-fantasy', item: { kind: 'pieceSet', id: 'fantasy' }, unlock: { rung: 200 } },
  { id: 'rung-200-freeze', item: { kind: 'streakFreeze' }, unlock: { rung: 200 } },
  { id: 'rung-350-shades', item: { kind: 'avatar', part: 'accessory', id: 'shades' }, unlock: { rung: 350 } },
  { id: 'rung-350-sticker', item: { kind: 'pieceSet', id: 'sticker' }, unlock: { rung: 350 } },
  { id: 'rung-500-midnight', item: { kind: 'theme', id: 'midnight' }, unlock: { rung: 500 } },
  { id: 'rung-500-freeze', item: { kind: 'streakFreeze' }, unlock: { rung: 500 } },
  { id: 'rung-750-celtic', item: { kind: 'pieceSet', id: 'celtic' }, unlock: { rung: 750 } },
  { id: 'rung-1000-crown', item: { kind: 'gear', id: 'crown' }, unlock: { rung: 1000 } },
  { id: 'rung-1000-spatial', item: { kind: 'pieceSet', id: 'spatial' }, unlock: { rung: 1000 } },
  { id: 'ach-streak-7-eyepatch', item: { kind: 'avatar', part: 'accessory', id: 'eyepatch' }, unlock: { achievement: 'streak-7' } },
  { id: 'ach-streak-30-rose', item: { kind: 'theme', id: 'rose' }, unlock: { achievement: 'streak-30' } },
  { id: 'ach-opening-master-10-slate', item: { kind: 'theme', id: 'slate' }, unlock: { achievement: 'opening-master-10' } },
  { id: 'ach-master-50-rhosgfx', item: { kind: 'pieceSet', id: 'rhosgfx' }, unlock: { achievement: 'master-50' } },
  { id: 'ach-endgame-rescue-5-mohawk', item: { kind: 'avatar', part: 'hair', id: 'mohawk' }, unlock: { achievement: 'endgame-rescue-5' } },
  { id: 'ach-invite-1-pink', item: { kind: 'avatar', part: 'hairColor', id: 'pink' }, unlock: { achievement: 'invite-1' } },
  // The Lord of the Board (Kaleth's rewards, in story order; every piece set comes with its board).
  { id: 'story-radomir-rough-wooden', item: { kind: 'pieceSet', id: 'rough-wooden' }, unlock: { story: 'radomir', by: 'Radomir' } },
  { id: 'story-radomir-board', item: { kind: 'board', id: 'rough-wooden' }, unlock: { story: 'radomir', by: 'Radomir' } },
  { id: 'story-loche-adept', item: { kind: 'flair', id: 'adept' }, unlock: { story: 'loche', by: 'Loche' } },
  { id: 'story-ida-class-clown', item: { kind: 'flair', id: 'class-clown' }, unlock: { story: 'ida-valaris', by: 'Ida Valaris' } },
  { id: 'story-graegan-hunter', item: { kind: 'flair', id: 'hunter' }, unlock: { story: 'graegan', by: 'the Graegan' } },
  { id: 'story-graegan-cloak', item: { kind: 'gear', id: 'hunter-cloak' }, unlock: { story: 'graegan', by: 'the Graegan' } },
  { id: 'story-aeryn-rebel', item: { kind: 'flair', id: 'rebel' }, unlock: { story: 'aeryn', by: 'Aeryn' } },
  { id: 'story-aeryn-chivalric', item: { kind: 'pieceSet', id: 'chivalric' }, unlock: { story: 'aeryn', by: 'Aeryn' } },
  { id: 'story-aeryn-board', item: { kind: 'board', id: 'chivalric' }, unlock: { story: 'aeryn', by: 'Aeryn' } },
  { id: 'story-brun-liberator', item: { kind: 'flair', id: 'liberator' }, unlock: { story: 'lord-brun', by: 'Lord Brun' } },
  { id: 'story-brun-dallenhorn', item: { kind: 'pieceSet', id: 'dallenhorn' }, unlock: { story: 'lord-brun', by: 'Lord Brun' } },
  { id: 'story-brun-board', item: { kind: 'board', id: 'dallenhorn' }, unlock: { story: 'lord-brun', by: 'Lord Brun' } },
  { id: 'story-malluk-ascendant', item: { kind: 'flair', id: 'ascendant' }, unlock: { story: 'malluk', by: 'Malluk of Khy' } },
  { id: 'story-malluk-robe', item: { kind: 'gear', id: 'angelic-robe' }, unlock: { story: 'malluk', by: 'Malluk of Khy' } },
  { id: 'story-malluk-wings', item: { kind: 'gear', id: 'angel-wings' }, unlock: { story: 'malluk', by: 'Malluk of Khy' } },
  { id: 'story-imogen-ascendant-set', item: { kind: 'pieceSet', id: 'ascendant' }, unlock: { story: 'imogen', by: 'Imogen' } },
  { id: 'story-imogen-board', item: { kind: 'board', id: 'ascendant' }, unlock: { story: 'imogen', by: 'Imogen' } },
  { id: 'story-imatra-avenger', item: { kind: 'flair', id: 'avenger' }, unlock: { story: 'lady-imatra', by: 'Lady Imatra' } },
  { id: 'story-imatra-oathkeeper', item: { kind: 'gear', id: 'oathkeeper-armor' }, unlock: { story: 'lady-imatra', by: 'Lady Imatra' } },
  { id: 'story-imatra-chaos', item: { kind: 'pieceSet', id: 'chaos' }, unlock: { story: 'lady-imatra', by: 'Lady Imatra' } },
  { id: 'story-imatra-board', item: { kind: 'board', id: 'chaos' }, unlock: { story: 'lady-imatra', by: 'Lady Imatra' } },
  { id: 'story-apollyon-lord', item: { kind: 'flair', id: 'lord-of-the-board' }, unlock: { story: 'apollyon', by: 'Apollyon' } },
  { id: 'story-apollyon-crown', item: { kind: 'gear', id: 'dispossessed-crown' }, unlock: { story: 'apollyon', by: 'Apollyon' } },
  { id: 'story-apollyon-robe', item: { kind: 'gear', id: 'fallen-robe' }, unlock: { story: 'apollyon', by: 'Apollyon' } },
  { id: 'story-apollyon-wings', item: { kind: 'gear', id: 'fallen-wings' }, unlock: { story: 'apollyon', by: 'Apollyon' } },
];

/** Where locked story items lead. */
export const STORY_PATH = '/play/lord-of-the-board';

/** The story rewards one challenger gives. */
export function storyRewardsFor(botId: string): Reward[] {
  return REWARDS.filter((r) => 'story' in r.unlock && r.unlock.story === botId);
}

/** Whether an item is earned only in the story (so a lock leads there, never to checkout). */
export function isStoryItem(item: RewardItem): boolean {
  const gates = rewardsFor(item);
  return gates.length > 0 && gates.every((r) => 'story' in r.unlock);
}

/** Rungs that also bank a streak freeze (the server's claimPathReward list). */
export const FREEZE_RUNGS: readonly number[] = REWARDS.flatMap((r) =>
  r.item.kind === 'streakFreeze' && 'rung' in r.unlock ? [r.unlock.rung] : [],
);

export interface RewardState {
  /** Lifetime positions trained (the /path metric, usePathProgress().trained). */
  trained: number;
  /** Earned achievement ids. */
  achievements: ReadonlySet<string>;
  isSupporter: boolean;
  /** Story challengers whose rewards are earned (`storyRewardsEarned`); absent = not loaded. */
  story?: ReadonlySet<string>;
}

/**
 * Whether a reward is earned. Supporters have every path/achievement
 * cosmetic; a streak freeze is earned only by the rung, a story reward only
 * in the story.
 */
export function rewardUnlocked(reward: Reward, state: RewardState): boolean {
  const u = reward.unlock;
  if ('story' in u) return state.story?.has(u.story) ?? false;
  const earned = 'rung' in u ? state.trained >= u.rung : state.achievements.has(u.achievement);
  // A streak freeze and armory gear are earned only (gear has a perk; the server grants it).
  if (reward.item.kind === 'streakFreeze' || reward.item.kind === 'gear') return earned;
  return earned || state.isSupporter;
}

function sameItem(a: RewardItem, b: RewardItem): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'avatar' && b.kind === 'avatar') return a.part === b.part && a.id === b.id;
  if (a.kind === 'streakFreeze') return true;
  if (a.kind === 'flair' && b.kind === 'flair') return a.id === b.id;
  if (a.kind === 'gear' && b.kind === 'gear') return a.id === b.id;
  return (a as { id: string }).id === (b as { id: string }).id;
}

/** The rewards that grant this item (empty = free for everyone). */
export function rewardsFor(item: RewardItem): Reward[] {
  return REWARDS.filter((r) => sameItem(r.item, item));
}

/** Whether a cosmetic can be picked: free, or unlocked by any reward that grants it. */
export function itemAvailable(item: RewardItem, state: RewardState): boolean {
  const gates = rewardsFor(item);
  return gates.length === 0 || gates.some((r) => rewardUnlocked(r, state));
}

/** What unlocks a locked item, for "Unlocks at 100 positions" hints. */
export function unlockHint(item: RewardItem, achievementTitle: (id: string) => string | null): string | null {
  const gate = rewardsFor(item)[0];
  if (!gate) return null;
  if ('rung' in gate.unlock) return `Unlocks at ${gate.unlock.rung.toLocaleString()} positions trained`;
  if ('story' in gate.unlock) {
    return gate.unlock.story === 'apollyon' ? 'Beat Apollyon in The Lord of the Board, or take his deal' : `Beat ${gate.unlock.by} in The Lord of the Board`;
  }
  const title = achievementTitle(gate.unlock.achievement);
  return title ? `Unlocks with the ${title} achievement` : 'Unlocks with an achievement';
}

export function rewardsForRung(at: number): Reward[] {
  return REWARDS.filter((r) => 'rung' in r.unlock && r.unlock.rung === at);
}

/** Short player-facing name of the reward's item. */
export function rewardTitle(item: RewardItem): string {
  switch (item.kind) {
    case 'theme':
      return `${BOARD_THEME_LABEL[item.id]} theme`;
    case 'pieceSet':
      return `${PIECE_SET_INFO[item.id].label} pieces`;
    case 'board':
      return `${BOARD_SKIN_LABEL[item.id]} board`;
    case 'avatar': {
      const label = AVATAR_OPTIONS[item.part].find((o) => o.id === item.id)?.label ?? item.id;
      if (item.part === 'hairColor') return `${label} hair for your avatar`;
      if (item.part === 'hair') return `${label} hairstyle for your avatar`;
      if (item.part === 'outfit' && AVATAR_SKINS.has(item.id)) return `${label} skin for your avatar`;
      return `${label} for your avatar`;
    }
    case 'flair':
      return `The ${FLAIR_TITLE[item.id] ?? item.id} title`;
    case 'gear':
      return `${ITEM_NAME[item.id] ?? item.id} for your knight`;
    case 'streakFreeze':
      return 'A streak freeze';
  }
}
