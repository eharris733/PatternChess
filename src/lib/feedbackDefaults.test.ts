import { describe, expect, it } from 'vitest';
import {
  HELP_RATING_THRESHOLD,
  feedbackDefaultsForRating,
  helpOn,
  ratingFromGames,
  ratingFromPerfs,
} from './feedbackDefaults';

describe('feedbackDefaultsForRating', () => {
  it('turns both post-miss helps on under 1500, never the game move', () => {
    expect(feedbackDefaultsForRating(1499)).toEqual({
      autoplayRefutation: true,
      showAnswerOnMiss: true,
      revealBeforeSolve: false,
    });
    expect(helpOn(feedbackDefaultsForRating(800))).toBe(true);
  });

  it('turns every help off from 1500', () => {
    expect(feedbackDefaultsForRating(HELP_RATING_THRESHOLD)).toEqual({
      autoplayRefutation: false,
      showAnswerOnMiss: false,
      revealBeforeSolve: false,
    });
    expect(helpOn(feedbackDefaultsForRating(2200))).toBe(false);
  });
});

describe('ratingFromPerfs', () => {
  it('takes the most-played category', () => {
    expect(ratingFromPerfs([{ rating: 1700, games: 12 }, { rating: 1350, games: 400 }])).toBe(1350);
  });

  it('is null without a rating', () => {
    expect(ratingFromPerfs([])).toBeNull();
    expect(ratingFromPerfs([{ rating: 0, games: 3 }])).toBeNull();
  });
});

describe('ratingFromGames', () => {
  const g = (time_control: string, user_rating: number | null, rated: boolean | null = true) => ({
    time_control,
    user_rating,
    rated,
  });

  it('uses the median rating of the most-played time control', () => {
    const games = [
      g('600+0', 1400), // rapid ×3
      g('900+10', 1450),
      g('600+5', 1500),
      g('180+0', 1900), // blitz ×2
      g('300+0', 1950),
    ];
    expect(ratingFromGames(games)).toBe(1450);
  });

  it('averages the middle two for an even count', () => {
    expect(ratingFromGames([g('180+2', 1400), g('180+2', 1600)])).toBe(1500);
  });

  it('prefers rated games and falls back to unrated ones', () => {
    expect(ratingFromGames([g('60+0', 900, false), g('60+0', 950, false), g('600+0', 1600, true)])).toBe(1600);
    expect(ratingFromGames([g('60+0', 900, false)])).toBe(900);
  });

  it('is null without ratings or a known time control', () => {
    expect(ratingFromGames([])).toBeNull();
    expect(ratingFromGames([g('600+0', null), g('-', 1500)])).toBeNull();
  });
});
