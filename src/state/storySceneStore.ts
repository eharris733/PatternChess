import { useEffect } from 'react';
import { create } from 'zustand';
import type { SceneId } from '../bots/pathways';

/**
 * The story scene behind the current page (The Lord of the Board). Story
 * pages set it with `useStoryScene`; AppShell and GuestShell paint it behind
 * their content (`SceneBackdropSlot`). Null everywhere else.
 */
export const useStorySceneStore = create<{ scene: SceneId | null; scrim: number; set: (scene: SceneId | null, scrim?: number) => void }>((set) => ({
  scene: null,
  scrim: 0.35,
  set: (scene, scrim = 0.35) => set({ scene, scrim }),
}));

/** Paints `scene` behind this page while it's mounted. */
export function useStoryScene(scene: SceneId | null, scrim = 0.35): void {
  const set = useStorySceneStore((s) => s.set);
  useEffect(() => {
    set(scene, scrim);
  }, [scene, scrim, set]);
  useEffect(() => () => set(null), [set]);
}
