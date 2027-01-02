import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { useBotProgress } from './useBotProgress';
import { useDueBlunders } from './useDueBlunders';
import { useUpcomingBlunders } from './useUpcomingBlunders';
import { useQuotaGuard } from './useDailyQuota';
import {
  CAMPAIGN_PATH,
  STOP_POSITIONS,
  onDoneStopsChange,
  pickStopPositions,
  readDoneStops,
  stopStatus,
  type StopStatus,
} from '../bots/campaign';
import { storyBotById } from '../bots/pathways';
import type { TrainingFocus } from '../routes/training/trainingFocus';
import { currentT } from '../i18n/useT';

/**
 * The campaign's tactics stops for this player (src/bots/campaign.ts): each
 * challenger's stop status, how many positions a stop drills, and `start`,
 * which opens /training on those positions (a `blunderIds` focus that comes
 * back to the campaign). `ready` is false while the positions load.
 */
export function useCampaignStops() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const signedIn = !!user;
  const progress = useBotProgress();
  const due = useDueBlunders();
  const upcoming = useUpcomingBlunders({ kind: 'tactic', limit: STOP_POSITIONS * 2 }, { enabled: signedIn });
  const { quota, guard } = useQuotaGuard();
  const [doneStops, setDoneStops] = useState(() => readDoneStops(user?.id));
  useEffect(() => {
    setDoneStops(readDoneStops(user?.id));
    return onDoneStopsChange(() => setDoneStops(readDoneStops(user?.id)));
  }, [user?.id]);

  const positions = useMemo(() => pickStopPositions(due.data ?? [], upcoming.data ?? []), [due.data, upcoming.data]);
  const played = useMemo(
    () => new Set((progress.data?.progress ?? []).filter((r) => r.wins + r.losses + r.draws > 0 || r.beaten_at).map((r) => r.bot_id)),
    [progress.data],
  );
  const ready = !signedIn || (!progress.isPending && due.isFetched && upcoming.isFetched && !quota.positions.pending);

  const statusOf = useCallback(
    (botId: string): StopStatus =>
      stopStatus(botId, {
        signedIn,
        doneStops,
        played: played.has(botId),
        available: positions.length,
        limitReached: quota.positions.locked,
      }),
    [signedIn, doneStops, played, positions.length, quota.positions.locked],
  );

  const start = useCallback(
    (botId: string) => {
      if (positions.length === 0 || !guard('positions')) return;
      const bot = storyBotById(botId);
      const t = currentT();
      const focus: TrainingFocus = {
        blunderIds: positions,
        focusLabel: bot ? t('campaign.stop.focus', { name: bot.name }) : undefined,
        returnTo: CAMPAIGN_PATH,
        campaignStop: botId,
      };
      navigate('/training', { state: focus });
    },
    [positions, guard, navigate],
  );

  return { ready, statusOf, start, count: positions.length };
}
