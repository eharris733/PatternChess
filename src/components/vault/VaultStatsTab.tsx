import { CycleTimelineCard } from '../insights/CycleTimelineCard';
import { EndgameRescueCard } from '../insights/EndgameRescueCard';
import { RatingProgressCard } from '../insights/RatingProgressCard';
import { UpcomingEventsCard } from '../insights/UpcomingEventsCard';
import { MotifWeaknessCard } from '../insights/MotifWeaknessCard';
import { OpeningInsightsCard } from '../insights/OpeningInsightsCard';
import { PhaseBlunderCard } from '../insights/PhaseBlunderCard';
import { TimeManagementCard } from '../insights/TimeManagementCard';
import { TimeTroubleCard } from '../insights/TimeTroubleCard';
import { GameStateCard } from '../insights/GameStateCard';
import { StatStrip } from '../insights/StatStrip';

/**
 * Vault → Stats: the insight cards that used to sit under the plan on the
 * dashboard (2026-12-16 review, item 4). Today links here ("Your stats").
 * Each card renders nothing until it has data, and the spacing sits on the
 * rendered children, so a missing card never leaves a gap.
 */
export function VaultStatsTab() {
  return (
    <div className="flex flex-col gap-5">
      <StatStrip />
      <div
        className="columns-1 lg:columns-2 gap-5 [&>*]:mb-5 [&>*]:break-inside-avoid [&>*]:w-full"
        data-testid="dashboard-insights"
      >
        <CycleTimelineCard />
        <EndgameRescueCard />
        <RatingProgressCard />
        <UpcomingEventsCard />
        <MotifWeaknessCard />
        <OpeningInsightsCard />
        <PhaseBlunderCard />
        <TimeManagementCard />
        <TimeTroubleCard />
        <GameStateCard />
      </div>
    </div>
  );
}
