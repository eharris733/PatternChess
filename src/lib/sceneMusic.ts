import { create } from 'zustand';
import manifest from '../bots/storyMusic.json';
import { soundsEnabled } from './sounds';

/**
 * Scene music for The Lord of the Board: one looping track per scene,
 * crossfaded when the scene changes. Tracks come from src/bots/storyMusic.json
 * (same-origin files in public/audio/story/, original music commissioned for
 * PatternChess); a scene without a track plays nothing, and a file is only
 * fetched by the duel that plays it. Follows the "Play sounds" preference plus
 * the story's own music button (`MusicToggle`, localStorage `pc:story-music`,
 * default on). When the browser refuses autoplay (a duel opened from a link)
 * the music starts at the first tap or key; it pauses while the tab is hidden.
 */

interface Track {
  src: string;
  volume: number;
}
const TRACKS = manifest.tracks as Record<string, Track>;
const FADE_MS = 1200;
const KEY = 'pc:story-music';

let current: { scene: string; el: HTMLAudioElement } | null = null;
let wanted: string | null = null;

function readOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

/** The music button's state, shared by every button on screen. */
export const useMusicOn = create<{ on: boolean }>(() => ({ on: readOn() }));

export function hasSceneMusic(scene: string): boolean {
  return scene in TRACKS;
}

export function setMusicOn(on: boolean): void {
  useMusicOn.setState({ on });
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* private mode */
  }
  if (on && wanted) playSceneMusic(wanted);
  else if (!on) fadeOutCurrent();
}

const fades = new WeakMap<HTMLAudioElement, number>();

/** A newer fade on the same element replaces the older one. */
function fade(el: HTMLAudioElement, to: number, then?: () => void) {
  window.clearInterval(fades.get(el));
  const from = el.volume;
  const start = performance.now();
  // A timer, not animation frames: those stop in a hidden tab and would leave a track playing.
  const id = window.setInterval(() => {
    const k = Math.min(1, (performance.now() - start) / FADE_MS);
    el.volume = from + (to - from) * k;
    if (k < 1) return;
    window.clearInterval(id);
    then?.();
  }, 40);
  fades.set(el, id);
}

function fadeOutCurrent() {
  const prev = current;
  current = null;
  if (prev) fade(prev.el, 0, () => prev.el.pause());
}

function startCurrent() {
  const now = current;
  if (!now) return;
  now.el.play().then(
    () => {
      if (current === now) fade(now.el, TRACKS[now.scene].volume);
    },
    () => {
      // Autoplay refused: try again at the first gesture, if this is still the scene.
      const retry = () => {
        window.removeEventListener('pointerdown', retry);
        window.removeEventListener('keydown', retry);
        if (current === now) startCurrent();
      };
      window.addEventListener('pointerdown', retry);
      window.addEventListener('keydown', retry);
    },
  );
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!current) return;
    if (document.hidden) current.el.pause();
    else startCurrent();
  });
}

/** Crossfade to `scene`'s track (or to silence when it has none). */
export function playSceneMusic(scene: string): void {
  wanted = scene;
  if (typeof Audio === 'undefined') return;
  if (current?.scene === scene) return;
  fadeOutCurrent();
  const track = TRACKS[scene];
  if (!track || !soundsEnabled() || !useMusicOn.getState().on) return;
  const el = new Audio(track.src);
  el.loop = true;
  el.volume = 0;
  current = { scene, el };
  startCurrent();
}

export function stopSceneMusic(): void {
  wanted = null;
  fadeOutCurrent();
}
