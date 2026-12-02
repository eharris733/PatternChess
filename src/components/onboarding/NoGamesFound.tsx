import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth';
import { authService } from '../../services/authService';
import { ALL_TIME_CONTROLS, type TimeControlCategory } from '../../services/chessApiService';
import { useSyncStore } from '../../state/syncStore';
import { useOnboardingStore } from '../../state/onboardingStore';
import { GameTypePreferences } from '../GameTypePreferences';
import { PlatformLogo } from '../icons/PlatformLogos';
import { track } from '../../lib/analytics';
import { useT } from '../../i18n/useT';

/**
 * The import finished with zero games for this account (2026-12-01, from a
 * replay: a new Chess.com player picked Rapid + Blitz, rated only, got
 * "No blunders found yet" and an empty /training, and never drilled).
 * Names the accounts that were searched, lets the player widen the game
 * filters in place and search again, and links to the username settings.
 * Saving changed filters re-syncs through AuthProvider's profile effect;
 * unchanged filters run "Sync now".
 */
export function NoGamesFound({ testId = 'no-games-found' }: { testId?: string }) {
  const t = useT();
  const navigate = useNavigate();
  const { profile, refreshProfile } = useAuth();
  const triggerNow = useSyncStore((s) => s.triggerNow);
  // Bots sit behind the onboarding gate: step out of onboarding first.
  const dismissOnboarding = useOnboardingStore((s) => s.dismiss);
  const [ratedOnly, setRatedOnly] = useState(profile?.preferredRatedOnly ?? true);
  const [timeControls, setTimeControls] = useState<TimeControlCategory[]>(
    profile?.preferredTimeControls?.length ? profile.preferredTimeControls : [...ALL_TIME_CONTROLS],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  const sources = [
    ...(profile?.chesscomUsername ? [{ platform: 'chesscom' as const, username: profile.chesscomUsername }] : []),
    ...(profile?.lichessUsername ? [{ platform: 'lichess' as const, username: profile.lichessUsername }] : []),
  ];

  const toggle = (value: TimeControlCategory) =>
    setTimeControls((cur) => (cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value]));

  const searchAgain = async () => {
    if (!profile || saving || timeControls.length === 0) return;
    setSaving(true);
    setError(false);
    const same =
      ratedOnly === profile.preferredRatedOnly &&
      [...timeControls].sort().join(',') ===
        [...(profile.preferredTimeControls.length ? profile.preferredTimeControls : ALL_TIME_CONTROLS)].sort().join(',');
    track('no_games_search_again', { rated_only: ratedOnly, time_controls: timeControls.join(','), changed: !same });
    try {
      if (same) {
        await triggerNow(profile);
      } else {
        // The new filters change the sync fingerprint, so AuthProvider's
        // profile effect starts a fresh import once the profile reloads.
        await authService.updateProfile({ ...profile, preferredRatedOnly: ratedOnly, preferredTimeControls: timeControls });
        await refreshProfile();
      }
    } catch (e) {
      console.warn('[no-games] could not search again', e);
      setError(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 text-left" data-testid={testId}>
      <h1 className="heading-lg">{t('noGames.title')}</h1>
      <p className="text-text-primary">{t('noGames.body')}</p>
      {sources.length > 0 && (
        <div className="flex flex-wrap gap-3" data-testid="no-games-sources">
          {sources.map((s) => (
            <span key={s.platform} className="inline-flex items-center gap-1.5 text-sm text-text-primary">
              <PlatformLogo platform={s.platform} className="h-4 w-4" />
              {s.username}
            </span>
          ))}
        </div>
      )}
      <GameTypePreferences
        ratedOnly={ratedOnly}
        onRatedOnlyChange={setRatedOnly}
        timeControls={timeControls}
        onToggleTimeControl={toggle}
      />
      {error && <p className="text-incorrect text-sm">{t('onboarding.connect.saveError')}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn-primary"
          onClick={() => void searchAgain()}
          disabled={saving || timeControls.length === 0}
          data-testid="no-games-search-again"
        >
          {saving ? t('noGames.searching') : t('noGames.searchAgain')}
        </button>
        <button type="button" className="btn-outline" onClick={() => navigate('/profile#settings')}>
          {t('noGames.checkUsername')}
        </button>
        <button
          type="button"
          className="btn-outline"
          data-testid="no-games-play-bot"
          onClick={() => {
            dismissOnboarding();
            navigate('/play');
          }}
        >
          {t('noGames.playBot')}
        </button>
      </div>
    </div>
  );
}
