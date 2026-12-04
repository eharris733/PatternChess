import { create } from 'zustand';

/**
 * The guest sign-up wall (2026-12-03): /training shows it inline once a guest
 * used GUEST_FREE_POSITIONS; "Save progress" in the guest shell opens it early
 * as a sheet over the board.
 */
interface GuestWallState {
  open: boolean;
  openWall: () => void;
  closeWall: () => void;
}

export const useGuestWallStore = create<GuestWallState>((set) => ({
  open: false,
  openWall: () => set({ open: true }),
  closeWall: () => set({ open: false }),
}));
