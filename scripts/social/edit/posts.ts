// The three posts for one edit (Instagram Reel, TikTok, YouTube Short), sent to
// Buffer as reminders: Buffer pushes each one to the phone at 7:30 pm and the
// trending sound is added in the app (no API can attach one). Every caption
// opens with a note naming the sound, which viral chess Short it comes from and
// what else to set; it ends at the ✂️ line, which is deleted before posting.

import type { Clip } from './videos.ts';

export type Platform = 'instagram' | 'tiktok' | 'youtube';
export const PLATFORMS: Platform[] = ['instagram', 'tiktok', 'youtube'];

export const CUT_LINE = '✂️ DELETE FROM HERE UP BEFORE POSTING ✂️';

const PITCH =
  'Intermediate players lose like this all the time: they grab material without checking the forcing moves first, then repeat the same blunder for months because nothing shows it to them. PatternChess finds the blunders in your own Lichess and Chess.com games and drills them until they stop happening.';

/** The note at the top of a caption: which sound, why, and the per-app steps. */
export function soundNote(e: Clip, platform: Platform): string {
  const s = e.sound;
  // the stock track often runs at another tempo, and the edit is cut to this one
  const match = `It should sound like youtube.com/shorts/${s.ref} (about ${Math.round(s.bpm)} BPM).`;
  const steps =
    platform === 'youtube'
      ? `In the YouTube app open youtube.com/shorts/${s.ref}, tap the sound, "Use this sound", then add this video from the gallery. Paste the title from Buffer.`
      : platform === 'instagram'
        ? `Tap the music note, search this exact version and start it on a beat. ${match} Turn Trial reel ON.`
        : `Tap "Add sound", search this exact version and start it on a beat. ${match}`;
  return [`🎵 SOUND: ${s.name}`, `Why: it's on ${s.proof}.`, steps, ...(e.post.pin ? [`📌 AFTER POSTING, comment this and pin it: ${e.post.pin}`] : []), CUT_LINE].join('\n');
}

const TRAP_TAGS: [string, string, string] = ['chesstraps', 'chessopenings', 'chessgame'];
const TAGS: Record<Platform, (tag: string, more: [string, string, string]) => string[]> = {
  // Instagram allows five; a few precise ones beat generic tags
  instagram: (t, m) => ['chess', t, ...m],
  // #chesstok is the community tag; TikTok search also reads the caption text
  tiktok: (t, m) => ['chess', 'chesstok', t, m[0], m[1]],
  youtube: () => ['chess', 'chessgame', 'chesstactics'],
};
const tags = (p: Platform, post: Clip['post']) => [...new Set(TAGS[p](post.tag, post.tags ?? TRAP_TAGS))].map((x) => `#${x}`).join(' ');

/** The caption to publish (no sound note). */
export function caption(e: Clip, platform: Platform): string {
  const { hook, story, pitch = PITCH, ask = 'Would you have fallen for it?' } = e.post;
  if (platform === 'tiktok') return `${hook} ${story} ${pitch} ${ask} (link in bio)\n\n${tags('tiktok', e.post)}`;
  if (platform === 'youtube') return `${story}\n\n${pitch} Start free: https://patternchess.com\n\n${tags('youtube', e.post)}`;
  return `${hook}\n\n${story}\n\n${pitch}\n\n${ask} Link in bio.\n\n${tags('instagram', e.post)}`;
}

/** YouTube title: the hook plus hashtags, within YouTube's 100 characters. */
export function youtubeTitle(e: Clip): string {
  const t = `${e.post.hook} #chess #${e.post.tag} #shorts`;
  return t.length <= 100 ? t : `${e.post.hook} #chess #shorts`.slice(0, 100);
}

/** What goes into Buffer: the sound note, then the caption. */
export function reminderText(e: Clip, platform: Platform): string {
  return `${soundNote(e, platform)}\n\n${caption(e, platform)}`;
}
