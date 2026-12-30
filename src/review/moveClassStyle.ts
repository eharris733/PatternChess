/**
 * Brilliant and Great, one look everywhere (2026-12-30): the badge, the move
 * list, the arrow on the board and the share image. Brilliant is the
 * conventional teal-blue "!!" (Tailwind `brilliant`), Great a steel blue
 * (`great`); both carry white text at ≥ 5:1 contrast. Keep the hexes in step
 * with tailwind.config.ts / .js.
 */
export const BRILLIANT_HEX = '#0E7490';
export const GREAT_HEX = '#4A6F99';

/** Badge classes (background + text). */
export const BRILLIANT_BADGE = 'bg-brilliant text-white';
export const GREAT_BADGE = 'bg-great text-white';

/** Chessground brush names, registered on every board by ChessgroundReact. */
export const BRILLIANT_BRUSH = 'brilliant';
export const GREAT_BRUSH = 'great';

export const MOVE_CLASS_BRUSHES = {
  [BRILLIANT_BRUSH]: { key: 'br', color: BRILLIANT_HEX, opacity: 1, lineWidth: 10 },
  [GREAT_BRUSH]: { key: 'gr', color: GREAT_HEX, opacity: 1, lineWidth: 10 },
} as const;
