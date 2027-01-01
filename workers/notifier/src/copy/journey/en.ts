// The journey line (audit row 3.7), English: plain facts, never a pitch.
import { num } from '../../templates/format';

export const journeyEn = {
  rentOne: (estate: string, gold: number) => `Your ${estate} has ${num(gold)} gold waiting. It pays out when you train.`,
  rentMany: (gold: number) => `Your estates have ${num(gold)} gold waiting. They pay out when you train.`,
  toJump: (gold: number) => `You're ${num(gold)} gold from your next jump on the map.`,
  jumpReady: 'You have the gold for your next jump on the map.',
  firstJump: 'Your first jump on the map is free.',
};

export type JourneyCopy = typeof journeyEn;
