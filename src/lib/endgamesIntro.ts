/**
 * The first visit to /endgames (2026-12-16 review, item 7) starts the
 * easiest play-out, the one with the fewest pieces, under a one-time bubble.
 * Remembered per user in localStorage, like the drill walkthrough.
 */
const key = (userId: string) => `pc:endgames-intro:${userId}`;

export function endgamesIntroPending(userId: string | null | undefined): boolean {
  if (!userId) return false;
  try {
    return localStorage.getItem(key(userId)) !== 'done';
  } catch {
    return false;
  }
}

export function finishEndgamesIntro(userId: string | null | undefined): void {
  if (!userId) return;
  try {
    localStorage.setItem(key(userId), 'done');
  } catch {
    // nothing to remember
  }
}

/** Pieces on the board, kings and pawns included. */
export function pieceCount(fen: string): number {
  const placement = fen.split(' ')[0] ?? '';
  let n = 0;
  for (const ch of placement) if (/[a-zA-Z]/.test(ch)) n += 1;
  return n;
}

/** The item with the fewest pieces on the board (the first on a tie), or null. */
export function fewestPieces<T>(items: readonly T[], fenOf: (item: T) => string): T | null {
  let best: T | null = null;
  let bestN = Infinity;
  for (const item of items) {
    const n = pieceCount(fenOf(item));
    if (n < bestN) {
      best = item;
      bestN = n;
    }
  }
  return best;
}

