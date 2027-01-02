import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from '../bots/storyMusic.json';
import { STORY_BOTS, storyBotById } from '../bots/pathways';
import { hasSceneMusic } from './sceneMusic';

describe('story music', () => {
  it('names real scenes and bundled files', () => {
    const scenes: string[] = STORY_BOTS.map((b) => b.scene);
    for (const [scene, t] of Object.entries(manifest.tracks)) {
      expect(scenes).toContain(scene);
      expect(existsSync(join(process.cwd(), 'public', t.src)), t.src).toBe(true);
      expect(t.volume).toBeGreaterThan(0);
      expect(t.volume).toBeLessThanOrEqual(1);
      expect(Number.isInteger(t.samples) && t.samples > 44100).toBe(true);
    }
  });
  it('plays at Radomir, Loche and Ida Valaris', () => {
    expect(hasSceneMusic(storyBotById('radomir')!.scene)).toBe(true);
    expect(hasSceneMusic(storyBotById('loche')!.scene)).toBe(true);
    expect(hasSceneMusic(storyBotById('ida-valaris')!.scene)).toBe(true);
    expect(hasSceneMusic(storyBotById('aeryn')!.scene)).toBe(false);
  });
});
