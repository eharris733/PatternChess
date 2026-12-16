// What Claude looks at for one Short: a contact sheet of 10 frames and the
// original-language auto captions. Fetched with yt-dlp, kept only as the
// sheet and the transcript (the video file is deleted), cached per video.
// Needs yt-dlp and ffmpeg (brew install yt-dlp ffmpeg).

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export interface Media {
  sheetPath: string;
  /** Seconds of each frame on the sheet, left to right, top to bottom (5 per row). */
  frameTimes: number[];
  /** "[0:03] line" per caption event, or null when the Short has no captions. */
  transcript: string | null;
  durationSec: number;
}

const FRAMES = 10;

export async function fetchMedia(videoId: string, cacheDir: string): Promise<Media> {
  const dir = join(cacheDir, videoId);
  const metaPath = join(dir, 'media.json');
  if (existsSync(metaPath)) return JSON.parse(readFileSync(metaPath, 'utf8')) as Media;
  mkdirSync(dir, { recursive: true });
  const url = `https://www.youtube.com/shorts/${videoId}`;
  const common = ['--no-update', '--no-playlist', '--quiet', '--no-warnings'];

  // Captions first, best effort: only the original-language auto track.
  // Asking for translated tracks ("en" on a non-English Short, or en.*) is what
  // trips YouTube's 429s.
  let transcript: string | null = null;
  try {
    await run(
      'yt-dlp',
      [...common, '--skip-download', '--write-auto-subs', '--write-subs', '--sub-langs', '.*-orig', '--sub-format', 'json3', '-o', join(dir, 'captions.%(ext)s'), url],
      { timeout: 60_000 },
    );
  } catch {
    /* no captions, or rate-limited: the frames still carry the on-screen text */
  }
  const capFile = readdirSync(dir).find((f) => f.startsWith('captions.') && f.endsWith('.json3'));
  if (capFile) {
    transcript = json3ToText(readFileSync(join(dir, capFile), 'utf8'));
    rmSync(join(dir, capFile));
  }

  // A small copy of the video, only long enough to cut frames from.
  await run('yt-dlp', [...common, '-f', 'bv*[height<=720]/b[height<=720]/b', '-o', join(dir, 'video.%(ext)s'), url], {
    timeout: 180_000,
  });
  const video = readdirSync(dir).find((f) => f.startsWith('video.'));
  if (!video) throw new Error(`yt-dlp saved no video for ${videoId}`);
  const videoPath = join(dir, video);

  try {
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', videoPath]);
    const durationSec = Number(stdout.trim()) || 0;
    const frameTimes = sheetTimes(durationSec);
    for (const [i, t] of frameTimes.entries()) {
      await run('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', videoPath, '-frames:v', '1', '-vf', 'scale=270:-2', '-y', join(dir, `f_${String(i + 1).padStart(2, '0')}.jpg`)]);
    }
    const sheetPath = join(dir, 'sheet.jpg');
    await run('ffmpeg', ['-v', 'error', '-start_number', '1', '-i', join(dir, 'f_%02d.jpg'), '-vf', 'tile=5x2:padding=4:color=white', '-frames:v', '1', '-y', sheetPath]);
    const media: Media = { sheetPath, frameTimes, transcript, durationSec };
    writeFileSync(metaPath, JSON.stringify(media, null, 2));
    return media;
  } finally {
    for (const f of readdirSync(dir)) if (f.startsWith('video.') || /^f_\d+\.jpg$/.test(f)) rmSync(join(dir, f));
  }
}

/** The hook gets three frames (0s, 1s, 2.5s); the rest spread evenly to the end. */
export function sheetTimes(durationSec: number): number[] {
  const end = Math.max(3, durationSec - 0.5);
  const head = [0, 1, 2.5];
  const rest = FRAMES - head.length;
  const tail = Array.from({ length: rest }, (_, i) => 2.5 + ((end - 2.5) * (i + 1)) / rest);
  return [...head, ...tail].map((t) => Math.round(Math.min(t, end) * 10) / 10);
}

export function json3ToText(raw: string): string | null {
  let data: { events?: { tStartMs?: number; segs?: { utf8?: string }[] }[] };
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const lines: string[] = [];
  for (const e of data.events ?? []) {
    const text = (e.segs ?? []).map((s) => s.utf8 ?? '').join('').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const sec = Math.floor((e.tStartMs ?? 0) / 1000);
    lines.push(`[${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}] ${text}`);
  }
  return lines.length ? lines.join('\n') : null;
}

export const fmtTime = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
