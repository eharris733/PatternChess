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
 *
 * Playback is Web Audio, never an <audio loop> element: an element leaves a
 * gap of 50-70 ms at every loop (MP3 encoder padding plus the seek), which is
 * the "music doesn't loop properly" the artist heard. A decoded buffer with
 * `loop` repeats sample for sample, and `samples` pins the loop end in case a
 * decoder keeps any padding.
 */

interface Track {
  src: string;
  volume: number;
  /** The loop's exact length in samples at 44.1 kHz. */
  samples: number;
}
const TRACKS = manifest.tracks as Record<string, Track>;
const FADE_S = 1.2;
const KEY = 'pc:story-music';

interface Playing {
  scene: string;
  gain: GainNode;
  source: AudioBufferSourceNode | null;
}

let ctx: AudioContext | null = null;
let current: Playing | null = null;
let wanted: string | null = null;
const buffers = new Map<string, Promise<AudioBuffer>>();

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

function context(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx ??= new Ctor();
    return ctx;
  } catch {
    return null;
  }
}

function load(c: AudioContext, src: string): Promise<AudioBuffer> {
  let p = buffers.get(src);
  if (!p) {
    p = fetch(src)
      .then((r) => {
        if (!r.ok) throw new Error(`music ${r.status}`);
        return r.arrayBuffer();
      })
      .then((bytes) => c.decodeAudioData(bytes));
    // A failed fetch may be retried by the next duel.
    p.catch(() => buffers.delete(src));
    buffers.set(src, p);
  }
  return p;
}

/** Resume the context now, or at the first tap or key when autoplay is refused. */
function resume(c: AudioContext) {
  if (c.state === 'running') return;
  void c.resume().then(
    () => {
      if (c.state !== 'running') waitForGesture(c);
    },
    () => waitForGesture(c),
  );
}

let gestureWait = false;
function waitForGesture(c: AudioContext) {
  if (gestureWait) return;
  gestureWait = true;
  const retry = () => {
    window.removeEventListener('pointerdown', retry);
    window.removeEventListener('keydown', retry);
    gestureWait = false;
    if (current && !document.hidden) void c.resume();
  };
  window.addEventListener('pointerdown', retry);
  window.addEventListener('keydown', retry);
}

function fadeOutCurrent() {
  const prev = current;
  current = null;
  if (!prev || !ctx) return;
  const now = ctx.currentTime;
  prev.gain.gain.cancelScheduledValues(now);
  prev.gain.gain.setValueAtTime(prev.gain.gain.value, now);
  prev.gain.gain.linearRampToValueAtTime(0, now + FADE_S);
  try {
    prev.source?.stop(now + FADE_S + 0.05);
  } catch {
    /* already stopped */
  }
  // A track still loading never starts: `current` no longer points at it.
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!ctx || !current) return;
    if (document.hidden) void ctx.suspend();
    else resume(ctx);
  });
}

/** Crossfade to `scene`'s track (or to silence when it has none). */
export function playSceneMusic(scene: string): void {
  wanted = scene;
  if (current?.scene === scene) return;
  fadeOutCurrent();
  const track = TRACKS[scene];
  if (!track || !soundsEnabled() || !useMusicOn.getState().on) return;
  const c = context();
  if (!c) return;
  const gain = c.createGain();
  gain.gain.value = 0;
  gain.connect(c.destination);
  const now: Playing = { scene, gain, source: null };
  current = now;
  resume(c);
  load(c, track.src).then(
    (buffer) => {
      if (current !== now) return;
      const source = c.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const loopEnd = track.samples / 44100;
      // Seconds, so it holds when the context resampled to 48 kHz.
      if (loopEnd < buffer.duration) source.loopEnd = loopEnd;
      source.connect(gain);
      source.start();
      now.source = source;
      const t = c.currentTime;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(track.volume, t + FADE_S);
    },
    () => {
      if (current === now) current = null;
    },
  );
}

export function stopSceneMusic(): void {
  wanted = null;
  fadeOutCurrent();
}
