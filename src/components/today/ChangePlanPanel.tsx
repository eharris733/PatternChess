import { useState } from 'react';
import clsx from 'clsx';
import { useAuth } from '../../auth/useAuth';
import { useGoalLine } from '../../hooks/useGoalLine';
import { useLabel, useT } from '../../i18n/useT';
import {
  COMMITMENT_LABEL,
  COMMITMENT_MINUTES,
  COMMITMENT_PRESETS,
  levelForMinutes,
  type CommitmentPreset,
} from '../../lib/dailyGoal';
import { targetRange } from '../../lib/ratingTarget';
import { timeControlKey } from '../../lib/timeControlLabel';
import { saveOnboardingAnswers, updateDailyGoals } from '../../services/db/profiles';
import { supabaseService } from '../../services/supabaseService';
import type { TimeControlCategory } from '../../services/chessApiService';
import { planSummaryText } from '../CommitmentPicker';
import { track } from '../../lib/analytics';

const LEVELS: CommitmentPreset[] = ['casual', 'regular', 'serious', 'obsessed'];
const TIME_CONTROLS: TimeControlCategory[] = ['bullet', 'blitz', 'rapid', 'classical'];

/**
 * "Change my plan", offered on Today once the plan is done (2026-12-16
 * review, item 4): the onboarding's minutes slider, time controls and target
 * rating. Changes start tomorrow: today's plan stays done (useDailyPlan's
 * latch). The opening picks live on /openings.
 */
export function ChangePlanPanel({ onClose }: { onClose: () => void }) {
  const t = useT();
  const label = useLabel();
  const { profile, refreshProfile } = useAuth();
  const { line } = useGoalLine();
  const storedLevel = profile?.dailyGoals.level;
  const [level, setLevel] = useState<CommitmentPreset>(
    storedLevel && storedLevel !== 'custom' ? storedLevel : levelForMinutes(10),
  );
  const [tcs, setTcs] = useState<TimeControlCategory[]>(profile?.preferredTimeControls ?? []);
  const answers = profile?.onboardingAnswers ?? null;
  const targetTc = answers?.target?.tc ?? line?.tc ?? null;
  const current = line && line.tc === targetTc ? line.current : (answers?.target?.from ?? null);
  const range = current != null ? targetRange(current) : null;
  const [target, setTarget] = useState<number | null>(answers?.target?.rating ?? range?.start ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  const toggleTc = (tc: TimeControlCategory) =>
    setTcs((prev) => (prev.includes(tc) ? (prev.length > 1 ? prev.filter((x) => x !== tc) : prev) : [...prev, tc]));

  const save = async () => {
    if (!profile) return;
    setSaving(true);
    setError(false);
    try {
      const writes: Promise<unknown>[] = [];
      if (level !== storedLevel) writes.push(updateDailyGoals({ level, ...COMMITMENT_PRESETS[level] }));
      const sameTcs = [...tcs].sort().join(',') === [...profile.preferredTimeControls].sort().join(',');
      if (!sameTcs) writes.push(supabaseService.updateOwnProfile({ preferred_time_controls: tcs }));
      if (targetTc && target != null && target !== answers?.target?.rating) {
        writes.push(
          saveOnboardingAnswers({
            ...(answers ?? { v: 1 }),
            v: 1,
            target: { tc: targetTc, rating: target, ...(current != null ? { from: current } : {}) },
          }),
        );
      }
      await Promise.all(writes);
      track('plan_changed', { level, time_controls: tcs, target });
      await refreshProfile();
      onClose();
    } catch (e) {
      console.warn('[today] could not change the plan', e);
      setError(true);
    } finally {
      setSaving(false);
    }
  };

  const goals = COMMITMENT_PRESETS[level];
  return (
    <section className="card flex flex-col gap-4" data-testid="change-plan">
      <h2 className="heading-md">{t('changePlan.title')}</h2>

      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3">
          <span className="label">{t('changePlan.minutes')}</span>
          <span className="font-mono text-sm" data-testid="change-plan-level">
            {t('onb.minutes.value', { minutes: String(COMMITMENT_MINUTES[level]) })} · {label('commitment', level, COMMITMENT_LABEL[level])}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={LEVELS.length - 1}
          step={1}
          value={Math.max(0, LEVELS.indexOf(level))}
          onChange={(e) => setLevel(LEVELS[Number(e.target.value)])}
          className="w-full accent-gold-dark"
          aria-label={t('changePlan.minutes')}
          data-testid="change-plan-minutes"
        />
        <p className="text-sm text-text-primary">{planSummaryText({ ...goals, level }, t)}</p>
      </div>

      <div className="flex flex-col gap-2">
        <span className="label">{t('changePlan.timeControls')}</span>
        <div className="flex flex-wrap gap-2">
          {TIME_CONTROLS.map((tc) => (
            <button
              key={tc}
              type="button"
              aria-pressed={tcs.includes(tc)}
              onClick={() => toggleTc(tc)}
              className={clsx(
                'border-2 px-3 py-2 font-mono text-sm',
                tcs.includes(tc) ? 'border-gold-dark bg-accent/15' : 'border-text-primary bg-surface',
              )}
            >
              {t(timeControlKey(tc))}
            </button>
          ))}
        </div>
      </div>

      {range && targetTc && target != null && (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className="label">{t('changePlan.target', { tc: t(timeControlKey(targetTc)).toLowerCase() })}</span>
            <span className="font-mono text-sm tabular-nums" data-testid="change-plan-target">{String(target)}</span>
          </div>
          <input
            type="range"
            min={range.min}
            max={range.max}
            step={10}
            value={target}
            onChange={(e) => setTarget(Number(e.target.value))}
            className="w-full accent-gold-dark"
            aria-label={t('changePlan.target', { tc: t(timeControlKey(targetTc)).toLowerCase() })}
          />
        </div>
      )}

      <p className="text-sm text-text-primary">{t('changePlan.fromTomorrow')}</p>
      {error && (
        <p role="alert" className="text-sm text-incorrect">
          {t('changePlan.error')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={saving} onClick={() => void save()} data-testid="change-plan-save">
          {t('common.save')}
        </button>
        <button type="button" className="btn-outline" onClick={onClose}>
          {t('common.cancel')}
        </button>
      </div>
    </section>
  );
}
