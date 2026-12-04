import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { useAuth } from '../../auth/useAuth';
import { useBotProgress } from '../../hooks/useBotProgress';
import { nextOpponent } from '../../bots/pathways';
import { getLatestGame } from '../../services/db/games';
import { track } from '../../lib/analytics';
import { useT } from '../../i18n/useT';

/**
 * What a free player can still do once a daily limit is reached (2026-11-30):
 * bots and game review have no limit, so the limit screens lead there instead
 * of ending the session. Shown by TrainingCompleteScreen (capped), the
 * daily-limit sheet and DailyLimitBanner.
 */
export function KeepPlayingFree({
  className,
  onNavigate,
  source,
}: {
  className?: string;
  /** Called before navigating (the sheet closes itself). */
  onNavigate?: () => void;
  /** Where it was shown, for analytics. */
  source: 'complete' | 'sheet' | 'banner';
}) {
  const t = useT();
  const navigate = useNavigate();
  const { user } = useAuth();
  const botProgress = useBotProgress();
  const villain = nextOpponent(new Set(botProgress.data?.beaten ?? []));
  const latest = useQuery({
    queryKey: ['games', 'latest', user?.id],
    queryFn: getLatestGame,
    enabled: !!user,
    staleTime: 60_000,
  });

  const go = (to: string, what: 'bot' | 'review') => {
    track('keep_playing_clicked', { what, source });
    onNavigate?.();
    navigate(to);
  };

  return (
    <div className={clsx('flex flex-col gap-2', className)} data-testid="keep-playing-free">
      <span className="label">{t('keepPlaying.title')}</span>
      <div className="flex flex-wrap gap-2 justify-center">
        <button type="button" className="btn-outline" onClick={() => go('/play', 'bot')} data-testid="keep-playing-bot">
          {villain ? t('keepPlaying.bot', { name: villain.name }) : t('keepPlaying.botAny')}
        </button>
        {latest.data && (
          <button
            type="button"
            className="btn-outline"
            onClick={() => go(`/review/${latest.data!.id}`, 'review')}
            data-testid="keep-playing-review"
          >
            {t('keepPlaying.review')}
          </button>
        )}
      </div>
    </div>
  );
}
