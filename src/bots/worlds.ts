/**
 * Where each opponent lives and, in Checkham City, the clue they leave
 * behind (all taken from the intro and defeat texts in roster.json and
 * lord-of-the-board.json). Words only: the art is in CityArt / StoryScene.
 */
export const CITY_PLACES: Readonly<Record<string, { place: string; clue: string }>> = {
  pawnguin: { place: 'The docks', clue: 'Seed packet' },
  'poisoned-pawn': { place: 'The greenhouse', clue: 'Stolen diamond' },
  'en-purrsant': { place: 'The museum', clue: 'Riddle on the glass' },
  rookler: { place: 'The clock tower', clue: 'Two-faced coin' },
  'two-knights': { place: 'The alley', clue: 'Split coin' },
  'queen-octopus': { place: 'The harbour', clue: 'Business card' },
  'smothered-mate': { place: 'The penthouse', clue: 'Jester’s bell' },
  'clown-with-the-crown': { place: 'The throne', clue: 'The crown' },
};

/** Place names on the road home. Ours, not Kaleth's: they need Kaleth's OK before release. */
export const STORY_PLACES: Readonly<Record<string, string>> = {
  radomir: 'The village',
  loche: 'The forest',
  'ida-valaris': 'The classroom',
  graegan: 'The night woods',
  aeryn: 'The keep',
  'lord-brun': 'Dallenhorn',
  malluk: 'The sky opens',
  imogen: 'The messenger',
  'lady-imatra': 'The planes of chaos',
  apollyon: 'The Ninth Gate',
};

/** Splits story text into sentences, keeping the author's words. */
const sentences = (text: string): string[] => text.split(/(?<=[.!?]["”]?)\s+/);

/** The first sentence of an intro: the caption on a comic panel. */
export function captionOf(intro: string): string {
  return sentences(intro)[0];
}

/** The last sentence of a defeat: the one that hands over the clue. */
export function clueLine(defeat: string): string {
  return sentences(defeat).slice(-1)[0];
}

/** A name mid-sentence: "The Graegan" reads "the Graegan". */
export function midSentence(name: string): string {
  return name.startsWith('The ') ? `the ${name.slice(4)}` : name;
}
