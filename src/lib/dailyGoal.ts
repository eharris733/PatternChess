/**
 * Daily commitment — how many positions to train and games to play for the
 * day to count as "done" (plus the fixed opening and endgame steps below). Drives the dashboard daily-plan card and the
 * come-back-tomorrow streak loop. Stored per user on `profiles`
 * (commitment_level + daily_positions_goal + daily_games_goal, migration
 * 20261120130000); the presets below are the only label source.
 */

export type CommitmentLevel = 'casual' | 'regular' | 'serious' | 'obsessed' | 'custom';

export interface DailyGoals {
  level: CommitmentLevel;
  /** First-attempt drills (openings excluded) that complete the Train step. */
  positionsPerDay: number;
  /** Games played today (any synced platform) that complete the Play step. 0 hides the step. */
  gamesPerDay: number;
}

export type CommitmentPreset = Exclude<CommitmentLevel, 'custom'>;

/**
 * The four plans (onboarding overhaul, 2026-12-16): the stored ids stay
 * casual/regular/serious/obsessed, the names are Consistent / Improver /
 * Serious / Prodigy, and each one is a number of minutes a day (the
 * onboarding slider). What a plan asks for:
 *   Consistent  5 blunders, 1 opening, 1 endgame, 1 game
 *   Improver   10 blunders, 3 openings, 2 endgames, 1 game
 *   Serious    15 blunders, 3 openings, 2 endgames, 1 game
 *   Prodigy    20 blunders, 5 openings, 2 endgames, 2 games
 */
export const COMMITMENT_PRESETS: Record<CommitmentPreset, { positionsPerDay: number; gamesPerDay: number }> = {
  casual: { positionsPerDay: 5, gamesPerDay: 1 },
  regular: { positionsPerDay: 10, gamesPerDay: 1 },
  serious: { positionsPerDay: 15, gamesPerDay: 1 },
  obsessed: { positionsPerDay: 20, gamesPerDay: 2 },
};

/** Minutes a day each plan stands for (the onboarding slider: 5 / 10 / 15 / 20). */
export const COMMITMENT_MINUTES: Record<CommitmentPreset, number> = {
  casual: 5,
  regular: 10,
  serious: 15,
  obsessed: 20,
};

/** The plan for a minutes-a-day answer (nearest preset). */
export function levelForMinutes(minutes: number): CommitmentPreset {
  let best: CommitmentPreset = 'regular';
  for (const level of COMMITMENT_PRESET_ORDER) {
    if (Math.abs(COMMITMENT_MINUTES[level] - minutes) < Math.abs(COMMITMENT_MINUTES[best] - minutes)) best = level;
  }
  return best;
}

export const COMMITMENT_PRESET_ORDER: CommitmentPreset[] = ['casual', 'regular', 'serious', 'obsessed'];

export const COMMITMENT_LABEL: Record<CommitmentLevel, string> = {
  casual: 'Consistent',
  regular: 'Improver',
  serious: 'Serious',
  obsessed: 'Prodigy',
  custom: 'Custom',
};

/** One line per preset on what it gets you (CommitmentPicker). */
export const COMMITMENT_TAGLINE: Record<CommitmentPreset, string> = {
  casual: 'About 5 minutes a day.',
  regular: 'About 10 minutes a day.',
  serious: 'About 15 minutes a day.',
  obsessed: 'About 20 minutes a day.',
};

/**
 * Opening reviews the plan asks for per day (capped by the drills you have),
 * which is also free players' daily openings limit (dailyLimit.ts). Custom
 * plans get Improver's. Read it through `openingsPerDay(level)`.
 */
export const OPENINGS_BY_LEVEL: Record<CommitmentLevel, number> = {
  casual: 1,
  regular: 3,
  serious: 3,
  obsessed: 5,
  custom: 3,
};

/** The plan's opening reviews per day for a commitment level (missing = the default plan). */
export function openingsPerDay(level: CommitmentLevel | null | undefined): number {
  return OPENINGS_BY_LEVEL[level ?? 'regular'] ?? OPENINGS_BY_LEVEL.regular;
}

/** Endgame play-outs the plan asks for per day (capped by the endgames you have): 1 on Consistent, else 2. */
export const PLAYOUTS_BY_LEVEL: Record<CommitmentLevel, number> = {
  casual: 1,
  regular: 2,
  serious: 2,
  obsessed: 2,
  custom: 2,
};

