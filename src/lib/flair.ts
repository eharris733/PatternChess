/**
 * Flair — a cosmetic title a player can pin to their profile and
 * leaderboard rows, grouped into tracks. Since 2026-12-30 the consistency,
 * time and skill titles are bought with gold (src/lib/cosmeticShop.ts
 * FLAIR_PRICES; `unlockedBy` names the achievement that used to unlock each,
 * kept for grandfathering and the tile's theme). The supporter track is
 * unlocked by the barony (`SUPPORTER_UNLOCK`), the story track in the story.
 *
 * A sold title never repeats an achievement's name (audit 4.14: "Endgame
 * Medic" was both, so earning the achievement looked like owning the flair).
 *
 * `profiles.flair` stores the chosen id; the server refuses a sold title the
 * player doesn't own. Unknown ids are never rendered.
 */
import type { EvaluatedAchievement } from './achievements';
import { cosmeticPrice, shopKey } from './cosmeticShop';

export type FlairTrack = 'consistency' | 'time' | 'skill' | 'supporter' | 'story';
export type FlairIcon = 'flame' | 'calendar' | 'clock' | 'opening' | 'endgame' | 'trophy' | 'coin' | 'portal';
export type FlairTone = 'gold' | 'accent' | 'correct' | 'inaccuracy' | 'mistake';

export interface FlairDef {
  id: string;
  title: string;
  track: FlairTrack;
  icon: FlairIcon;
  tone: FlairTone;
  /** Achievement id that unlocks it, or a `SUPPORTER_UNLOCK` value. */
  unlockedBy: string;
}

export const FLAIR_TRACK_LABEL: Record<FlairTrack, string> = {
  consistency: 'Consistency',
  time: 'Time put in',
  skill: 'Skill',
  supporter: 'Baron',
  story: 'The Lord of the Board',
};

/**
 * Story titles: `story:<botId>` — beat that challenger in The Lord of the
 * Board (src/bots/pathways.ts `storyRewardsEarned`). Earned only; Supporter
 * perks never unlock them.
 */
export const STORY_UNLOCK_PREFIX = 'story:';

/** Unlocks for the supporter track: ever subscribed (kept after lapsing) / subscribed now. */
export const SUPPORTER_UNLOCK = { early: 'supporter:early', active: 'supporter:active' } as const;

export interface SupporterFlairStatus {
  /** Perks on now (`is_supporter`). */
  active: boolean;
  /** Ever subscribed (`first_supported_at`); keeps Founding Baron after lapsing. */
  early: boolean;
}

export const FLAIR_TRACK_ORDER: readonly FlairTrack[] = ['supporter', 'consistency', 'time', 'skill', 'story'];

export const FLAIRS: readonly FlairDef[] = [
  { id: 'regular', title: 'Regular', track: 'consistency', icon: 'flame', tone: 'mistake', unlockedBy: 'streak-7' },
  { id: 'unstoppable', title: 'Iron Will', track: 'consistency', icon: 'flame', tone: 'gold', unlockedBy: 'streak-30' },
  { id: 'clockwork', title: 'Metronome', track: 'consistency', icon: 'calendar', tone: 'accent', unlockedBy: 'active-days-100' },
  { id: 'committed', title: 'Steady Hand', track: 'time', icon: 'clock', tone: 'inaccuracy', unlockedBy: 'time-10h' },
  { id: 'grinder', title: 'Marathoner', track: 'time', icon: 'clock', tone: 'gold', unlockedBy: 'time-50h' },
  { id: 'theorist', title: 'Theorist', track: 'skill', icon: 'opening', tone: 'correct', unlockedBy: 'opening-master-10' },
  { id: 'endgame-medic', title: 'Escape Artist', track: 'skill', icon: 'endgame', tone: 'inaccuracy', unlockedBy: 'endgame-rescue-5' },
  { id: 'pattern-master', title: 'Pattern Seer', track: 'skill', icon: 'trophy', tone: 'gold', unlockedBy: 'master-50' },
  { id: 'early-supporter', title: 'Founding Baron', track: 'supporter', icon: 'coin', tone: 'gold', unlockedBy: SUPPORTER_UNLOCK.early },
  { id: 'patron', title: 'Baron', track: 'supporter', icon: 'coin', tone: 'accent', unlockedBy: SUPPORTER_UNLOCK.active },
  { id: 'adept', title: 'Adept', track: 'story', icon: 'portal', tone: 'correct', unlockedBy: 'story:loche' },
  { id: 'class-clown', title: 'Class Clown', track: 'story', icon: 'portal', tone: 'inaccuracy', unlockedBy: 'story:ida-valaris' },
  { id: 'hunter', title: 'Hunter', track: 'story', icon: 'portal', tone: 'mistake', unlockedBy: 'story:graegan' },
  { id: 'rebel', title: 'Rebel', track: 'story', icon: 'portal', tone: 'accent', unlockedBy: 'story:aeryn' },
  { id: 'liberator', title: 'Liberator', track: 'story', icon: 'portal', tone: 'correct', unlockedBy: 'story:lord-brun' },
  { id: 'ascendant', title: 'Ascendant', track: 'story', icon: 'portal', tone: 'gold', unlockedBy: 'story:malluk' },
  { id: 'avenger', title: 'Avenger', track: 'story', icon: 'portal', tone: 'mistake', unlockedBy: 'story:lady-imatra' },
  { id: 'lord-of-the-board', title: 'Lord of the Board', track: 'story', icon: 'portal', tone: 'gold', unlockedBy: 'story:apollyon' },
] as const;

export function flairById(id: string | null | undefined): FlairDef | null {
  if (!id) return null;
  return FLAIRS.find((f) => f.id === id) ?? null;
}

/**
 * Each flair and whether the player may wear it: a sold title once owned
 * (`owned`, the `cosmetics.owned` keys), a Baron title by the barony, a story
 * title once `storyEarned` (the challengers whose rewards are earned) has it.
 */
export function evaluateFlairs(
  achievements: EvaluatedAchievement[],
  supporter: SupporterFlairStatus = { active: false, early: false },
  storyEarned: ReadonlySet<string> = new Set(),
  owned: ReadonlySet<string> = new Set(),
): Array<FlairDef & { unlocked: boolean; requirement: EvaluatedAchievement | null; price: number | null }> {
  const byId = new Map(achievements.map((a) => [a.id, a]));
  return FLAIRS.map((f) => ({ ...flairState(f), price: cosmeticPrice('flair', f.id) }));

  function flairState(f: FlairDef): FlairDef & { unlocked: boolean; requirement: EvaluatedAchievement | null } {
    if (cosmeticPrice('flair', f.id) != null) {
      return { ...f, requirement: null, unlocked: owned.has(shopKey('flair', f.id)) };
    }
    if (f.unlockedBy.startsWith(STORY_UNLOCK_PREFIX)) {
      return { ...f, requirement: null, unlocked: storyEarned.has(f.unlockedBy.slice(STORY_UNLOCK_PREFIX.length)) };
    }
    if (f.unlockedBy === SUPPORTER_UNLOCK.early) {
      return { ...f, requirement: null, unlocked: supporter.early || supporter.active };
    }
    if (f.unlockedBy === SUPPORTER_UNLOCK.active) {
      return { ...f, requirement: null, unlocked: supporter.active };
    }
    const requirement = byId.get(f.unlockedBy) ?? null;
    return { ...f, requirement, unlocked: requirement?.earned ?? false };
  }
}
