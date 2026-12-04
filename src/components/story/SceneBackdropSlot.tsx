import { lazy, Suspense } from 'react';
import clsx from 'clsx';
import { useStorySceneStore } from '../../state/storySceneStore';

const StoryBackdrop = lazy(() => import('./StoryScene').then((m) => ({ default: m.StoryBackdrop })));

/**
 * Where a shell paints the story scene (src/state/storySceneStore.ts). The
 * shell's container must be `isolate`, so this `-z-10` layer sits above the
 * shell's background and under its content. Loads the scene art only when a
 * story page asks for it.
 */
export function SceneBackdropSlot({ className }: { className?: string }) {
  const scene = useStorySceneStore((s) => s.scene);
  const scrim = useStorySceneStore((s) => s.scrim);
  if (!scene) return null;
  return (
    <div className={clsx('pointer-events-none -z-10 overflow-hidden', className)} aria-hidden>
      <Suspense fallback={null}>
        <StoryBackdrop scene={scene} scrim={scrim} />
      </Suspense>
    </div>
  );
}
