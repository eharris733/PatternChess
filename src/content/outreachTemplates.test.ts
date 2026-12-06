import { describe, expect, it } from 'vitest';
import type { OutreachSegment } from '../hooks/useOutreach';
import {
  defaultVariantIndex,
  motifSentence,
  openingSentence,
  outreachDraft,
  outreachVariants,
} from './outreachTemplates';

const SEGMENTS: OutreachSegment[] = [
  'demo_only',
  'signed_up_not_connected',
  'connected_no_games',
  'synced_never_trained',
  'contacted',
];

const FACTS = [
  null,
  { kind: 'motif' as const, motif: 'missedFork' as const, count: 6, whileWinning: 2 },
  { kind: 'opening' as const, opening: 'Caro-Kann Defense', color: 'black' as const, lost: 7, played: 10 },
];

describe('outreach templates', () => {
  it('every variant stays short, link-free, emoji-free and pitch-free', () => {
    for (const segment of SEGMENTS) {
      for (const fact of FACTS) {
        for (const username of ['magnus', null]) {
          for (const d of outreachVariants(segment, { username, blunders: 12, fact })) {
            const words = d.text.split(/\s+/).length;
            expect(words, d.text).toBeLessThanOrEqual(60);
            expect(d.text).not.toMatch(/https?:|www\.|\.com\b/);
            expect(d.text).not.toMatch(/\p{Extended_Pictographic}/u);
            expect(d.text).not.toMatch(/spaced repetition|woodpecker|sign up|subscribe|supporter|free trial/i);
            expect(d.text).not.toMatch(/undefined|null|NaN|\{|\}/);
            expect(d.text.toLowerCase()).toContain('patternchess');
          }
        }
      }
    }
  });

  it('variant ids are unique per segment and say whether a fact was used', () => {
    for (const segment of SEGMENTS) {
      for (const fact of FACTS) {
        const ids = outreachVariants(segment, { username: 'magnus', blunders: 3, fact }).map((d) => d.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids.length).toBe(2);
      }
    }
    expect(outreachVariants('demo_only', { username: 'a', blunders: null, fact: FACTS[2] })[0].id).toBe(
      'demo_only/fact/a',
    );
    // A motif fact means nothing to a demo lead (no account): plain wording.
    expect(outreachVariants('demo_only', { username: 'a', blunders: null, fact: FACTS[1] })[0].id).toBe(
      'demo_only/plain/a',
    );
    expect(outreachVariants('synced_never_trained', { username: 'a', blunders: 4, fact: FACTS[1] })[0].id).toBe(
      'never_trained/fact/a',
    );
  });

  it('puts the fact in the message', () => {
    const [a] = outreachVariants('synced_never_trained', { username: 'magnus', blunders: 30, fact: FACTS[1] });
    expect(a.text).toContain('you missed a fork 6 times, 2 of them when you were winning');
    const [b] = outreachVariants('demo_only', { username: 'magnus', blunders: null, fact: FACTS[2] });
    expect(b.text).toContain("you've lost 7 of your last 10 games as Black in the Caro-Kann Defense");
  });

  it('phrases the winning count naturally', () => {
    const f = { kind: 'motif' as const, motif: 'leftPieceHanging' as const, count: 4, whileWinning: 0 };
    expect(motifSentence(f)).toBe('you left a piece hanging 4 times');
    expect(motifSentence({ ...f, whileWinning: 1 })).toBe('you left a piece hanging 4 times, one of them when you were winning');
    expect(motifSentence({ ...f, whileWinning: 4 })).toBe(
      'you left a piece hanging 4 times, every one of them when you were winning',
    );
    expect(openingSentence({ kind: 'opening', opening: 'Italian Game', color: 'white', lost: 3, played: 5 })).toBe(
      "you've lost 3 of your last 5 games as White in the Italian Game",
    );
  });

  it('splits leads between the two variants, stably', () => {
    expect(defaultVariantIndex('lichess:magnus', 2)).toBe(defaultVariantIndex('lichess:magnus', 2));
    const picks = new Set(
      Array.from({ length: 20 }, (_, i) => outreachDraft('demo_only', { username: `p${i}`, blunders: null }, `lichess:p${i}`).id),
    );
    expect(picks).toEqual(new Set(['demo_only/plain/a', 'demo_only/plain/b']));
    expect(outreachDraft('demo_only', { username: 'x', blunders: null }, 'k', 3).id).toBe('demo_only/plain/b');
  });
});
