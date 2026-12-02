// The "your own position" section (feature 1, templates/sections/featured.ts),
// English. No variants: the kinds that include it rotate their own copy.
// Never mention the best move here: the drill is the reveal.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const featuredEn = {
  /** Under the board. */
  question: (san: string) => `You played ${san} here. What's stronger?`,
  side: { white: 'White', black: 'Black' } as const,
  /** "White to move" */
  toMove: (side: string) => `${side} to move`,
  move: (n: number) => `move ${n}`,
  /** 'YYYY-MM-DD' → 'Nov 28' (null = unknown). */
  date: (iso: string | null): string | null => {
    const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
    return m && MONTHS[Number(m[2]) - 1] ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}` : null;
  },
  /** Image alt text (also the board's line in the plain-text part). */
  alt: (side: string, move: number, opening: string | null) =>
    `Chess position from one of your games${opening ? ` (${opening})` : ''}: ${side} to move, move ${move}.`,
  /** The link under the board. */
  link: 'Find the stronger move',
  /** Plain-text part label before the board's alt text. */
  textLabel: 'Your position',
};

export type FeaturedCopy = typeof featuredEn;
