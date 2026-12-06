// Word-level transcript of a voice recording, for the list videos' captions and
// reveal timing. Runs Whisper locally through @huggingface/transformers (free,
// CPU; the model downloads from huggingface.co on first use and is cached).
// Install it on demand: `npm i --no-save @huggingface/transformers`.
import { spawnSync } from 'node:child_process';

export interface Word { w: string; t0: number; t1: number }

/** Decodes any audio file to 16 kHz mono float32 with ffmpeg. */
export function decode16k(path: string): Float32Array {
  const r = spawnSync('ffmpeg', ['-loglevel', 'error', '-i', path, '-ac', '1', '-ar', '16000', '-f', 'f32le', 'pipe:1'], {
    maxBuffer: 1 << 30,
  });
  if (r.status !== 0) throw new Error(`ffmpeg could not decode ${path}: ${r.stderr}`);
  const b = r.stdout;
  return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4).slice();
}

type Chunk = { text: string; timestamp: [number, number | null] };

/** Spreads a chunk's words over its span by length (fallback when word stamps are missing). */
function spread(chunks: Chunk[], end: number): Word[] {
  const out: Word[] = [];
  for (const c of chunks) {
    const words = c.text.trim().split(/\s+/).filter(Boolean);
    const a = c.timestamp[0];
    const b = c.timestamp[1] ?? end;
    const total = words.reduce((s, w) => s + w.length + 1, 0);
    let t = a;
    for (const w of words) {
      const d = ((w.length + 1) / total) * (b - a);
      out.push({ w, t0: t, t1: t + d });
      t += d;
    }
  }
  return out;
}

export async function transcribe(path: string): Promise<Word[]> {
  const audio = decode16k(path);
  const seconds = audio.length / 16000;
  const { pipeline } = await import('@huggingface/transformers');
  const model = process.env.LISTS_WHISPER_MODEL ?? 'onnx-community/whisper-base_timestamped';
  const asr = await pipeline('automatic-speech-recognition', model, { dtype: 'fp32' });
  const opts = { chunk_length_s: 30, stride_length_s: 5, language: 'english', task: 'transcribe' };
  try {
    const r = (await asr(audio, { ...opts, return_timestamps: 'word' })) as { chunks?: Chunk[] };
    const words = (r.chunks ?? [])
      .map((c) => ({ w: c.text.trim(), t0: c.timestamp[0], t1: c.timestamp[1] ?? c.timestamp[0] + 0.3 }))
      .filter((x) => x.w);
    if (words.length) return words;
  } catch (e) {
    console.warn(`word timestamps failed (${(e as Error).message}); using segment timestamps`);
  }
  const r = (await asr(audio, { ...opts, return_timestamps: true })) as { chunks?: Chunk[] };
  return spread(r.chunks ?? [], seconds);
}
