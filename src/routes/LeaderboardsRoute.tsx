import { InviteCard } from '../components/achievements/InviteCard';
import { LeaderboardPanel } from '../components/achievements/LeaderboardPanel';
import { useT } from '../i18n/useT';

export function LeaderboardsRoute() {
  const t = useT();
  return (
    <div className="max-w-3xl mx-auto flex flex-col gap-6">
      <LeaderboardPanel heading={<h1 className="heading-xl">{t('leaderboard.title')}</h1>} />
      <InviteCard />
    </div>
  );
}
