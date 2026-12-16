// Beat grid for a song clip: tempo + beat times from an onset envelope.
//   node scripts/social/edit/beats.ts <audio file>
// Used only to time edits to a sound that is added in the app at posting time;
// the analysed audio is never part of a rendered video.
import { spawnSync } from 'node:child_process';

const SR = 11025;
const HOP = 128; // ~11.6 ms

/** bpm + firstBeat define the grid edits are timed to (beat i = firstBeat + i·60/bpm); `beats` is that grid snapped to onsets, for inspection. */
export interface BeatGrid { bpm: number; firstBeat: number; beats: number[]; onsets: number[]; duration: number }

function decode(path: string): Float32Array {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(r.stderr.toString());
  return new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.byteLength / 4);
}

/** Onset strength per hop: half-wave rectified rise in log energy of a high-passed signal. */
function envelope(x: Float32Array): Float32Array {
  const n = Math.floor(x.length / HOP);
  const e = new Float32Array(n);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i * HOP; j < (i + 1) * HOP && j < x.length; j++) {
      const hp = x[j] - prev; prev = x[j]; // first difference = crude high-pass
      s += hp * hp + 0.3 * x[j] * x[j];
    }
    e[i] = Math.log(1e-6 + s);
  }
  const o = new Float32Array(n);
  for (let i = 1; i < n; i++) o[i] = Math.max(0, e[i] - e[i - 1]);
  // subtract a moving average so loud passages don't dominate
  const w = 16; const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0, c = 0;
    for (let k = Math.max(0, i - w); k < Math.min(n, i + w); k++) { s += o[k]; c++; }
    out[i] = Math.max(0, o[i] - s / c);
  }
  return out;
}

export function beatGrid(path: string): BeatGrid {
  const x = decode(path);
  const env = envelope(x);
  const fps = SR / HOP;
  // tempo: autocorrelation peak between 70 and 180 BPM, weighted toward ~120
  let best = 0, bestLag = 0;
  for (let bpm = 70; bpm <= 180; bpm += 0.25) {
    const lag = (60 / bpm) * fps;
    let s = 0;
    for (let i = 0; i + lag * 2 < env.length; i++) {
      const a = env[i];
      if (a === 0) continue;
      s += a * (interp(env, i + lag) + 0.5 * interp(env, i + 2 * lag));
    }
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2));
    if (s * prior > best) { best = s * prior; bestLag = lag; }
  }
  // fine fit: tempo to 0.02 BPM and phase to ~3 ms, maximising the onset energy the
  // whole grid lands on. A coarse tempo drifts by a tenth of a second over 20 s, which
  // is enough for moves to look late against the music.
  const coarse = (60 * fps) / bestLag;
  let bestPhase = 0, bestSum = -1;
  for (let b = coarse - 1.5; b <= coarse + 1.5; b += 0.02) {
    const lag = (60 * fps) / b;
    for (let p = 0; p < lag; p += 0.25) {
      let s = 0;
      for (let t = p; t < env.length; t += lag) s += Math.max(interp(env, t), interp(env, t - 1), interp(env, t + 1));
      if (s > bestSum) { bestSum = s; bestPhase = p; bestLag = lag; }
    }
  }
  const bpm = (60 * fps) / bestLag;
  const beats: number[] = [];
  for (let t = bestPhase; t < env.length; t += bestLag) {
    // snap each beat to the strongest onset within ±40 ms
    let k = Math.round(t), bk = k;
    for (let d = -3; d <= 3; d++) if ((env[k + d] ?? 0) > (env[bk] ?? 0)) bk = k + d;
    beats.push(+(bk / fps).toFixed(3));
  }
  // strong onsets (top 8%) for accents
  const sorted = [...env].sort((a, b) => b - a);
  const thr = sorted[Math.floor(sorted.length * 0.08)];
  const onsets: number[] = [];
  for (let i = 1; i < env.length - 1; i++) if (env[i] >= thr && env[i] >= env[i - 1] && env[i] >= env[i + 1]) onsets.push(+(i / fps).toFixed(3));
  return { bpm: +bpm.toFixed(2), firstBeat: +(bestPhase / fps).toFixed(3), beats, onsets, duration: x.length / SR };
}

function interp(a: Float32Array, i: number): number {
  const f = Math.floor(i); const t = i - f;
  return (a[f] ?? 0) * (1 - t) + (a[f + 1] ?? 0) * t;
}

if (import.meta.main) {
  const g = beatGrid(process.argv[2]);
  console.log(JSON.stringify({ bpm: g.bpm, firstBeat: g.firstBeat, duration: +g.duration.toFixed(2), beats: g.beats }, null, 0));
}
