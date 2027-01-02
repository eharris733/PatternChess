import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { PixelKnight } from './journey/pixels';
import { PLAN_KNIGHT } from '../lib/planKnights';
import { useAuth } from '../auth/useAuth';
import { supabaseService } from '../services/supabaseService';
import {
  COMMITMENT_LABEL,
  COMMITMENT_PRESETS,
  COMMITMENT_PRESET_ORDER,
  COMMITMENT_TAGLINE,
  DEFAULT_DAILY_GOALS,
  GAMES_PER_DAY_RANGE,
  POSITIONS_PER_DAY_RANGE,
  FREE_MAX_POSITIONS,
  goalsFor,
  needsSupporter,
  planSummaryParts,
  type CommitmentLevel,
  type DailyGoals,
  type PlanUnit,
} from '../lib/dailyGoal';
import type { PlanStepId } from '../lib/planPrefs';
import { useLabel, useT, type Translator } from '../i18n/useT';
import { useSupporter } from '../hooks/useSupporter';
import { openSupporterUnlock } from '../state/supporterUnlockStore';
import { LockIcon } from './icons/LockIcon';
import { track } from '../lib/analytics';
import { useSupporterPricing } from '../hooks/useSupporterPricing';
import { formatUsd } from '../lib/regionalPricing';

const UNIT_STEP: Record<PlanUnit, PlanStepId> = { positions: 'train', openings: 'openings', endgames: 'endgames', games: 'play' };

/** The whole day in the player's language: "10 blunders, 3 opening reviews, 2 endgames, 1 game". */
export function planSummaryText(goals: Pick<DailyGoals, 'positionsPerDay' | 'gamesPerDay' | 'openings' | 'endgames'> & { level?: CommitmentLevel }, t: Translator, steps?: readonly PlanStepId[]): string {
  return planSummaryParts(goals)
    .filter((p) => !steps || steps.includes(UNIT_STEP[p.unit]))
    .map((p) => t(`commitment.unit.${p.unit}`, { count: p.count }))
    .join(', ');
}

/**
 * Pick a commitment level (preset or custom). Saves on every change
 * (optimistic; reverts on failure) — used on the onboarding import screen and
 * in /profile. All labels come from src/lib/dailyGoal.ts.
 */
