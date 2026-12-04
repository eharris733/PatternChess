/**
 * Flair — an earned, cosmetic title a player can pin to their profile and
 * leaderboard rows. Every flair is unlocked by one achievement (single
 * progress source: src/lib/achievements.ts), grouped into tracks so it
 * rewards how consistently and how long you train, not only volume. The
 * supporter track is unlocked by the supporter tier instead (`SUPPORTER_UNLOCK`),
 * and an active supporter may wear any flair.
 *
 * `profiles.flair` stores the chosen id. Unlocks are checked client-side
 * (it's cosmetic); unknown ids are never rendered.
 */
import type { EvaluatedAchievement } from './achievements';

export type FlairTrack = 'consistency' | 'time' | 'skill' | 'supporter' | 'story';
export type FlairIcon = 'flame' | 'calendar' | 'clock' | 'opening' | 'endgame' | 'trophy' | 'heart' | 'portal';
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
  supporter: 'Supporter',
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
  /** Ever subscribed (`first_supported_at`); keeps Early Supporter after lapsing. */
  early: boolean;
}

export const FLAIR_TRACK_ORDER: readonly FlairTrack[] = ['supporter', 'consistency', 'time', 'skill', 'story'];

export const FLAIRS: readonly FlairDef[] = [
  { id: 'regular', title: 'Regular', track: 'consistency', icon: 'flame', tone: 'mistake', unlockedBy: 'streak-7' },
  { id: 'unstoppable', title: 'Unstoppable', track: 'consistency', icon: 'flame', tone: 'gold', unlockedBy: 'streak-30' },
  { id: 'clockwork', title: 'Clockwork', track: 'consistency', icon: 'calendar', tone: 'accent', unlockedBy: 'active-days-100' },
  { id: 'committed', title: 'Committed', track: 'time', icon: 'clock', tone: 'inaccuracy', unlockedBy: 'time-10h' },
  { id: 'grinder', title: 'Grinder', track: 'time', icon: 'clock', tone: 'gold', unlockedBy: 'time-50h' },
  { id: 'theorist', title: 'Theorist', track: 'skill', icon: 'opening', tone: 'correct', unlockedBy: 'opening-master-10' },
  { id: 'endgame-medic', title: 'Endgame Medic', track: 'skill', icon: 'endgame', tone: 'inaccuracy', unlockedBy: 'endgame-rescue-5' },
  { id: 'pattern-master', title: 'Pattern Master', track: 'skill', icon: 'trophy', tone: 'gold', unlockedBy: 'master-50' },
  { id: 'early-supporter', title: 'Early Supporter', track: 'supporter', icon: 'heart', tone: 'gold', unlockedBy: SUPPORTER_UNLOCK.early },
  { id: 'patron', title: 'Patron', track: 'supporter', icon: 'heart', tone: 'accent', unlockedBy: SUPPORTER_UNLOCK.active },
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
 * Each flair with its unlocking achievement's progress. Active supporters
 * unlock every flair except the story titles, which `storyEarned` (the
 * challengers whose rewards are earned) decides alone.
 */
export function evaluateFlairs(
  achievements: EvaluatedAchievement[],
  supporter: SupporterFlairStatus = { active: false, early: false },
  storyEarned: ReadonlySet<string> = new Set(),
): Array<FlairDef & { unlocked: boolean; requirement: EvaluatedAchievement | null }> {
  const byId = new Map(achievements.map((a) => [a.id, a]));
  return FLAIRS.map((f) => {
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
    return { ...f, requirement, unlocked: supporter.active || (requirement?.earned ?? false) };
  });
}