/** The plan's endgame play-outs per day for a commitment level (missing = the default plan). */
export function playoutsPerDay(level: CommitmentLevel | null | undefined): number {
  return PLAYOUTS_BY_LEVEL[level ?? 'regular'] ?? PLAYOUTS_BY_LEVEL.regular;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The day's units in plan order, for a translated summary (`planSummary` is the English one). */
export type PlanUnit = 'positions' | 'openings' | 'endgames' | 'games';
export function planSummaryParts(
  goals: Pick<DailyGoals, 'positionsPerDay' | 'gamesPerDay'> & { level?: CommitmentLevel },
): { unit: PlanUnit; count: number }[] {
  const parts: { unit: PlanUnit; count: number }[] = [
    { unit: 'positions', count: goals.positionsPerDay },
    { unit: 'openings', count: openingsPerDay(goals.level) },
    { unit: 'endgames', count: playoutsPerDay(goals.level) },
  ];
  if (goals.gamesPerDay > 0) parts.push({ unit: 'games', count: goals.gamesPerDay });
  return parts;
}

/**
 * The whole day in one line, in plan order (Train → Openings → Endgames →
 * Play): "10 blunders, 5 opening reviews, 2 endgames, 1 game". The picker
 * and the plan card use it so a level always says what it asks for. The Train
 * goal is named "blunders" in copy ("Fix 10 blunders"); identifiers keep
 * "positions".
 */
export function planSummary(
  goals: Pick<DailyGoals, 'positionsPerDay' | 'gamesPerDay'> & { level?: CommitmentLevel },
): string {
  const parts = [
    plural(goals.positionsPerDay, 'blunder', 'blunders'),
    plural(openingsPerDay(goals.level), 'opening review', 'opening reviews'),
    plural(playoutsPerDay(goals.level), 'endgame', 'endgames'),
  ];
  if (goals.gamesPerDay > 0) parts.push(plural(goals.gamesPerDay, 'game', 'games'));
  return parts.join(', ');
}

/**
 * Free players' plans: all four presets (Prodigy's 20 blunders is the free
 * ceiling since 2026-12-16), or a custom goal up to 20 positions. Anything
 * bigger is a Supporter plan, and free players stop drilling for the day at their goal
 * (TrainingRoute's daily cap). The server enforces the same rule on writes
 * (profile.update), and `effectiveGoals` clamps a lapsed supporter's stored
 * plan on read.
 */
export const FREE_MAX_POSITIONS = 20;

/** Whether a plan needs Supporter perks. */
export function needsSupporter(goals: Pick<DailyGoals, 'level' | 'positionsPerDay'>): boolean {
  return goals.positionsPerDay > FREE_MAX_POSITIONS;
}

/** The plan that applies: the stored one, or the free cap of it for a player without perks. */
export function effectiveGoals(goals: DailyGoals, isSupporter: boolean): DailyGoals {
  if (isSupporter || !needsSupporter(goals)) return goals;
  return { ...goals, positionsPerDay: Math.min(goals.positionsPerDay, FREE_MAX_POSITIONS) };
}

/** Bounds match the profiles check constraints. */
export const POSITIONS_PER_DAY_RANGE = { min: 1, max: 100 } as const;
export const GAMES_PER_DAY_RANGE = { min: 0, max: 10 } as const;

/** Default for profiles that predate commitment levels. */
export const DEFAULT_DAILY_GOALS: DailyGoals = { level: 'regular', ...COMMITMENT_PRESETS.regular };

/** Kept for callers that only need the default position goal. */
export const DAILY_GOAL = DEFAULT_DAILY_GOALS.positionsPerDay;

export function isCommitmentLevel(v: unknown): v is CommitmentLevel {
  return v === 'casual' || v === 'regular' || v === 'serious' || v === 'obsessed' || v === 'custom';
}

function clampInt(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** Goals for a preset, or a clamped custom pair. */
export function goalsFor(
  level: CommitmentLevel,
  custom?: { positionsPerDay: number; gamesPerDay: number },
): DailyGoals {
  if (level !== 'custom') return { level, ...COMMITMENT_PRESETS[level] };
  const base = custom ?? COMMITMENT_PRESETS.regular;
  return {
    level,
    positionsPerDay: clampInt(base.positionsPerDay, POSITIONS_PER_DAY_RANGE.min, POSITIONS_PER_DAY_RANGE.max),
    gamesPerDay: clampInt(base.gamesPerDay, GAMES_PER_DAY_RANGE.min, GAMES_PER_DAY_RANGE.max),
  };
}

/** Parse the profiles columns, falling back to the default for missing/invalid values. */
export function dailyGoalsFromJson(json: {
  commitment_level?: unknown;
  daily_positions_goal?: unknown;
  daily_games_goal?: unknown;
}): DailyGoals {
  const level = isCommitmentLevel(json.commitment_level) ? json.commitment_level : DEFAULT_DAILY_GOALS.level;
  const positions = typeof json.daily_positions_goal === 'number' ? json.daily_positions_goal : null;
  const games = typeof json.daily_games_goal === 'number' ? json.daily_games_goal : null;
  if (positions == null || games == null) return goalsFor(level);
  // The stored numbers win (a preset retune never moves existing users);
  // keep the stored label rather than the 'custom' goalsFor stamps.
  return { ...goalsFor('custom', { positionsPerDay: positions, gamesPerDay: games }), level };
}

export interface DailyGoalProgress {
  done: number;
  goal: number;
  remaining: number;
  fraction: number;
  met: boolean;
}

export function dailyGoalProgress(done: number, goal: number = DAILY_GOAL): DailyGoalProgress {
  const safeGoal = Math.max(1, goal);
  const clampedDone = Math.max(0, done);
  return {
    done: clampedDone,
    goal: safeGoal,
    remaining: Math.max(0, safeGoal - clampedDone),
    fraction: Math.min(1, clampedDone / safeGoal),
    met: clampedDone >= safeGoal,
  };
}
