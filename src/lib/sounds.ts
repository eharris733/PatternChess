/**
 * App sounds, all synthesized with the Web Audio API — nothing to download,
 * nothing to license. (The Lichess sound sets are AGPL, so they're out.)
 *
 *   move        soft wooden tap (filtered noise burst)
 *   capture     heavier, lower tap with a second knock
 *   check       short bright ping on top of the tap
 *   correct     rising C5 → E5 → G5
 *   incorrect   falling A3 → F#3
 *   achievement C5 → E5 → G5 → C6 fanfare
 *   whisper     breathy chittering (the Graegan in The Lord of the Board)
 *
 * `setSoundTimbre` recolours move/capture/check for a story scene (rough
 * wood, stone, steel, ethereal bells, the void); 'default' is the app's tap.
 *
 * Everything here is best-effort and never throws: no AudioContext, a
 * suspended context (autoplay policy before the first gesture), or a muted
 * preference all just mean silence.
 */
export type SoundKind =
  | 'move'
  | 'capture'
  | 'check'
  | 'correct'
  | 'incorrect'
  | 'achievement'
  | 'whisper'
  // Gold (src/state/goldStore.ts): a coin, a bigger purse, and a rank-up fanfare.
  | 'coin'
  | 'coinBig'
  | 'fanfare';
export type SoundTimbre = 'default' | 'wood' | 'stone' | 'steel' | 'ethereal' | 'void';

let ctx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let enabled = true;
let unlockInstalled = false;
let timbre: SoundTimbre = 'default';
let breathBuffer: AudioBuffer | null = null;

/** The piece-sound colour for the current story scene ('default' everywhere else). */
export function setSoundTimbre(t: SoundTimbre): void {
  timbre = t;
}

/** Profile preference (profiles.sounds_enabled). Defaults on. */
export function setSoundsEnabled(v: boolean): void {
  enabled = v;
}

export function soundsEnabled(): boolean {
  return enabled;
}

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as any).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx ??= new Ctor();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/**
 * Browsers only let an AudioContext run after a user gesture. Resume it on
 * the first pointer/key event; idempotent, so any screen may call it.
 */
