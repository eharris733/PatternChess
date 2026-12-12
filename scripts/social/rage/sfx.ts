// Synthesized soundtrack for the Checkham City rage shorts: a phonk-style beat
// (808, cowbell, claps, hats) plus loud cartoon effects. No audio assets, same
// rule as the app's sounds (CLAUDE.md "Sounds").
export const SR = 44_100;

export type SfxKind =
  | 'pop' | 'boing' | 'squeak' | 'honk' | 'slide' | 'trombone' | 'boom' | 'whoosh'
  | 'scratch' | 'ding' | 'cash' | 'bonk' | 'wak' | 'airhorn' | 'riser' | 'move'
  | 'capture' | 'stab' | 'clash' | 'babble' | 'babbleLow' | 'babbleHigh' | 'alarm'
  | 'typing' | 'msg' | 'snip' | 'glitch' | 'meow' | 'bloop';

export interface SfxCue { t: number; kind: SfxKind; seed?: number; gain?: number; pitch?: number }

/** Beat section: plays from t0 to t1 at the given intensity. */
/** `calm` is the week-2 bed: slow electric-piano chords, a soft kick, no cowbell. */
export interface BeatSection { t0: number; t1: number; bpm: number; style: 'phonk' | 'fanfare' | 'double' | 'calm' }

const TAU = Math.PI * 2;

function rng(seed: number): () => number {
  let x = (seed * 2654435761) >>> 0 || 1;
  return () => {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    return x / 0xffffffff;
  };
}

/** Oscillator with a pitch function (Hz over time) so glides stay phase-continuous. */
function osc(len: number, freq: (t: number) => number, shape: 'sine' | 'square' | 'saw' | 'tri'): Float32Array {
  const n = Math.round(len * SR);
  const out = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    ph += freq(t) / SR;
    const p = ph - Math.floor(ph);
    out[i] = shape === 'sine' ? Math.sin(TAU * p)
      : shape === 'square' ? (p < 0.5 ? 1 : -1)
      : shape === 'saw' ? 2 * p - 1
      : 1 - 4 * Math.abs(p - 0.5);
  }
  return out;
}

function noiseBuf(len: number, seed = 1): Float32Array {
  const r = rng(seed);
  const out = new Float32Array(Math.round(len * SR));
  for (let i = 0; i < out.length; i++) out[i] = r() * 2 - 1;
  return out;
}

function envelope(buf: Float32Array, attack: number, decay: number, hold = 0): Float32Array {
  for (let i = 0; i < buf.length; i++) {
    const t = i / SR;
    const e = t < attack ? t / attack : t < attack + hold ? 1 : Math.exp(-(t - attack - hold) / decay);
    buf[i] *= e;
  }
  return buf;
}

function lowpass(buf: Float32Array, cutoff: number | ((t: number) => number)): Float32Array {
  let y = 0;
  for (let i = 0; i < buf.length; i++) {
    const c = typeof cutoff === 'number' ? cutoff : cutoff(i / SR);
    const a = 1 - Math.exp((-TAU * c) / SR);
    y += a * (buf[i] - y);
    buf[i] = y;
  }
  return buf;
}

function highpass(buf: Float32Array, cutoff: number): Float32Array {
  const a = Math.exp((-TAU * cutoff) / SR);
  let y = 0, xPrev = 0;
  for (let i = 0; i < buf.length; i++) {
    y = a * (y + buf[i] - xPrev);
    xPrev = buf[i];
    buf[i] = y;
  }
  return buf;
}

function gain(buf: Float32Array, g: number): Float32Array {
  for (let i = 0; i < buf.length; i++) buf[i] *= g;
  return buf;
}

function drive(buf: Float32Array, amount: number): Float32Array {
  for (let i = 0; i < buf.length; i++) buf[i] = Math.tanh(buf[i] * amount);
  return buf;
}

