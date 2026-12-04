/**
 * A challenger's opening repertoire: SAN lines from move 1. While the game
 * so far matches the start of one or more lines, the bot plays the next move
 * of one of them (picked with `rand`, in [0, 1)); once the game leaves every
 * line, the engine takes over. This is how Radomir gambits and the Graegan
 * sets its traps.
 */
export function bookMove(history: readonly string[], lines: readonly string[], rand: number): string | null {
  const options: string[] = [];
  for (const line of lines) {
    const moves = line.split(/\s+/).filter(Boolean);
    if (moves.length <= history.length) continue;
    if (history.every((m, i) => moves[i] === m)) options.push(moves[history.length]);
  }
  if (options.length === 0) return null;
  return options[Math.floor(rand * options.length) % options.length];
}