export function CommitmentPicker() {
  const { profile, updateProfileOptimistic } = useAuth();
  const t = useT();
  const label = useLabel();
  const { isSupporter, isPending: supporterPending } = useSupporter();
  // Goals past 20 are Supporter plans (dailyGoal.ts).
  const locked = (g: Pick<DailyGoals, 'level' | 'positionsPerDay'>) => !supporterPending && !isSupporter && needsSupporter(g);
  const maxPositions = isSupporter ? POSITIONS_PER_DAY_RANGE.max : FREE_MAX_POSITIONS;
  const askToUnlock = (level: CommitmentLevel) =>
    openSupporterUnlock({
      item: t('commitment.supporterPlan', { name: label('commitment', level, COMMITMENT_LABEL[level]) }),
      earnHint: t('commitment.freeMax', { count: FREE_MAX_POSITIONS }),
    });
  // The fifth stop (2026-12-31 audit): past the free plans, no daily limit, with its price.
  const pricing = useSupporterPricing().pricing;
  const fromPrice = t('commitment.unlimited.from', { amount: formatUsd(pricing.annual.perMonth) });
  const stored = profile?.dailyGoals ?? DEFAULT_DAILY_GOALS;
  const [goals, setGoals] = useState<DailyGoals>(stored);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setGoals(stored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored.level, stored.positionsPerDay, stored.gamesPerDay]);

  // A preset is the whole suggested plan; custom numbers keep the player's own goals and order.
  const save = (next: DailyGoals, keepPlan = false) => {
    const prev = goals;
    setGoals(next);
    setError(null);
    // The new plan reaches the whole app at once (the plan card, /training's
    // caps), so "Start today's plan" right after a pick runs the picked plan.
    void updateProfileOptimistic(keepPlan ? { dailyGoals: next } : { dailyGoals: next, planPrefs: null }, () =>
      supabaseService.updateDailyGoals(next, keepPlan || !profile?.planPrefs ? undefined : null),
    )
      .then(() =>
        track('daily_goal_updated', {
          commitment_level: next.level,
          positions_per_day: next.positionsPerDay,
          games_per_day: next.gamesPerDay,
        }),
      )
      .catch((err) => {
        console.warn('[commitment] save failed', err);
        setGoals(prev);
        setError(t('commitment.saveError'));
      });
  };

  // Custom numbers are drafted locally and saved on blur / Enter, so a field
  // can be cleared mid-edit without saving (and clamping) every keystroke.
  const [draft, setDraft] = useState({ positions: String(stored.positionsPerDay), games: String(stored.gamesPerDay) });
  useEffect(() => {
    setDraft({ positions: String(goals.positionsPerDay), games: String(goals.gamesPerDay) });
  }, [goals.positionsPerDay, goals.gamesPerDay]);
  const commitDraft = () => {
    const wanted = goalsFor('custom', {
      positionsPerDay: Number(draft.positions) || POSITIONS_PER_DAY_RANGE.min,
      gamesPerDay: Number(draft.games) || 0,
    });
    if (locked(wanted)) askToUnlock('custom');
    const next = { ...wanted, positionsPerDay: Math.min(wanted.positionsPerDay, maxPositions) };
    if (next.positionsPerDay !== goals.positionsPerDay || next.gamesPerDay !== goals.gamesPerDay) {
      save({ ...next, openings: goals.openings, endgames: goals.endgames }, true);
    }
    else setDraft({ positions: String(goals.positionsPerDay), games: String(goals.gamesPerDay) });
  };
  const onDraftKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
  };

  const pick = (level: CommitmentLevel) => {
    if (level === 'custom') {
      save(
        {
          ...goalsFor('custom', { ...goals, positionsPerDay: Math.min(goals.positionsPerDay, maxPositions) }),
          openings: goals.openings,
          endgames: goals.endgames,
        },
        true,
      );
      return;
    }
    const next = goalsFor(level);
    if (locked(next)) askToUnlock(level);
    else save(next);
  };

  const radio = (on: boolean) => (
    <span
      aria-hidden
      className="flex h-4 w-4 shrink-0 items-center justify-center border-2 border-text-primary bg-surface"
    >
      {on && <span className="h-2 w-2 bg-gold-dark" />}
    </span>
  );

  return (
    <div className="flex flex-col gap-2" data-testid="commitment-picker">
      <div className="panel panel-rows" role="group" aria-label={t('profile.dailyCommitment')}>
        {COMMITMENT_PRESET_ORDER.map((level) => {
          const p = COMMITMENT_PRESETS[level];
          const active = goals.level === level;
          const isLocked = !active && locked({ level, positionsPerDay: p.positionsPerDay });
          return (
            <button
              key={level}
              type="button"
              aria-pressed={active}
              data-testid={`commitment-${level}`}
              data-locked={isLocked || undefined}
              onClick={() => pick(level)}
              className={clsx('panel-row !min-h-0 !py-2.5', active && 'bg-gold-light/25')}
            >
              {radio(active)}
              <span className="shrink-0 border border-text-primary/40 bg-paper" aria-hidden data-testid={`commitment-knight-${level}`}>
                <PixelKnight equipped={PLAN_KNIGHT[level]} banner={false} className="h-10 w-10" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 font-semibold">
                  {isLocked && <LockIcon className="h-3.5 w-3.5 shrink-0" />}
                  <span className="truncate">{label('commitment', level, COMMITMENT_LABEL[level])}</span>
                </span>
                <span className="block truncate text-sm">{label('commitmentTagline', level, COMMITMENT_TAGLINE[level])}</span>
              </span>
              <span className="shrink-0 font-mono text-xs font-bold uppercase tabular-nums">
                {t('commitment.unit.positions', { count: p.positionsPerDay })}
              </span>
            </button>
          );
        })}
        {!isSupporter && !supporterPending && (
          <button
            type="button"
            data-testid="commitment-unlimited"
            onClick={() => {
              track('paywall_viewed', { surface: 'plan_unlimited' });
              openSupporterUnlock({
                item: t('commitment.unlimited.item'),
                earnHint: t('commitment.freeMax', { count: FREE_MAX_POSITIONS }),
              });
            }}
            className="panel-row !min-h-0 !py-2.5"
          >
            {radio(false)}
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1 font-semibold">
                <LockIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t('commitment.unlimited.name')}</span>
              </span>
              <span className="block truncate text-sm">{t('commitment.unlimited.tagline', { price: fromPrice, count: FREE_MAX_POSITIONS })}</span>
            </span>
            <span className="shrink-0 font-mono text-xs font-bold uppercase tabular-nums">{t('commitment.unlimited.short')}</span>
          </button>
        )}
        <div className={clsx(goals.level === 'custom' && 'bg-gold-light/25')}>
          <button
            type="button"
            aria-pressed={goals.level === 'custom'}
            onClick={() => pick('custom')}
            className="panel-row !min-h-0 !py-2.5"
            data-testid="commitment-custom"
          >
            {radio(goals.level === 'custom')}
            <span className="min-w-0 flex-1 truncate font-semibold">{label('commitment', 'custom', COMMITMENT_LABEL.custom)}</span>
          </button>
          {goals.level === 'custom' && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pb-3 pl-11 text-sm text-text-primary">
              <label className="flex items-center gap-2 whitespace-nowrap">
                <input
                  type="number"
                  className="input h-9 w-20"
                  min={POSITIONS_PER_DAY_RANGE.min}
                  max={maxPositions}
                  value={draft.positions}
                  onChange={(e) => setDraft((d) => ({ ...d, positions: e.target.value }))}
                  onBlur={commitDraft}
                  onKeyDown={onDraftKey}
                  aria-label={t('commitment.positionsPerDay')}
                />
                {t('commitment.positions')}
              </label>
              <label className="flex items-center gap-2 whitespace-nowrap">
                <input
                  type="number"
                  className="input h-9 w-20"
                  min={GAMES_PER_DAY_RANGE.min}
                  max={GAMES_PER_DAY_RANGE.max}
                  value={draft.games}
                  onChange={(e) => setDraft((d) => ({ ...d, games: e.target.value }))}
                  onBlur={commitDraft}
                  onKeyDown={onDraftKey}
                  aria-label={t('commitment.gamesPerDay')}
                />
                {t('commitment.gamesADay')}
              </label>
            </div>
          )}
        </div>
      </div>
      <p className="text-sm text-text-primary" data-testid="commitment-summary">
        {t('commitment.yourDay', { summary: planSummaryText(goals, t) })}
      </p>
      {error && <p className="text-incorrect text-sm">{error}</p>}
    </div>
  );
}