function mixInto(dst: Float32Array, src: Float32Array, at: number, g = 1): void {
  const start = Math.round(at * SR);
  for (let i = 0; i < src.length; i++) {
    const j = start + i;
    if (j >= 0 && j < dst.length) dst[j] += src[i] * g;
  }
}

function sum(len: number, ...parts: [Float32Array, number][]): Float32Array {
  const out = new Float32Array(Math.round(len * SR));
  for (const [b, g] of parts) for (let i = 0; i < Math.min(b.length, out.length); i++) out[i] += b[i] * g;
  return out;
}

const note = (m: number) => 440 * 2 ** ((m - 69) / 12);

// --- effects -------------------------------------------------------------------

function sfx(c: SfxCue): Float32Array {
  const p = c.pitch ?? 1;
  const r = rng(c.seed ?? 3);
  switch (c.kind) {
    case 'pop': {
      const b = osc(0.12, (t) => p * (900 - 5000 * t), 'sine');
      return envelope(b, 0.001, 0.03);
    }
    case 'boing': {
      const b = osc(0.7, (t) => p * (220 + 180 * Math.sin(TAU * 9 * t) * Math.exp(-3 * t) + 300 * t), 'sine');
      return gain(envelope(b, 0.005, 0.25), 0.9);
    }
    case 'squeak': {
      const b = osc(0.28, (t) => p * (1400 + 900 * Math.sin(TAU * 14 * t)), 'tri');
      return gain(envelope(b, 0.01, 0.1, 0.08), 0.55);
    }
    case 'honk': {
      // clown horn: two detuned squares through a low-pass, a squeeze pitch bend
      const f = (t: number) => p * (330 + 40 * Math.min(1, t * 12));
      const a = lowpass(osc(0.32, f, 'square'), 1800);
      const b2 = lowpass(osc(0.32, (t) => f(t) * 1.26, 'square'), 1800);
      return envelope(sum(0.32, [a, 0.45], [b2, 0.35]), 0.01, 0.12, 0.14);
    }
    case 'slide': {
      const b = osc(0.8, (t) => p * (1800 * Math.exp(-2.6 * t) + 180), 'sine');
      return gain(envelope(b, 0.01, 0.5, 0.2), 0.5);
    }
    case 'trombone': {
      // wah wah wah waaah
      const notes = [note(58), note(57), note(56), note(55)];
      const lens = [0.38, 0.38, 0.38, 1.3];
      const total = lens.reduce((a, b) => a + b, 0);
      const out = new Float32Array(Math.round(total * SR));
      let at = 0;
      notes.forEach((f, i) => {
        const L = lens[i];
        const vib = (t: number) => f * p * (1 + (i === 3 ? 0.03 * Math.sin(TAU * 6 * t) * Math.min(1, t * 2) : 0)) * (i === 3 ? 1 - 0.04 * t : 1);
        let b = osc(L, vib, 'saw');
        b = lowpass(b, (t) => 500 + 1600 * Math.min(1, t * 6) * Math.exp(-t * 1.5));
        mixInto(out, envelope(b, 0.04, i === 3 ? 0.6 : 0.2, i === 3 ? 0.4 : 0.1), at, 0.75);
        at += L;
      });
      return out;
    }
    case 'boom': {
      // "vine boom": sub sine with a pitch drop, driven, plus a click
      const sub = osc(1.4, (t) => p * (85 * Math.exp(-1.2 * t) + 38), 'sine');
      const click = envelope(lowpass(noiseBuf(0.08, 9), 3000), 0.001, 0.015);
      const body = drive(envelope(sub, 0.002, 0.45), 2.2);
      return gain(sum(1.4, [body, 0.95], [click, 0.6]), 0.95);
    }
    case 'clash': {
      const n = envelope(highpass(noiseBuf(0.9, 21), 1500), 0.001, 0.25);
      const sub = drive(envelope(osc(0.9, (t) => 70 * Math.exp(-2 * t) + 40, 'sine'), 0.002, 0.3), 2);
      const ring = envelope(osc(0.9, () => 1240, 'square'), 0.001, 0.12);
      return sum(0.9, [n, 0.5], [sub, 0.9], [lowpass(ring, 3000), 0.15]);
    }
    case 'whoosh': {
      const b = noiseBuf(0.45, 33);
      lowpass(b, (t) => 300 + 5000 * Math.sin(Math.PI * Math.min(1, t / 0.45)));
      for (let i = 0; i < b.length; i++) b[i] *= Math.sin(Math.PI * (i / b.length));
      return gain(b, 1.2);
    }
    case 'riser': {
      const len = 1.8;
      const b = noiseBuf(len, 41);
      lowpass(b, (t) => 200 + 7000 * (t / len) ** 2);
      const tone = osc(len, (t) => 200 + 900 * (t / len) ** 2, 'saw');
      const out = sum(len, [b, 0.6], [lowpass(tone, 2500), 0.18]);
      for (let i = 0; i < out.length; i++) out[i] *= (i / out.length) ** 1.5;
      return out;
    }
    case 'scratch': {
      const len = 0.5;
      const n = noiseBuf(len, 51);
      const out = new Float32Array(n.length);
      for (let i = 0; i < n.length; i++) {
        const t = i / SR;
        const speed = Math.sin(TAU * 7 * t);
        out[i] = n[i] * Math.abs(speed) * 0.8;
      }
      lowpass(out, (t) => 600 + 2500 * Math.abs(Math.sin(TAU * 7 * t)));
      return gain(envelope(out, 0.005, 0.2, 0.2), 1.6);
    }
    case 'ding': {
      const a = envelope(osc(1.2, () => 1568 * p, 'sine'), 0.002, 0.35);
      const b2 = envelope(osc(1.2, () => 2350 * p, 'sine'), 0.002, 0.2);
      return sum(1.2, [a, 0.5], [b2, 0.2]);
    }
    case 'cash': {
      const out = new Float32Array(Math.round(0.9 * SR));
      mixInto(out, envelope(lowpass(noiseBuf(0.1, 61), 4000), 0.001, 0.03), 0, 0.7);
      mixInto(out, envelope(osc(0.8, () => 2093, 'sine'), 0.002, 0.25), 0.08, 0.5);
      mixInto(out, envelope(osc(0.8, () => 2637, 'sine'), 0.002, 0.25), 0.16, 0.45);
      return out;
    }
    case 'bonk': {
      const b = osc(0.3, (t) => p * (520 * Math.exp(-14 * t) + 160), 'tri');
      return gain(envelope(b, 0.001, 0.08), 1.1);
    }
    case 'wak': {
      // a duck-ish quack: buzzy saw, fast formant wobble, pitch dropping
      const f = (t: number) => p * (520 - 260 * t);
      let b = osc(0.22, f, 'saw');
      b = lowpass(b, (t) => 900 + 1400 * Math.abs(Math.sin(TAU * 18 * t)));
      return gain(envelope(b, 0.005, 0.07, 0.06), 0.9);
    }
    case 'airhorn': {
      const len = 0.9;
      const out = new Float32Array(Math.round(len * SR));
      for (const [f, g] of [[440, 0.3], [554, 0.25], [659, 0.22]] as const) {
        let b = osc(len, (t) => f * p * (1 + 0.012 * Math.sin(TAU * 7 * t)) * (t < 0.04 ? 0.92 + 2 * t : 1), 'saw');
        b = lowpass(b, 2600);
        mixInto(out, b, 0, g);
      }
      for (let i = 0; i < out.length; i++) {
        const t = i / SR;
        out[i] *= (t < 0.02 ? t / 0.02 : 1) * (t > len - 0.12 ? (len - t) / 0.12 : 1);
      }
      return drive(out, 1.8);
    }
    case 'alarm': {
      const b = osc(0.9, (t) => (Math.floor(t * 8) % 2 ? 880 : 660) * p, 'square');
      return gain(lowpass(envelope(b, 0.01, 0.5, 0.3), 2400), 0.35);
    }
    case 'move': {
      const thump = envelope(osc(0.15, () => 190, 'sine'), 0.001, 0.03);
      const click = envelope(lowpass(noiseBuf(0.05, 71), 2500), 0.001, 0.01);
      return sum(0.15, [thump, 0.8], [click, 0.45]);
    }
    case 'capture': {
      const thump = envelope(osc(0.22, () => 140, 'sine'), 0.001, 0.05);
      const click = envelope(lowpass(noiseBuf(0.1, 81), 3500), 0.001, 0.025);
      return sum(0.22, [thump, 0.9], [click, 0.7]);
    }
    case 'stab': {
      // a heroic brass stab (saw chord, major)
      const len = 0.55;
      const root = note(60) * p;
      const out = new Float32Array(Math.round(len * SR));
      for (const m of [1, 1.26, 1.5, 2]) {
        mixInto(out, lowpass(osc(len, () => root * m * (1 + 0.003 * r()), 'saw'), (t) => 900 + 3000 * Math.exp(-6 * t)), 0, 0.2);
      }
      return envelope(out, 0.006, 0.18, 0.06);
    }
    case 'babble':
    case 'babbleLow':
    case 'babbleHigh': {
      // cartoon gibberish: a run of short pitched syllables
      const base = c.kind === 'babbleLow' ? 130 : c.kind === 'babbleHigh' ? 420 : 240;
      const syl = 5 + Math.floor(r() * 4);
      const sylLen = 0.075;
      const out = new Float32Array(Math.round((syl * sylLen + 0.1) * SR));
      for (let s = 0; s < syl; s++) {
        const f0 = base * p * (0.8 + r() * 0.7);
        let b = osc(sylLen, (t) => f0 * (1 + 0.6 * t), r() < 0.5 ? 'square' : 'saw');
        const form = 700 + r() * 1800;
        b = lowpass(b, form);
        mixInto(out, envelope(b, 0.004, 0.025, 0.02), s * sylLen, 0.5);
      }
      return out;
    }
    case 'typing': {
      const out = new Float32Array(Math.round(0.9 * SR));
      for (let k = 0; k < 7; k++) {
        mixInto(out, envelope(highpass(noiseBuf(0.03, 90 + k), 2000), 0.001, 0.006), k * 0.11 + r() * 0.03, 0.5);
      }
      return out;
    }
    case 'msg': {
      const out = new Float32Array(Math.round(0.4 * SR));
      mixInto(out, envelope(osc(0.2, () => 1320, 'sine'), 0.002, 0.06), 0, 0.45);
      mixInto(out, envelope(osc(0.25, () => 1760, 'sine'), 0.002, 0.09), 0.08, 0.45);
      return out;
    }
    case 'snip': {
      const b = envelope(highpass(noiseBuf(0.12, 95), 3000), 0.001, 0.02);
      return gain(b, 1.2);
    }
    case 'meow': {
      // a cartoon meow: saw with a rising-then-falling pitch and an opening formant
      const len = 0.55;
      let b = osc(len, (t) => p * (520 + 380 * Math.sin(Math.PI * Math.min(1, t / len)) - 160 * t), 'saw');
      b = lowpass(b, (t) => 600 + 2600 * Math.sin(Math.PI * Math.min(1, t / len)));
      return gain(envelope(b, 0.03, 0.15, 0.3), 0.7);
    }
    case 'bloop': {
      const out = new Float32Array(Math.round(0.6 * SR));
      for (let k = 0; k < 3; k++) {
        mixInto(out, envelope(osc(0.12, (t) => p * (300 + k * 120 + 2200 * t), 'sine'), 0.002, 0.04), k * 0.09, 0.7);
      }
      return out;
    }
    case 'glitch': {
      const len = 0.35;
      const out = new Float32Array(Math.round(len * SR));
      for (let k = 0; k < 8; k++) {
        const f = 200 + r() * 2000;
        mixInto(out, osc(0.04, () => f, 'square'), k * 0.04, 0.25);
      }
      return out;
    }
  }
}

