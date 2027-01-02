import { describe, expect, it } from 'vitest';
import { evaluateFlairs } from './flair';

const unlocked = (flairs: ReturnType<typeof evaluateFlairs>) =>
  flairs.filter((f) => f.unlocked).map((f) => f.id);

describe('evaluateFlairs: supporter track', () => {
  it('keeps supporter flairs locked for non-supporters', () => {
    expect(unlocked(evaluateFlairs([]))).toEqual([]);
  });
  it('gives an active supporter the Baron titles only (sold titles are bought with gold)', () => {
    expect(unlocked(evaluateFlairs([], { active: true, early: true }))).toEqual(['early-supporter', 'patron']);
  });
  it('unlocks a sold title once owned, and shows its price', () => {
    const flairs = evaluateFlairs([], undefined, undefined, new Set(['flair:grinder']));
    expect(unlocked(flairs)).toEqual(['grinder']);
    expect(flairs.find((f) => f.id === 'regular')!.price).toBeGreaterThan(0);
    expect(flairs.find((f) => f.id === 'patron')!.price).toBeNull();
  });
  it('leaves a lapsed supporter only Early Supporter', () => {
    expect(unlocked(evaluateFlairs([], { active: false, early: true }))).toEqual(['early-supporter']);
  });
});

describe('flair names (audit 4.14)', () => {
  it('never repeats an achievement title, so earning one never looks like owning the other', async () => {
    const { ACHIEVEMENTS } = await import('./achievements');
    const { FLAIRS } = await import('./flair');
    const achievementTitles = new Set(ACHIEVEMENTS.map((a) => a.title));
    expect(FLAIRS.filter((f) => achievementTitles.has(f.title)).map((f) => f.title)).toEqual([]);
  });
});
