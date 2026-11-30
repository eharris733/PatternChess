import { create } from 'zustand';

/** A blunder the analysis just found, for the onboarding scan board. */
export interface ScanBlunder {
  /** fen|played move: stable across the insert. */
  key: string;
  fen: string;
  /** UCI. */
  playedMove: string;
  /** UCI of the engine's best move, when known. */
  bestMove: string | null;
  moveNumber: number;
  /** Winning chances lost, in percentage points. */
  swing: number;
  side: 'white' | 'black';
}

/** How many found blunders the strip keeps. */
export const SCAN_BLUNDERS_KEPT = 12;
/** PGNs kept from the fetch, for flashing positions before analysis starts. */
const FETCHED_KEPT = 30;

interface ScanFeedState {
  /** The position the analysis is on right now (updated per position; read on a timer, never subscribed to). */
  fen: string | null;
  /** The move that led to `fen` (UCI), for the last-move highlight. */
  lastMove: string | null;
  /** Newest first. */
  blunders: ScanBlunder[];
  /** Bumped on every new blunder so a subscriber can react to it alone. */
  blunderSeq: number;
  /** Recently fetched games' PGNs (newest last). */
  fetchedPgns: string[];
  position: (fen: string, lastMove: string | null) => void;
  addBlunders: (list: ScanBlunder[]) => void;
  fetchedGame: (pgn: string) => void;
  reset: () => void;
}

/**
 * What the sync is looking at, for the onboarding scan board (ScanBoard): the
 * analysis writes every position and blunder here, the fetch every game. The
 * board samples it every 300 ms, so the pipeline never re-renders the UI per
 * position.
 */
export const useScanFeedStore = create<ScanFeedState>((set) => ({
  fen: null,
  lastMove: null,
  blunders: [],
  blunderSeq: 0,
  fetchedPgns: [],
  position: (fen, lastMove) => set({ fen, lastMove }),
  addBlunders: (list) =>
    set((s) => {
      if (list.length === 0) return s;
      const seen = new Set(s.blunders.map((b) => b.key));
      const fresh = list.filter((b) => !seen.has(b.key));
      if (fresh.length === 0) return s;
      return {
        blunders: [...fresh.reverse(), ...s.blunders].slice(0, SCAN_BLUNDERS_KEPT),
        blunderSeq: s.blunderSeq + fresh.length,
      };
    }),
  fetchedGame: (pgn) => set((s) => ({ fetchedPgns: [...s.fetchedPgns, pgn].slice(-FETCHED_KEPT) })),
  reset: () => set({ fen: null, lastMove: null, blunders: [], blunderSeq: 0, fetchedPgns: [] }),
}));

/** Non-React access for services. */
export const scanFeed = {
  position: (fen: string, lastMove: string | null) => useScanFeedStore.getState().position(fen, lastMove),
  addBlunders: (list: ScanBlunder[]) => useScanFeedStore.getState().addBlunders(list),
  fetchedGame: (pgn: string) => useScanFeedStore.getState().fetchedGame(pgn),
  reset: () => useScanFeedStore.getState().reset(),
};
