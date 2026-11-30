import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { authService } from '../services/authService';
import { fetchGameStatRowsFresh } from '../services/db/statRows';
import {
  HELP_RATING_THRESHOLD,
  feedbackDefaultsForRating,
  helpOn,
  ratingFromGames,
  type DrillFeedbackDefaults,
} from '../lib/feedbackDefaults';
import { SettingToggleCard } from './settings/SettingToggleCard';
import { useT } from '../i18n/useT';

const appliedKey = (uid: string) => `pc:feedback-defaults:${uid}`;

function readApplied(uid: string): boolean {
  try {
    return localStorage.getItem(appliedKey(uid)) === '1';
  } catch {
    return false;
  }
}

function markApplied(uid: string) {
  try {
    localStorage.setItem(appliedKey(uid), '1');
  } catch {
    // Private mode: the defaults may be offered again next onboarding visit; harmless.
  }
}

/**
 * Sets the three drill-feedback prefs once per account from the player's
 * rating (src/lib/feedbackDefaults.ts: under 1500 all help on, 1500+ off),
 * read from the imported games as soon as some have landed. Headless: the
 * multi-step onboarding runs it without a switch (the switch lives in
 * /profile and the drill gear).
 */
export function useRatingFeedbackDefaults(gamesImported: boolean) {
  const { profile, updateProfileOptimistic } = useAuth();
  const uid = profile?.id ?? null;
  const [applied, setApplied] = useState(() => (uid ? readApplied(uid) : false));

  const ratingQuery = useQuery({
    queryKey: ['games', 'onboardingRating', uid],
    queryFn: async () => ratingFromGames(await fetchGameStatRowsFresh()),
    enabled: !!uid && gamesImported,
    staleTime: Infinity,
  });
  const rating = ratingQuery.data ?? null;

  const write = (prefs: DrillFeedbackDefaults) => {
    if (!uid) return;
    markApplied(uid);
    setApplied(true);
    void updateProfileOptimistic(prefs, () => authService.updateTrainingPrefs(uid, prefs)).catch((err) =>
      console.warn('[onboarding] feedback prefs failed', err),
    );
  };

  // Once per account: the rating decides, unless the player already chose.
  useEffect(() => {
    if (!uid || applied || rating == null) return;
    write(feedbackDefaultsForRating(rating));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, applied, rating]);

  return { rating, write };
}

/** The rating defaults plus one switch for all three, with a line saying what it does. */
export function OnboardingFeedbackHelp({ gamesImported }: { gamesImported: boolean }) {
  const t = useT();
  const { profile } = useAuth();
  const { rating, write } = useRatingFeedbackDefaults(gamesImported);

  if (!profile) return null;
  const on = helpOn({
    autoplayRefutation: profile.autoplayRefutation,
    showAnswerOnMiss: profile.showAnswerOnMiss,
    revealBeforeSolve: profile.revealBeforeSolve,
  });
  const threshold = String(HELP_RATING_THRESHOLD);
  const byRating = rating != null && on === rating < HELP_RATING_THRESHOLD;
  const line = byRating
    ? t(on ? 'onboarding.help.under' : 'onboarding.help.over', { threshold })
    : t(on ? 'onboarding.help.on' : 'onboarding.help.off');

  return (
    <SettingToggleCard
      title={t('onboarding.help.title')}
      description={line}
      checked={on}
      onChange={(next) => write(feedbackDefaultsForRating(next ? 0 : HELP_RATING_THRESHOLD))}
      testId="onboarding-feedback-help"
    />
  );
}
