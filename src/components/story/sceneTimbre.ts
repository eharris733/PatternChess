import type { SceneId } from '../../bots/pathways';
import type { SoundTimbre } from '../../lib/sounds';

/** How the pieces sound in each story scene (src/lib/sounds.ts `setSoundTimbre`). */
export const SCENE_TIMBRE: Record<SceneId, SoundTimbre> = {
  portal: 'ethereal',
  village: 'wood',
  forest: 'wood',
  classroom: 'wood',
  'night-woods': 'wood',
  sanctuary: 'stone',
  keep: 'steel',
  citadel: 'stone',
  radiance: 'ethereal',
  starfield: 'ethereal',
  chaos: 'void',
  'ninth-gate': 'void',
  home: 'default',
};
