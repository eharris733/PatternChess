import { useCallback, useMemo, useState } from 'react';
import { useAuth } from '../auth/useAuth';
import { useBotProgress } from './useBotProgress';
import { effectiveRating } from '../bots/playerStrength';
import {
  defaultEndgameOpponent,
  ENDGAME_FALLBACK_RATING,
  endgameOpponent,
  readEndgameBot,
  writeEndgameBot,
  type EndgameOpponent,
} from '../services/endgameBot';

/**
 * The /endgames opponent for this player: the player's current strength
 * (`bots.progress`, the rating /play's challengers adapt to), the default
 * "you + 200" villain, and the saved pick. `choose(id)` saves a rival;
 * choosing the default one clears the pick.
 */
export function useEndgameOpponent(): {
  opponent: EndgameOpponent;
  defaultOpponent: EndgameOpponent;
  choose: (botId: string) => void;
  rating: number;
} {
  const { user } = useAuth();
  const progress = useBotProgress();
  const story = progress.data?.story;
  const rating =
    effectiveRating(story?.rating?.rating ?? null, story?.selfRating ?? null) ?? ENDGAME_FALLBACK_RATING;
  const [pick, setPick] = useState<string | null>(() => readEndgameBot(user?.id));
  const defaultOpponent = useMemo(() => defaultEndgameOpponent(rating), [rating]);
  const opponent = useMemo(() => endgameOpponent(rating, pick), [rating, pick]);
  const choose = useCallback(
    (botId: string) => {
      const next = botId === defaultOpponent.bot.id ? null : botId;
      writeEndgameBot(user?.id, next);
      setPick(next);
    },
    [defaultOpponent.bot.id, user?.id],
  );
  return { opponent, defaultOpponent, choose, rating };
}