// --- music ---------------------------------------------------------------------

function kick808(f0 = 55, len = 0.5): Float32Array {
  const b = osc(len, (t) => f0 + 120 * Math.exp(-35 * t), 'sine');
  return drive(envelope(b, 0.001, 0.22), 2.5);
}

function clap(seed: number): Float32Array {
  const out = new Float32Array(Math.round(0.3 * SR));
  for (let k = 0; k < 3; k++) mixInto(out, envelope(highpass(noiseBuf(0.25, seed + k), 900), 0.001, k === 2 ? 0.08 : 0.01), k * 0.011, 0.6);
  return lowpass(out, 6000);
}

function hat(seed: number, open = false): Float32Array {
  return envelope(highpass(noiseBuf(open ? 0.25 : 0.06, seed), 7000), 0.001, open ? 0.08 : 0.015);
}

function cowbell(freq: number): Float32Array {
  const len = 0.35;
  const a = osc(len, () => freq, 'square');
  const b = osc(len, () => freq * 1.4836, 'square');
  const out = sum(len, [a, 0.5], [b, 0.5]);
  highpass(out, 500);
  lowpass(out, 4000);
  return envelope(out, 0.001, 0.09);
}

function fanfareChord(root: number, len: number): Float32Array {
  const out = new Float32Array(Math.round(len * SR));
  for (const m of [0, 4, 7, 12]) {
    const f = note(root + m);
    mixInto(out, lowpass(osc(len, (t) => f * (1 + 0.004 * Math.sin(TAU * 5 * t)), 'saw'), 2200), 0, 0.16);
  }
  return envelope(out, 0.02, 0.4, len * 0.4);
}

