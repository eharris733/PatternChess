import type { Motif } from '../chess/motifs';

/**
 * Onboarding questions (2026-11-30): option ids, the motif groups each "what
 * loses you games" answer maps to, and the pure rule for the reveal line that
 * checks the answer against the player's own blunders. Shared by the client,
 * the `profile.update` validator and the `blunders.causeCounts` RPC.
 */

export const LOSS_CAUSES = [
  'hangingPieces',
  'missedTactics',
  'walkedIntoTactics',
  'openings',
  'endgames',
  'notSure',
] as const;
export type LossCause = (typeof LOSS_CAUSES)[number];
/** The causes the data can count (everything but "not sure"). */
export type CountedCause = Exclude<LossCause, 'notSure'>;
export const COUNTED_CAUSES: readonly CountedCause[] = [
  'hangingPieces',
  'missedTactics',
  'walkedIntoTactics',
  'openings',
  'endgames',
];

export const IMPROVEMENT_GOALS = ['ratingMilestone', 'stopThrowing', 'otbPrep', 'fun'] as const;
export type ImprovementGoal = (typeof IMPROVEMENT_GOALS)[number];

/**
 * "What do you want to work on most?" (web onboarding, 2026-12-16): up to
 * three. They order the plan's steps after Blunders and choose which course
 * to suggest; they never change the counts.
 */
export const FOCUS_AREAS = ['blunders', 'openings', 'endgames', 'tactics', 'converting', 'defending'] as const;
export type FocusArea = (typeof FOCUS_AREAS)[number];
export const MAX_FOCUS_AREAS = 3;

export const TARGET_TIME_CONTROLS = ['bullet', 'blitz', 'rapid', 'classical'] as const;
export type TargetTimeControl = (typeof TARGET_TIME_CONTROLS)[number];

/** "Where do you want your blitz rating?" */
export interface RatingTarget {
  tc: TargetTimeControl;
  rating: number;
  /** The rating when they set it, to show progress later. */
  from?: number;
}

/** Stored in `profiles.onboarding_answers` (JSON). */
export interface OnboardingAnswers {
  lossCause?: LossCause;
  goal?: ImprovementGoal;
  target?: RatingTarget;
  focus?: FocusArea[];
  v: 1;
}

function sanitizeTarget(v: unknown): RatingTarget | null {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const raw = v as Record<string, unknown>;
  if (!(TARGET_TIME_CONTROLS as readonly unknown[]).includes(raw.tc)) return null;
  const rating = typeof raw.rating === 'number' ? Math.round(raw.rating) : NaN;
  if (!Number.isFinite(rating) || rating < 100 || rating > 3500) return null;
  const out: RatingTarget = { tc: raw.tc as TargetTimeControl, rating };
  const from = typeof raw.from === 'number' ? Math.round(raw.from) : NaN;
  if (Number.isFinite(from) && from >= 100 && from <= 3500) out.from = from;
  return out;
}

/** Tactic rows tagged with any of these count toward a motif cause. */
export const CAUSE_MOTIFS: Readonly<Record<'hangingPieces' | 'missedTactics' | 'walkedIntoTactics', readonly Motif[]>> = {
  hangingPieces: ['leftPieceHanging', 'hangingPiece'],
  missedTactics: ['hangingPiece', 'missedMate', 'missedFork', 'missedSkewer', 'missedPin', 'missedDiscoveredAttack'],
  walkedIntoTactics: ['allowedMate', 'allowedFork', 'allowedSkewer', 'allowedPin', 'allowedDiscoveredAttack'],
};
/** Phase causes count tactic rows in that phase. */
export const CAUSE_PHASE = { openings: 'opening', endgames: 'endgame' } as const;

/**
 * Validate stored/submitted answers: unknown ids are dropped (never an error,
 * so an old client can't break a profile write). Null when nothing is left.
 */
export function sanitizeOnboardingAnswers(v: unknown): OnboardingAnswers | null {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const raw = v as Record<string, unknown>;
  const out: OnboardingAnswers = { v: 1 };
  if ((LOSS_CAUSES as readonly unknown[]).includes(raw.lossCause)) out.lossCause = raw.lossCause as LossCause;
  if ((IMPROVEMENT_GOALS as readonly unknown[]).includes(raw.goal)) out.goal = raw.goal as ImprovementGoal;
  const target = sanitizeTarget(raw.target);
  if (target) out.target = target;
  if (Array.isArray(raw.focus)) {
    const focus = [...new Set(raw.focus.filter((f): f is FocusArea => (FOCUS_AREAS as readonly unknown[]).includes(f)))];
    if (focus.length > 0) out.focus = focus.slice(0, MAX_FOCUS_AREAS);
  }
  return out.lossCause || out.goal || out.target || out.focus ? out : null;
}

/** Per-cause blunder counts (`blunders.causeCounts`); a row can count toward several causes. */
export interface CauseCounts {
  total: number;
  byCause: Record<CountedCause, number>;
}

export type CauseVerdict =
  | { kind: 'agree'; cause: CountedCause; count: number; total: number }
  | { kind: 'disagree'; cause: CountedCause; count: number; top: CountedCause; topCount: number; total: number }
  | { kind: 'top'; top: CountedCause; topCount: number; total: number }
  | { kind: 'none' };

/** An answer "agrees" when it is the biggest cause or at least this share of all blunders. */
export const AGREE_SHARE = 0.25;
/** Too few blunders say nothing about a habit: no verdict below this many. */
export const MIN_VERDICT_BLUNDERS = 8;

/**
 * The reveal line: does the player's answer match their games? It agrees when
 * the answered cause is the most common one (ties count) or covers at least
 * AGREE_SHARE of their blunders; otherwise it names the bigger leak. "Not
 * sure" (or no answer) names the biggest leak. Nothing to say under
 * MIN_VERDICT_BLUNDERS blunders.
 */
export function causeVerdict(answer: LossCause | null | undefined, counts: CauseCounts): CauseVerdict {
  if (counts.total < MIN_VERDICT_BLUNDERS) return { kind: 'none' };
  let top: CountedCause = COUNTED_CAUSES[0];
  for (const c of COUNTED_CAUSES) if (counts.byCause[c] > counts.byCause[top]) top = c;
  const topCount = counts.byCause[top];
  if (!answer || answer === 'notSure') {
    return topCount > 0 ? { kind: 'top', top, topCount, total: counts.total } : { kind: 'none' };
  }
  const count = counts.byCause[answer];
  if (count >= topCount || count >= AGREE_SHARE * counts.total) {
    return { kind: 'agree', cause: answer, count, total: counts.total };
  }
  return { kind: 'disagree', cause: answer, count, top, topCount, total: counts.total };
}
