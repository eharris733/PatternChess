import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { AchievementsSection } from '../components/achievements/AchievementsSection';
import { useAchievements } from '../hooks/useAchievements';

export function AchievementsRoute() {
  // Visiting the page marks every unlock seen (the plan-done "New today" pills read the same set).
  const { markViewed } = useAchievements();
  useEffect(() => markViewed(), [markViewed]);
  return (
    <div className="max-w-3xl mx-auto flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        {/* A sidebar page since 2027-01-01 (B1), so no way back to the profile. */}
        <h1 className="heading-xl">Achievements</h1>
        <p className="text-text-primary text-sm">
          Earned by training. Collect each one's gold, share any you've unlocked, or see how you stack up on the{' '}
          <Link to="/leaderboards" className="underline">
            leaderboards
          </Link>
          .
        </p>
      </header>
      <AchievementsSection />
    </div>
  );
}
