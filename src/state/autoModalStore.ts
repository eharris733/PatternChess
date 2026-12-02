import { useEffect } from 'react';
import { create } from 'zustand';
import { useLocation } from 'react-router-dom';

/**
 * At most one auto-opened blocking surface per page visit (2026-12-02: a new
 * player closed one and was hit by the next). A "visit" is the time spent on
 * one pathname; the first auto surface that wants the screen on a visit owns
 * it, and every other one waits for a later visit. Surfaces the player opened
 * themselves (a button) never go through this.
 *
 * Claimers: the onboarding / email gates (RequireAuth) and the reward reveal
 * (RewardRevealHost).
 */
interface AutoModalState {
  /** Pathname of the current visit. */
  path: string | null;
  /** Who owns this visit's one auto surface. */
  owner: string | null;
  enter: (path: string) => void;
  claim: (id: string) => void;
  reset: () => void;
}

export const useAutoModalStore = create<AutoModalState>((set) => ({
  path: null,
  owner: null,
  enter: (path) => set((s) => (s.path === path ? s : { path, owner: null })),
  claim: (id) => set((s) => (s.owner ? s : { owner: id })),
  reset: () => set({ path: null, owner: null }),
}));

/**
 * Whether the auto surface `id` may show now. Claims the visit while `wants`
 * is true and nobody else has; once claimed it keeps it for the visit.
 */
export function useAutoModalTurn(id: string, wants: boolean): boolean {
  const { pathname } = useLocation();
  const path = useAutoModalStore((s) => s.path);
  const owner = useAutoModalStore((s) => s.owner);
  const enter = useAutoModalStore((s) => s.enter);
  const claim = useAutoModalStore((s) => s.claim);
  const sameVisit = path === pathname;

  useEffect(() => {
    enter(pathname);
  }, [pathname, enter]);

  useEffect(() => {
    if (wants && sameVisit && owner == null) claim(id);
  }, [wants, sameVisit, owner, id, claim]);

  return sameVisit && owner === id;
}