/** Fades the last `ms` of a buffer to zero, so a note that is cut short never clicks. */
function tail(buf: Float32Array, ms = 40): Float32Array {
  const n = Math.min(buf.length, Math.round((ms / 1000) * SR));
  for (let i = 0; i < n; i++) buf[buf.length - 1 - i] *= i / n;
  return buf;
}

/** One soft electric-piano note: a sine with a quiet octave and a slow tremolo. */
function keys(midi: number, len: number): Float32Array {
  const f = note(midi);
  const a = osc(len, () => f, 'sine');
  const b = osc(len, () => f * 2.001, 'sine');
  const c = osc(len, () => f * 0.999, 'tri');
  const out = sum(len, [a, 0.6], [b, 0.12], [c, 0.18]);
  for (let i = 0; i < out.length; i++) out[i] *= 1 - 0.12 * (0.5 + 0.5 * Math.sin((TAU * 4.5 * i) / SR));
  lowpass(out, 1600);
  return tail(envelope(out, 0.012, len * 0.45, len * 0.25), 80);
}

/** Calm bed in C major: Fmaj7, Em7, Dm7, Cmaj7, one bar each, with a sparse arpeggio on top. */
function renderCalm(out: Float32Array, s: BeatSection): void {
  const beat = 60 / s.bpm;
  const chords = [
    [53, 57, 60, 64],
    [52, 55, 59, 62],
    [50, 53, 57, 60],
    [48, 52, 55, 59],
  ];
  for (let bar = 0, t = s.t0; t < s.t1 - 1e-6; bar++, t += beat * 4) {
    const ch = chords[bar % 4];
    const len = Math.min(beat * 4, s.t1 - t) + 0.6;
    ch.forEach((m, i) => mixInto(out, keys(m, len), t + i * 0.018, 0.2));
    // bass: the root, an octave down, on beats 1 and 3
    for (const b of [0, 2]) {
      if (t + b * beat >= s.t1) break;
      const bass = tail(envelope(osc(beat * 1.6, () => note(ch[0] - 12), 'sine'), 0.01, 0.5, beat * 0.5), 60);
      mixInto(out, bass, t + b * beat, 0.3);
      mixInto(out, kick808(46, 0.3), t + b * beat, 0.22);
    }
    // soft off-beat tick and a three-note arpeggio answering the chord
    for (const b of [1, 3]) if (t + b * beat < s.t1) mixInto(out, hat(300 + bar * 4 + b), t + b * beat, 0.07);
    const arp = [ch[2] + 12, ch[3] + 12, ch[1] + 12];
    arp.forEach((m, i) => {
      const at = t + (2.5 + i * 0.5) * beat;
      if (at < s.t1 && bar % 2 === 1) mixInto(out, keys(m, beat * 1.4), at, 0.1);
    });
  }
}

