import type { AchievementIcon } from '../../lib/achievements';
import { TrophyIcon } from '../icons/TrophyIcon';
import { OpeningIcon } from '../icons/OpeningIcon';
import { EndgameIcon } from '../icons/EndgameIcon';
import { CourseIcon } from '../icons/CourseIcon';
import { ClockIcon } from '../icons/ClockIcon';
import { CalendarIcon } from '../icons/CalendarIcon';

/** Each achievement's tile icon (the trophy when it names none): /achievements and the dashboard's trophy case. */
export const ACHIEVEMENT_TILE_ICON: Record<AchievementIcon, typeof TrophyIcon> = {
  trophy: TrophyIcon,
  opening: OpeningIcon,
  endgame: EndgameIcon,
  course: CourseIcon,
  clock: ClockIcon,
  calendar: CalendarIcon,
};
