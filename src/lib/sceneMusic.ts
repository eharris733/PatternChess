import manifest from '../bots/storyMusic.json';
import { soundsEnabled } from './sounds';

/**
 * Scene music for The Lord of the Board: one looping track per scene,
 * crossfaded when the scene changes. Tracks come from src/bots/storyMusic.json
 * (same-origin files in public/audio/story/, original music commissioned for
 * PatternChess); a scene without a track plays nothing. Follows the "Play
 * sounds" preference plus the story's own music toggle (localStorage
 * `pc:story-music`, default on). Best-effort: autoplay refusals are silence.
 */

const TRACKS: Record<string, string> = (manifest as { tracks: Record<string, string> }).tracks;
const FADE_MS = 1200;
const VOLUME = 0.5;
const KEY = 'pc:story-music';

let current: { scene: string; el: HTMLAudioElement } | null = null;
let wanted: string | null = null;

export function hasSceneMusic(): boolean {
  return Object.keys(TRACKS).length > 0;
}

export function musicOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

export function setMusicOn(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* private mode */
  }
  if (on && wanted) playSceneMusic(wanted);
  else if (!on) fadeOutCurrent();
}

function fade(el: HTMLAudioElement, to: number, then?: () => void) {
  const from = el.volume;
  const start = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, (now - start) / FADE_MS);
    el.volume = from + (to - from) * k;
    if (k < 1) requestAnimationFrame(step);
    else then?.();
  };
  requestAnimationFrame(step);
}

function fadeOutCurrent() {
  const prev = current;
  current = null;
  if (prev) fade(prev.el, 0, () => prev.el.pause());
}

/** Crossfade to `scene`'s track (or to silence when it has none). */
export function playSceneMusic(scene: string): void {
  wanted = scene;
  if (typeof Audio === 'undefined') return;
  if (current?.scene === scene) return;
  const src = TRACKS[scene];
  fadeOutCurrent();
  if (!src || !soundsEnabled() || !musicOn()) return;
  const el = new Audio(src);
  el.loop = true;
  el.volume = 0;
  current = { scene, el };
  void el.play().then(
    () => fade(el, VOLUME),
    () => {
      /* autoplay refused until a gesture: stays silent */
    },
  );
}

export function stopSceneMusic(): void {
  wanted = null;
  fadeOutCurrent();
}