export function installSoundUnlock(): void {
  if (unlockInstalled || typeof window === 'undefined') return;
  unlockInstalled = true;
  const unlock = () => {
    getContext();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

function getNoise(c: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === c.sampleRate) return noiseBuffer;
  const len = Math.floor(c.sampleRate * 0.12);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  noiseBuffer = buf;
  return buf;
}

function getBreath(c: AudioContext): AudioBuffer {
  if (breathBuffer && breathBuffer.sampleRate === c.sampleRate) return breathBuffer;
  const len = Math.floor(c.sampleRate * 0.9);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  breathBuffer = buf;
  return buf;
}

/** Breathy syllables plus a few clicks: a whisper with something wrong in it. */
function whisper(c: AudioContext, at: number): void {
  const syllables = 4 + Math.floor(Math.random() * 3);
  let t = at;
  for (let i = 0; i < syllables; i++) {
    const len = 0.08 + Math.random() * 0.14;
    const src = c.createBufferSource();
    src.buffer = getBreath(c);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 6;
    bp.frequency.setValueAtTime(1800 + Math.random() * 2200, t);
    bp.frequency.linearRampToValueAtTime(1200 + Math.random() * 1600, t + len);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.32, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(bp).connect(g).connect(c.destination);
    src.start(t, Math.random() * 0.5);
    src.stop(t + len + 0.02);
    // a chitter between syllables
    if (i % 2 === 1) for (let k = 0; k < 3; k++) tap(c, t + len + k * 0.025, { cutoffHz: 5200, seconds: 0.018, gain: 0.18, q: 8 });
    t += len + 0.05 + Math.random() * 0.06;
  }
}

/** The move/capture/check sounds in the current timbre. */
function piece(c: AudioContext, t: number, kind: 'move' | 'capture' | 'check'): void {
  const heavy = kind === 'capture';
  switch (timbre) {
    case 'wood':
      tap(c, t, { cutoffHz: heavy ? 600 : 1000, seconds: heavy ? 0.14 : 0.1, gain: heavy ? 0.75 : 0.55, q: 2.4 });
      if (heavy) tap(c, t + 0.06, { cutoffHz: 900, seconds: 0.08, gain: 0.35, q: 2 });
      break;
    case 'stone':
      tap(c, t, { cutoffHz: heavy ? 500 : 800, seconds: heavy ? 0.16 : 0.1, gain: heavy ? 0.8 : 0.55, q: 3 });
      tones(c, t, [[heavy ? 82 : 110, 0]], heavy ? 0.22 : 0.12, { type: 'sine', gain: heavy ? 0.28 : 0.16 });
      break;
    case 'steel':
      tap(c, t, { cutoffHz: 1600, seconds: 0.06, gain: heavy ? 0.6 : 0.4 });
      tones(c, t + 0.005, heavy ? [[1975.5, 0], [2637, 0.03]] : [[2349.3, 0]], heavy ? 0.35 : 0.22, { type: 'sine', gain: heavy ? 0.07 : 0.045 });
      break;
    case 'ethereal':
      tap(c, t, { cutoffHz: 2200, seconds: 0.05, gain: 0.25 });
      tones(c, t, heavy ? [[659.25, 0], [987.77, 0.06]] : [[880, 0]], heavy ? 0.6 : 0.42, { type: 'sine', gain: heavy ? 0.1 : 0.07 });
      tones(c, t + 0.14, [[heavy ? 987.77 : 880, 0]], 0.5, { type: 'sine', gain: 0.025 });
      break;
    case 'void':
      tap(c, t, { cutoffHz: heavy ? 380 : 520, seconds: heavy ? 0.2 : 0.12, gain: heavy ? 0.8 : 0.5, q: 4 });
      tones(c, t, [[heavy ? 55 : 73.4, 0]], heavy ? 0.4 : 0.2, { type: 'sine', gain: heavy ? 0.32 : 0.18 });
      break;
    default:
      if (kind === 'capture') {
        tap(c, t, { cutoffHz: 700, seconds: 0.11, gain: 0.7, q: 2 });
        tap(c, t + 0.045, { cutoffHz: 1100, seconds: 0.07, gain: 0.35 });
      } else {
        tap(c, t, { cutoffHz: 1400, seconds: 0.07, gain: kind === 'check' ? 0.45 : 0.5 });
      }
  }
  if (kind === 'check') tones(c, t, [[1318.5, 0.01]], 0.16, { type: 'sine', gain: 0.12 });
}

/** A filtered noise burst: the "piece on wood" tap. */
function tap(
  c: AudioContext,
  at: number,
  opts: { cutoffHz: number; seconds: number; gain: number; q?: number },
): void {
  const src = c.createBufferSource();
  src.buffer = getNoise(c);
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = opts.cutoffHz;
  filter.Q.value = opts.q ?? 1.2;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(opts.gain, at + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, at + opts.seconds);
  src.connect(filter).connect(g).connect(c.destination);
  src.start(at);
  src.stop(at + opts.seconds + 0.02);
}

/** Short tone sequence: [frequencyHz, offsetSeconds][] with a per-note decay. */
function tones(
  c: AudioContext,
  at: number,
  notes: Array<[number, number]>,
  noteSeconds: number,
  opts: { type?: OscillatorType; gain?: number } = {},
): void {
  for (const [freq, offset] of notes) {
    const osc = c.createOscillator();
    osc.type = opts.type ?? 'triangle';
    osc.frequency.value = freq;
    const g = c.createGain();
    const start = at + offset;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(opts.gain ?? 0.16, start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + noteSeconds);
    osc.connect(g).connect(c.destination);
    osc.start(start);
    osc.stop(start + noteSeconds + 0.02);
  }
}

/**
 * `step` raises a coin's pitch a semitone per solve in a row (capped at an
 * octave), so a run of first-try solves climbs.
 */
export function playSound(kind: SoundKind, opts: { step?: number } = {}): void {
  if (!enabled) return;
  try {
    const c = getContext();
    if (!c || c.state !== 'running') return;
    const t = c.currentTime;
    switch (kind) {
      case 'move':
      case 'capture':
      case 'check':
        piece(c, t, kind);
        return;
      case 'whisper':
        whisper(c, t);
        return;
      case 'correct':
        tones(c, t, [[523.25, 0], [659.25, 0.08], [783.99, 0.16]], 0.16);
        return;
      case 'incorrect':
        tones(c, t, [[220, 0], [185, 0.13]], 0.22, { type: 'sine', gain: 0.2 });
        return;
      case 'achievement':
        tones(c, t, [[523.25, 0], [659.25, 0.1], [783.99, 0.2], [1046.5, 0.32]], 0.24);
        return;
      case 'coin': {
        // Two bright pings, like a coin on a counter.
        const f = 1318.5 * Math.pow(2, Math.min(12, Math.max(0, opts.step ?? 0)) / 12);
        tones(c, t, [[f, 0], [f * 1.5, 0.055]], 0.14, { type: 'triangle', gain: 0.11 });
        return;
      }
      case 'coinBig':
        tones(c, t, [[1046.5, 0], [1318.5, 0.06], [1568, 0.12], [2093, 0.18], [1568, 0.26], [2093, 0.32]], 0.16, { type: 'triangle', gain: 0.12 });
        return;
      case 'fanfare':
        tones(c, t, [[523.25, 0], [523.25, 0.14], [659.25, 0.28], [783.99, 0.42], [659.25, 0.62], [1046.5, 0.76]], 0.3, { type: 'square', gain: 0.06 });
        tones(c, t, [[261.63, 0], [329.63, 0.42], [392, 0.76]], 0.5, { type: 'triangle', gain: 0.1 });
        return;
    }
  } catch {
    /* silent */
  }
}

/** Piece count from the board part of a FEN — used to tell captures apart. */
export function fenPieceCount(fen: string): number {
  const board = fen.split(' ')[0] ?? '';
  let n = 0;
  for (const ch of board) if (/[prnbqk]/i.test(ch)) n += 1;
  return n;
}
