import clsx from 'clsx';
import { hasSceneMusic, setMusicOn, useMusicOn } from '../../lib/sceneMusic';
import { useAuth } from '../../auth/useAuth';
import { MusicIcon } from '../icons/MusicIcon';

/** Music on/off for a duel whose scene has a track. Gone when "Play sounds" is off: nothing plays then. */
export function MusicToggle({ scene, className }: { scene: string; className?: string }) {
  const on = useMusicOn((s) => s.on);
  const { profile } = useAuth();
  if (!hasSceneMusic(scene) || profile?.soundsEnabled === false) return null;
  return (
    <button
      type="button"
      onClick={() => setMusicOn(!on)}
      aria-pressed={on}
      aria-label="Music"
      title={on ? 'Turn the music off' : 'Turn the music on'}
      className={clsx('inline-flex items-center justify-center text-text-primary', className)}
      data-testid="story-music"
    >
      <MusicIcon off={!on} className="h-5 w-5" />
    </button>
  );
}
