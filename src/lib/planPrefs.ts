/**
 * The player's own daily plan (2026-12-19 tester feedback, items 9 to 11):
 * which goals it has, in which order, and how many openings and endgames.
 * Stored in `profiles.daily_plan` (0028); NULL = the default plan. Pure,
 * shared with the server (`profile.update` validates with `sanitizePlanPrefs`)
 * and mirrored by the notifier's plan email.
 *
 * Blunders and games keep their own columns (`daily_positions_goal`,
 * `daily_games_goal`), read through `DailyGoals` (dailyGoal.ts).
 */
import type { FocusArea } from './onboardingQuestions';

/** The plan's goals. */
export type PlanStepId = 'train' | 'openings' | 'endgames' | 'lesson' | 'play';

/** The default order, before the player's focus moves one to the front. */
export const PLAN_STEP_ORDER: readonly PlanStepId[] = ['train', 'openings', 'endgames', 'lesson', 'play'];

export const OPENINGS_PER_DAY_RANGE = { min: 1, max: 20 } as const;
export const ENDGAMES_PER_DAY_RANGE = { min: 1, max: 10 } as const;

const BASE_LEVELS = ['casual', 'regular', 'serious', 'obsessed'] as const;
export type BaseLevel = (typeof BASE_LEVELS)[number];

export interface PlanPrefs {
  /** The goals the player kept, in their order (the lesson only shows while a course is followed). */
  order: PlanStepId[];
  openings?: number;
  endgames?: number;
  /** The level a hand-made plan started from: "Use the suggested plan" goes back to it. */
  base?: BaseLevel;
}

const isStep = (v: unknown): v is PlanStepId => PLAN_STEP_ORDER.includes(v as PlanStepId);

function count(v: unknown, range: { min: number; max: number }): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  return Math.min(range.max, Math.max(range.min, Math.round(v)));
}

/** Normalize a stored or client-sent plan; null when it has no goal at all. */
export function sanitizePlanPrefs(v: unknown): PlanPrefs | null {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const raw = v as Record<string, unknown>;
  const order = [...new Set(Array.isArray(raw.order) ? raw.order.filter(isStep) : [])];
  if (!order.some((s) => s !== 'lesson')) return null;
  const openings = count(raw.openings, OPENINGS_PER_DAY_RANGE);
  const endgames = count(raw.endgames, ENDGAMES_PER_DAY_RANGE);
  const base = BASE_LEVELS.find((l) => l === raw.base);
  return {
    order,
    ...(openings != null ? { openings } : {}),
    ...(endgames != null ? { endgames } : {}),
    ...(base ? { base } : {}),
  };
}

/**
 * The default order for a player's onboarding focus: what they picked goes
 * first, in the order they picked it. Tactics, converting and defending are
 * all trained in Blunders.
 */
export function defaultPlanOrder(focus: readonly FocusArea[] | null | undefined): PlanStepId[] {
  const picked = (focus ?? []).map((f): PlanStepId => (f === 'openings' || f === 'endgames' ? f : 'train'));
  return [...new Set([...picked, ...PLAN_STEP_ORDER])];
}

/** The plan's goals in order: the player's own, else the default for their focus. */
export function planOrder(prefs: PlanPrefs | null | undefined, focus: readonly FocusArea[] | null | undefined): PlanStepId[] {
  if (!prefs) return defaultPlanOrder(focus);
  if (prefs.order.includes('lesson')) return prefs.order;
  // A course followed after the plan was saved still shows, before Play.
  const at = prefs.order.indexOf('play');
  return at < 0 ? [...prefs.order, 'lesson'] : [...prefs.order.slice(0, at), 'lesson', ...prefs.order.slice(at)];
}

/** Whether the player took a goal out of the plan. */
export function stepRemoved(prefs: PlanPrefs | null | undefined, step: PlanStepId): boolean {
  return !!prefs && step !== 'lesson' && !prefs.order.includes(step);
}
