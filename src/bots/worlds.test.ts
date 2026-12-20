import { describe, expect, it } from 'vitest';
import { BOTS } from './roster';
import { STORY_BOTS } from './pathways';
import { CITY_PLACES, STORY_PLACES, captionOf, clueLine, midSentence } from './worlds';

describe('worlds', () => {
  it('gives every opponent a place', () => {
    expect(Object.keys(CITY_PLACES)).toEqual(BOTS.map((b) => b.id));
    expect(Object.keys(STORY_PLACES)).toEqual(STORY_BOTS.map((b) => b.id));
  });
  it('captions are the intro’s own first sentence', () => {
    expect(captionOf(BOTS[0].intro)).toBe('The docks smell of fish and doubled pawns.');
    for (const b of BOTS) expect(b.intro.startsWith(captionOf(b.intro))).toBe(true);
  });
  it('the clue line is the defeat’s own last sentence', () => {
    expect(clueLine(BOTS[2].defeat)).toBe('She leaves a riddle scratched into the glass.');
    for (const b of BOTS) expect(b.defeat.endsWith(clueLine(b.defeat))).toBe(true);
  });
  it('lowers "The" inside a sentence', () => {
    expect(midSentence('The Rookler')).toBe('the Rookler');
    expect(midSentence('Pawnguin')).toBe('Pawnguin');
  });
});
