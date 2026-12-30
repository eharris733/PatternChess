import { describe, expect, it } from 'vitest';
import type { GameRecord } from '../models/gameRecord';
import { ratingProgressFromGames, totalEloGained } from './useRatingProgress';

let n = 0;
function game(platform: string, timeControl: string, rating: number, day: number, username = 'me', rated = true): GameRecord {
  n += 1;
  return {
    id: `g${String(n).padStart(4, '0')}`,
    platform,
    username,
    opponent: 'opp',
    pgn: '',
    timeControl,
    rated,
    result: null,
    playedAt: new Date(Date.UTC(2026, 6, 1) + day * 86_400_000),
    createdAt: new Date(),
    analyzedAt: null,
    eco: null,
    openingName: null,
    openingFamily: null,
    openingClassifiedAt: null,
    userColor: 'white',
    userRating: rating,
    opponentRating: null,
    clockPerPly: null,
    totalPlies: null,
    parsedMetadataAt: null,
  };
}

describe('ratingProgressFromGames', () => {
  it('draws one series per site rating pool, never a time_category bucket', () => {
    const games = [
      // chess.com 30-minute games are rapid; Daily is its own rating.
      game('chess.com', '1800', 1168, 1),
      game('chess.com', '1800', 1175, 2),
      game('chess.com', '1800', 1180, 3),
      game('chess.com', '1/86400', 1820, 4),
      game('chess.com', '1/86400', 1825, 5),
      game('chess.com', '1/86400', 1833, 6),
      // lichess 8+0 is rapid, not blitz.
      game('lichess', '480+0', 1700, 1),
      game('lichess', '480+0', 1705, 2),
      game('lichess', '480+0', 1712, 3),
    ];
    const progress = ratingProgressFromGames(games);
    const byPool = Object.fromEntries(progress.map((c) => [c.category, c.series.map((s) => [s.platform, s.startRating, s.latestRating])]));
    expect(byPool).toEqual({
      rapid: [
        ['lichess', 1700, 1712],
        ['chess.com', 1168, 1180],
      ],
      daily: [['chess.com', 1820, 1833]],
    });
    expect(totalEloGained(progress)).toBe(12 + 12 + 13);
  });

  it('starts a new account at its first settled game', () => {
    const ratings = [1500, 1652, 1741, 1705, 1760, 1731, 1745, 1752, 1740, 1755, 1762];
    const games = ratings.map((r, i) => game('lichess', '1800+0', r, i));
    const [classical] = ratingProgressFromGames(games);
    expect(classical.category).toBe('classical');
    expect(classical.series[0]).toMatchObject({ startRating: 1731, latestRating: 1762, delta: 31 });
    expect(classical.series[0].points).toHaveLength(6);
  });

  it('drops a series that has not settled yet', () => {
    const games = [437, 512, 640, 794].map((r, i) => game('chess.com', '600', r, i));
    expect(ratingProgressFromGames(games)).toEqual([]);
  });

  it('counts after joining, from a rating that settled before it', () => {
    const games = [1500, 1505, 1510, 1515, 1530].map((r, i) => game('lichess', '300+0', r, i));
    const [blitz] = ratingProgressFromGames(games, { joinedAt: new Date(Date.UTC(2026, 6, 3)) });
    expect(blitz.series[0]).toMatchObject({ startRating: 1510, latestRating: 1530, delta: 20 });
  });

  it('keeps two accounts on one site apart', () => {
    const games = [
      ...[400, 405, 410].map((r, i) => game('chess.com', '300', r, i, 'Old')),
      ...[1350, 1355, 1360].map((r, i) => game('chess.com', '300', r, i + 10, 'new')),
    ];
    const [blitz] = ratingProgressFromGames(games);
    expect(blitz.series.map((s) => [s.account, s.delta])).toEqual([
      ['new', 10],
      ['old', 10],
    ]);
    expect(new Set(blitz.series.map((s) => s.key)).size).toBe(2);
  });

  it('filters by the time-control preference a pool falls under', () => {
    const games = [
      ...[1820, 1825, 1833].map((r, i) => game('chess.com', '1/86400', r, i)),
      ...[1400, 1405, 1410].map((r, i) => game('lichess', '15+0', r, i)),
    ];
    expect(ratingProgressFromGames(games, { preferredCategories: ['classical'] }).map((c) => c.category)).toEqual(['daily']);
    expect(ratingProgressFromGames(games, { preferredCategories: ['bullet'] }).map((c) => c.category)).toEqual(['ultrabullet']);
  });
});