function renderMusic(sections: readonly BeatSection[], duration: number): Float32Array {
  const out = new Float32Array(Math.round(duration * SR));
  // F minor phonk cowbell riff (16 sixteenths), 808 roots follow it.
  const riff = [77, 0, 77, 0, 80, 0, 77, 0, 84, 0, 82, 0, 80, 0, 79, 0];
  const riff2 = [77, 0, 77, 80, 0, 77, 0, 84, 0, 85, 84, 0, 82, 80, 0, 79];
  const roots = [41, 41, 44, 39];
  for (const s of sections) {
    const step = 60 / s.bpm / 4; // sixteenth
    if (s.style === 'calm') {
      renderCalm(out, s);
      continue;
    }
    if (s.style === 'fanfare') {
      const chords = [60, 65, 67, 72];
      for (let k = 0, t = s.t0; t < s.t1; k++, t += step * 4) {
        mixInto(out, fanfareChord(chords[k % chords.length] - 12, Math.min(step * 4, s.t1 - t) + 0.2), t, 0.8);
        mixInto(out, kick808(50, 0.4), t, 0.5);
      }
      continue;
    }
    const dbl = s.style === 'double';
    for (let k = 0, t = s.t0; t < s.t1 - 1e-6; k++, t += step) {
      const i = k % 16;
      const bar = Math.floor(k / 16);
      // kick pattern: phonk bounce
      if (i === 0 || i === 6 || i === 10 || (dbl && i % 4 === 0)) mixInto(out, kick808(roots[bar % 4] < 42 ? 46 : 52), t, 0.75);
      if (i === 4 || i === 12) mixInto(out, clap(100 + k), t, 0.55);
      if (i % 2 === 0 || (dbl && true) || (i >= 13 && bar % 2 === 1)) mixInto(out, hat(200 + k, i === 14), t, i % 4 === 2 ? 0.28 : 0.18);
      const r = (bar % 2 === 0 ? riff : riff2)[i];
      if (r) mixInto(out, cowbell(note(r)), t, 0.22);
      if (i === 0 || i === 8) {
        const root = roots[bar % 4];
        const len = step * 7;
        const b = osc(len, (tt) => note(root) * (1 + (i === 8 ? -0.05 * Math.min(1, tt / len) : 0)), 'sine');
        mixInto(out, drive(envelope(b, 0.005, 0.3, len * 0.5), 1.6), t, 0.5);
      }
    }
  }
  return out;
}

export interface Soundtrack { music: BeatSection[]; cues: SfxCue[]; ducks: number[] }

/** Mixes music + effects to a 16-bit mono WAV. `ducks`: times of big hits, the music dips under them. */
export function renderSoundtrack(s: Soundtrack, duration: number): Buffer {
  const n = Math.round(duration * SR);
  const music = renderMusic(s.music, duration);
  const fx = new Float32Array(n);
  for (const c of s.cues) mixInto(fx, sfx(c), c.t, c.gain ?? 1);
  // Sidechain-style dip under big hits.
  for (const d of s.ducks) {
    const a = Math.round(d * SR);
    for (let i = 0; i < Math.round(0.6 * SR) && a + i < n; i++) music[a + i] *= 0.25 + 0.75 * (i / (0.6 * SR)) ** 2;
  }
  const mix = new Float32Array(n);
  for (let i = 0; i < n; i++) mix[i] = Math.tanh((music[i] * 0.55 + fx[i] * 0.9) * 1.25) * 0.92;
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, mix[i])) * 32767), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(SR, 24);
  h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
