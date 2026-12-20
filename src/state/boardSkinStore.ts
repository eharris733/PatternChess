import { create } from 'zustand';
import { isBoardSkin, type BoardSkin } from '../lib/boardSkins';

/**
 * The board skin (null = the theme's own board), mirrored onto
 * `<html data-board-skin>`. Same device/profile rules as pieceSetStore: the
 * device keeps its pick in localStorage ('theme' = picked the theme's board)
 * and `profiles.board_skin` syncs it across devices.
 */
const STORAGE_KEY = 'patternchess.boardSkin';
const THEME_BOARD = 'theme';

function read(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Whether this device has its own board pick (same rule as hasStoredPieceSet). */
export function hasStoredBoardSkin(): boolean {
  const v = read();
  return v === THEME_BOARD || isBoardSkin(v);
}

export function applyBoardSkinToDom(skin: BoardSkin | null) {
  if (typeof document === 'undefined') return;
  if (skin === null) delete document.documentElement.dataset.boardSkin;
  else document.documentElement.dataset.boardSkin = skin;
}

interface BoardSkinState {
  boardSkin: BoardSkin | null;
  setBoardSkin: (s: BoardSkin | null) => void;
}

const stored = read();
const initial = isBoardSkin(stored) ? stored : null;
applyBoardSkinToDom(initial);

export const useBoardSkinStore = create<BoardSkinState>((set) => ({
  boardSkin: initial,
  setBoardSkin: (s) => {
    applyBoardSkinToDom(s);
    try {
      window.localStorage.setItem(STORAGE_KEY, s ?? THEME_BOARD);
    } catch {
      // ignore
    }
    set({ boardSkin: s });
  },
}));
