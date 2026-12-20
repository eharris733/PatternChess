/**
 * Board skins: the squares alone, over any theme. Each one belongs to a piece
 * set of the same id and is earned with it in The Lord of the Board
 * (src/lib/rewards.ts). Art: public/boards/<id>-v1.svg, drawn by
 * scripts/gen-story-boards.py (original work).
 *
 * The pick lives in `profiles.board_skin` (NULL = the theme's own board,
 * migration 0032) and on `<html data-board-skin>` (src/state/boardSkinStore.ts),
 * which src/styles/boardSkins.css and the share canvas both read. Pure module:
 * the server validates ids with it.
 */
export const BOARD_SKINS = ['rough-wooden', 'chivalric', 'dallenhorn', 'ascendant', 'chaos'] as const;
export type BoardSkin = (typeof BOARD_SKINS)[number];

export const BOARD_SKIN_LABEL: Record<BoardSkin, string> = {
  'rough-wooden': 'Rough Wooden',
  chivalric: 'Chivalric',
  dallenhorn: 'Dallenhorn',
  ascendant: 'Ascendant',
  chaos: 'Planes of Chaos',
};

export function isBoardSkin(v: unknown): v is BoardSkin {
  return typeof v === 'string' && (BOARD_SKINS as readonly string[]).includes(v);
}

/** The whole 8×8 board, a light square top left. Bump -vN when the art changes. */
export function boardSkinUrl(id: BoardSkin): string {
  return `/boards/${id}-v1.svg`;
}
