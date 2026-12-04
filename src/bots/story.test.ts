import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { BOTS } from './roster';
import {
  PATHWAY_IDS,
  STORY,
  STORY_BOTS,
  dealComplete,
  dealOffered,
  isAnyBotUnlocked,
  nextStoryBot,
  storyLock,
  storyRewardsEarned,
} from './pathways';
import { ELO_MAX, ELO_MIN, engineFor, styleAt, targetElo, vetMove } from './strength';
import { chesscomToLichess, currentRating, effectiveRating } from './playerStrength';
import { bookMove } from './openingBook';

const ids = STORY_BOTS.map((b) => b.id);

describe('story data', () => {
  it('has ten challengers with Kaleth’s offsets, Apollyon at +600', () => {
    expect(STORY_BOTS.map((b) => b.offset)).toEqual([-400, -300, -200, -100, 0, 100, 200, 300, 400, 600]);
    expect(STORY.chapters.flatMap((c) => c.botIds)).toEqual(ids);
  });

  it('never reuses a Checkham id or a pathway slug as a bot id', () => {
    const all = [...BOTS.map((b) => b.id), ...ids];
    expect(new Set(all).size).toBe(all.length);
    for (const p of PATHWAY_IDS) expect(all).not.toContain(p);
  });

  it('every opening line is legal SAN, exactly as chess.js writes it', () => {
    for (const bot of STORY_BOTS) {
      for (const line of bot.openings) {
        const c = new Chess();
        for (const san of line.split(' ')) expect(c.move(san).san, `${bot.id}: ${line}`).toBe(san);
      }
    }
  });

  it('every challenger has lines for every moment', () => {
    for (const bot of STORY_BOTS) {
      for (const kind of ['greet', 'check', 'botCapture', 'yourCapture', 'win', 'loss', 'draw'] as const) {
        expect(bot.quotes[kind].length, `${bot.id} ${kind}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('story unlocks', () => {
  it('runs strictly in order', () => {
    expect(storyLock(ids[0], new Set(), false)).toBeNull();
    expect(storyLock(ids[1], new Set(), true)).toBe('previous');
    expect(storyLock(ids[1], new Set([ids[0]]), false)).toBeNull();
  });

  it('puts chapter two behind Supporter, and Supporter never skips', () => {
    const ch1 = new Set(ids.slice(0, 4));
    expect(storyLock(ids[4], ch1, false)).toBe('supporter');
    expect(storyLock(ids[4], ch1, true)).toBeNull();
    expect(storyLock(ids[5], ch1, true)).toBe('previous');
  });

  it('dispatches per pathway', () => {
    expect(isAnyBotUnlocked(BOTS[1].id, new Set(), false)).toBe(true);
    expect(isAnyBotUnlocked(ids[1], new Set(), false)).toBe(false);
    expect(isAnyBotUnlocked('nobody', new Set(), true)).toBe(false);
  });

  it('names the next challenger', () => {
    expect(nextStoryBot(new Set())?.id).toBe(ids[0]);
    expect(nextStoryBot(new Set(ids))).toBeNull();
  });
});

describe('Apollyon’s deal', () => {
  const pastImatra = new Set(ids.slice(0, 9));
  it('is offered to a supporter past Lady Imatra who hasn’t beaten Apollyon', () => {
    expect(dealOffered(pastImatra, true)).toBe(true);
    expect(dealOffered(pastImatra, false)).toBe(false);
    expect(dealOffered(new Set(ids.slice(0, 8)), true)).toBe(false);
    expect(dealOffered(new Set(ids), true)).toBe(false);
  });

  it('pays out at 3000 lifetime positions solved', () => {
    expect(dealComplete({ dealAcceptedAt: null, solved: 9999 })).toBe(false);
    expect(dealComplete({ dealAcceptedAt: '2026-12-01', solved: 2999 })).toBe(false);
    expect(dealComplete({ dealAcceptedAt: '2026-12-01', solved: 3000 })).toBe(true);
    expect(storyRewardsEarned(pastImatra, { dealAcceptedAt: '2026-12-01', solved: 3000 }).has('apollyon')).toBe(true);
    expect(storyRewardsEarned(pastImatra, { dealAcceptedAt: null, solved: 0 }).has('apollyon')).toBe(false);
  });
});

describe('adaptive strength', () => {
  it('targets the player plus the offset, clamped', () => {
    expect(targetElo(1500, -400)).toBe(1100);
    expect(targetElo(1500, 600)).toBe(2100);
    expect(targetElo(500, -400)).toBe(ELO_MIN);
    expect(targetElo(2900, 600)).toBe(ELO_MAX);
  });

  it('uses slips under 1100, the nearest net to 1900, sharpening to 2100, then the engine vet', () => {
    expect(engineFor(600)).toMatchObject({ net: 1100, blunderRate: 0.15, sharpnessMul: 0.55, vet: null });
    expect(engineFor(1450)).toMatchObject({ net: 1400, blunderRate: 0, vet: null });
    expect(engineFor(1800).net).toBe(1700);
    expect(engineFor(1800).sharpnessMul).toBeCloseTo(1.3);
    expect(engineFor(2100)).toMatchObject({ net: 1900, vet: null });
    expect(engineFor(2100).sharpnessMul).toBeCloseTo(1.6);
    const v = engineFor(2500).vet!;
    expect(v.tolCp).toBeLessThan(engineFor(2200).vet!.tolCp);
    expect(engineFor(2900).vet!.tolCp).toBeLessThan(v.tolCp);
  });

  it('keeps a bot’s own slip rate at any strength', () => {
    expect(styleAt({ sharpness: 1, blunderRate: 0.02 }, engineFor(2300)).blunderRate).toBe(0.02);
    expect(styleAt({ sharpness: 1.2 }, engineFor(700)).sharpness).toBeLessThan(1.2);
  });

  it('vets the bot’s favourite among moves near the best', () => {
    const lines = [
      { move: 'e2e4', cp: 40 },
      { move: 'd2d4', cp: 30 },
      { move: 'g2g4', cp: -150 },
    ];
    const dist = new Map([
      ['g2g4', 0.9],
      ['d2d4', 0.1],
    ]);
    expect(vetMove(dist, lines, 20, 0.5)).toBe('d2d4');
    expect(vetMove(new Map([['g2g4', 1]]), lines, 20, 0.5)).toBe('e2e4');
    expect(vetMove(dist, [], 20, 0.5)).toBeNull();
  });
});

describe('player strength', () => {
  it('converts chess.com to the Lichess scale', () => {
    expect(chesscomToLichess(800)).toBe(1300);
    expect(chesscomToLichess(1000)).toBe(1450);
    expect(chesscomToLichess(2800)).toBe(2800);
  });

  it('takes the median of the most-played recent series', () => {
    const row = (platform: string, user_rating: number, day: number, category = 'blitz') => ({
      platform,
      category,
      user_rating,
      played_at: `2026-11-${String(day).padStart(2, '0')}T00:00:00.000Z`,
    });
    const r = currentRating([row('lichess', 1500, 1), row('lichess', 1520, 2), row('lichess', 1600, 3), row('chess.com', 900, 20, 'rapid')]);
    expect(r).toMatchObject({ rating: 1520, platform: 'lichess', category: 'blitz' });
    expect(currentRating([])).toBeNull();
    expect(currentRating([row('pgn', 1500, 1)])).toBeNull();
  });

  it('prefers games over the self rating', () => {
    expect(effectiveRating(1700, 1200)).toBe(1700);
    expect(effectiveRating(null, 1200)).toBe(1200);
    expect(effectiveRating(null, null)).toBeNull();
  });
});

describe('opening book', () => {
  const lines = ['e4 e5 f4 exf4', 'e4 e5 d4 exd4', 'd4 e5'];
  it('follows a matching line, else nothing', () => {
    expect(bookMove([], lines, 0)).toBe('e4');
    expect(bookMove(['e4', 'e5'], lines, 0)).toBe('f4');
    expect(bookMove(['e4', 'e5'], lines, 0.99)).toBe('d4');
    expect(bookMove(['e4', 'c5'], lines, 0)).toBeNull();
    expect(bookMove(['e4', 'e5', 'f4', 'exf4'], lines, 0)).toBeNull();
  });
});

describe('pathway routing', () => {
  it('keeps bot ids unique across pathways and apart from the pathway slugs', async () => {
    const { BOTS } = await import('./roster');
    const { PATHWAY_IDS, STORY_BOTS } = await import('./pathways');
    const ids = [...BOTS.map((b) => b.id), ...STORY_BOTS.map((b) => b.id)];
    expect(new Set(ids).size).toBe(ids.length);
    for (const slug of PATHWAY_IDS) expect(ids).not.toContain(slug);
  });

  it('names the next opponent in the pathway played last, then the other one', async () => {
    const { nextOpponent, STORY_BOTS } = await import('./pathways');
    const { BOTS } = await import('./roster');
    expect(nextOpponent(new Set(), 'lord-of-the-board')?.id).toBe('radomir');
    expect(nextOpponent(new Set(), 'checkham-city')?.id).toBe(BOTS[0].id);
    const allStory = new Set(STORY_BOTS.map((b) => b.id));
    expect(nextOpponent(allStory, 'lord-of-the-board')?.id).toBe(BOTS[0].id);
  });
});
