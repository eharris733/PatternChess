import type { QuoteKind } from './roster';

/**
 * What a challenger says during a duel (2027-01-01, feedback P12: "he says
 * the same thing twice"). Each moment's lines are dealt like cards: within
 * one game a line is never said twice, and once a moment's lines run out the
 * challenger says nothing for that moment rather than repeat himself. The
 * order carries over to a rematch in the same visit, so the next game opens
 * on lines the player hasn't heard yet. The lines themselves are Kaleth's
 * (src/bots/lord-of-the-board.json); content/story/dialogue-requests.md asks
 * him for more.
 */
export interface LineDeck {
  /** The next unheard line for this moment in this game, or null when they're used up. */
  next(kind: QuoteKind): string | null;
  /** Marks a line as said (the intro's greeting, shown before the game starts). */
  mark(kind: QuoteKind, line: string): void;
  /** A new game: every line can be said once again, continuing the deal. */
  newGame(): void;
  /** A free-form line (a draw offer's answer): true the first time this game, false on a repeat. */
  once(line: string): boolean;
}

function shuffled<T>(list: readonly T[], rand: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1)) % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function createLineDeck(quotes: Partial<Record<QuoteKind, readonly string[]>>, rand: () => number = Math.random): LineDeck {
  // Per moment: the dealing order, and where the deal stands (carried across games).
  const order = new Map<QuoteKind, string[]>();
  const cursor = new Map<QuoteKind, number>();
  let said = new Set<string>();
  const orderOf = (kind: QuoteKind) => {
    let o = order.get(kind);
    if (!o) {
      // Duplicates in the source would read as a repeat: dealt once.
      o = shuffled([...new Set((quotes[kind] ?? []).filter((l) => l.trim().length > 0))], rand);
      order.set(kind, o);
      cursor.set(kind, 0);
    }
    return o;
  };
  return {
    next(kind) {
      const o = orderOf(kind);
      const start = cursor.get(kind) ?? 0;
      for (let k = 0; k < o.length; k++) {
        const i = (start + k) % o.length;
        if (!said.has(o[i])) {
          said.add(o[i]);
          cursor.set(kind, (i + 1) % o.length);
          return o[i];
        }
      }
      return null;
    },
    mark(kind, line) {
      const o = orderOf(kind);
      said.add(line);
      const i = o.indexOf(line);
      if (i >= 0) cursor.set(kind, (i + 1) % o.length);
    },
    newGame() {
      said = new Set();
    },
    once(line) {
      if (said.has(line)) return false;
      said.add(line);
      return true;
    },
  };
}
