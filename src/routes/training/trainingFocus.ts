import type { ContextFilter } from '../../chess/blunderContext';
import type { Motif } from '../../chess/motifs';
import type { Blunder, BlunderPhase, DrillKind } from '../../models/blunder';
import {
  PRACTICE_AHEAD_BATCH,
  PRACTICE_AHEAD_FILTER_POOL,
  type UpcomingParams,
} from '../../hooks/useUpcomingBlunders';
import type { Translator } from '../../i18n/useT';

/** Pages a focused session can send you back to. */
export type ReturnPath = '/openings' | '/endgames' | '/play/lord-of-the-board';

/** The "Back to …" label for a return page. */
export function returnLabel(path: ReturnPath, t?: Translator): string {
  if (path === '/openings') return t ? t('train.backToOpenings') : 'Back to Openings';
  if (path === '/play/lord-of-the-board') return t ? t('train.backToCampaign') : 'Back to the campaign';
  return t ? t('train.backToEndgames') : 'Back to Endgames';
}

/**
 * What a /training session drills: `location.state` from a deep link, or the
 * landing picker's choice (same shape). At most one filter is set in practice.
 */
export interface TrainingFocus {
  gameIds?: string[];
  contextFilter?: ContextFilter;
  phaseFilter?: BlunderPhase;
  motifFilter?: Motif;
  openingFilter?: string;
  openingColor?: 'white' | 'black' | null;
  openingLabel?: string;
  /** Only drills of this kind ("Review N due" on /openings, the plan's Openings step). */
  kindFilter?: DrillKind;
  /** Exactly these drills, due or not ("Drill these" / "Train" on /openings). */
  blunderIds?: string[];
  /** Banner label for a `blunderIds` session. */
  focusLabel?: string;
  /** Drill what's due next instead of what's due now ("Practice ahead"). */
  practiceAhead?: boolean;
  /**
   * Started from today's plan: the session drills what the step still needs
   * (for supporters too), then moves on to the next unfinished step by itself.
   * The Train step leaves opening drills to the Openings step.
   */
  planRun?: boolean;
  /** Where "Back to …" goes when the focus runs out. */
  returnTo?: ReturnPath;
  /**
   * A campaign tactics stop (src/bots/campaign.ts): the challenger whose duel
   * these positions open. Finishing the session marks the stop done, and the
   * complete screen leads on to the duel.
   */
  campaignStop?: string;
  /**
   * Drill these first, then the rest of the queue (onboarding's "Fix them
   * now"). Ordering only, never a filter, and never carried to the next session.
   */
  leadWith?: string[];
}

function isReturnPath(v: unknown): v is ReturnPath {
  return v === '/openings' || v === '/endgames' || v === '/play/lord-of-the-board';
}

/** Any filter that narrows the queue (practice-ahead alone is not a filter). */
export function hasFilter(f: TrainingFocus): boolean {
  return !!(
    f.contextFilter ||
    f.phaseFilter ||
    f.motifFilter ||
    f.openingFilter ||
    f.kindFilter ||
    f.blunderIds ||
    f.gameIds
  );
}

/**
 * The page a focused session belongs to: an explicit `returnTo`, else
 * inferred — opening reviews and a hand-picked set of opening drills come from
 * /openings, endgame drills from /endgames.
 */
export function returnPathFor(f: TrainingFocus, blunders: readonly Blunder[] | null = null): ReturnPath | null {
  if (isReturnPath(f.returnTo)) return f.returnTo;
  if (f.kindFilter === 'opening') return '/openings';
  if (f.kindFilter === 'endgame') return '/endgames';
  if (f.blunderIds && blunders && blunders.length > 0) {
    if (blunders.every((b) => b.kind === 'opening')) return '/openings';
    if (blunders.every((b) => b.kind === 'endgame')) return '/endgames';
  }
  return null;
}

/**
 * The focus "Keep training" continues with after a session: the same one, so
 * an openings session never drops into the main queue. A hand-picked set
 * (`blunderIds`) continues as its kind's reviews when it was all one kind
 * with a home page (opening → opening reviews, endgame → endgame positions);
 * a game's blunders and a mixed set go back to the picker (null).
 */
export function continueFocus(focus: TrainingFocus, blunders: readonly Blunder[] = []): TrainingFocus | null {
  // "Keep training" goes past the plan's ask, so it's no longer a plan run.
  const { planRun: _planRun, leadWith: _lead, campaignStop: _stop, ...f } = focus;
  if (f.gameIds) return null;
  // A tactics stop is done once: more training goes back to the picker.
  if (_stop) return null;
  if (f.blunderIds) {
    const back = returnPathFor(f, blunders);
    if (back === '/openings') return { kindFilter: 'opening', returnTo: back };
    if (back === '/endgames') return { phaseFilter: 'endgame', returnTo: back };
    return null;
  }
  if (!hasFilter(f) && !f.practiceAhead) return null;
  return { ...f };
}

/** The same focus, drilling what's due next. */
export function practiceAheadFocus(f: TrainingFocus): TrainingFocus {
  const { blunderIds: _ids, focusLabel: _label, gameIds: _games, leadWith: _lead, campaignStop: _stop, ...rest } = f;
  if (rest.returnTo === '/play/lord-of-the-board') delete rest.returnTo;
  return { ...rest, practiceAhead: true };
}

/** Filters only the client can apply (they need the blunders' games or motif tags). */
function needsClientFilter(f: TrainingFocus): boolean {
  return !!(f.motifFilter || f.openingFilter || f.contextFilter);
}

/**
 * Server query for a practice-ahead focus. Kind and phase narrow on the
 * server; motif / opening / situation narrow afterwards, so they fetch a
 * larger pool. Without a kind, opening drills stay out: they have their own
 * step in the plan and don't count toward "Train N positions".
 */
export function practiceAheadParams(f: TrainingFocus): Required<UpcomingParams> {
  return {
    kind: f.kindFilter ?? null,
    excludeKind: f.kindFilter ? null : 'opening',
    phase: f.phaseFilter ?? null,
    limit: needsClientFilter(f) ? PRACTICE_AHEAD_FILTER_POOL : PRACTICE_AHEAD_BATCH,
  };
}
