/**
 * Win-back messages for the admin outreach queue (/analytics), Lichess and
 * chess.com. The voice is grassroots on purpose: a real person from a
 * two-person project writing to one chess player, never a product pitch.
 *
 * Rules (2026-12-06):
 * - Say it's a small team ("me and a friend", "just two of us"); it explains
 *   why a stranger is writing.
 * - Lead with ONE true fact from their own games (`OutreachFact`, computed
 *   from data, never written by an AI) or, without one, an honest "what did
 *   we get wrong" question. Never both, never a vague claim.
 * - End with a question answered by "yes" or a few words ("want me to send
 *   it?"). No link in a first message: the link goes in the reply they asked
 *   for (Lichess's spam filter flags links to strangers).
 * - No product words (spaced repetition, woodpecker, "train"), under ~50
 *   words, never name an opponent.
 *
 * Every segment has two variants with stable ids (`<segment>/<fact|plain>/<a|b>`),
 * stored on the send (`lead_outreach.variant`) so replies and returns can be
 * compared per variant. Never reuse a retired id for different words.
 * The admin reads and edits each message before it goes out.
 */
import type { OutreachSegment, UnreachableReason } from '../hooks/useOutreach';
import type { Motif } from '../chess/motifs';
import type { BlunderFact, OpeningFact, OutreachFact } from '../lib/outreachFacts';

/** Why a lead is marked "Can't message" (the only source of these labels). */
export const UNREACHABLE_REASON_LABEL: Record<UnreachableReason, string> = {
  lichess_closed: "Doesn't accept new messages on Lichess",
  manual: 'Marked by hand',
};

export interface OutreachTemplateVars {
  username: string | null;
  blunders: number | null;
  /** One fact from their games; null/undefined → the plain question variants. */
  fact?: OutreachFact | null;
}

export interface OutreachDraft {
  /** Stable variant id, e.g. "demo_only/fact/a". */
  id: string;
  text: string;
}

export const OUTREACH_SEGMENT_LABEL: Record<OutreachSegment, string> = {
  demo_only: 'Tried the demo',
  signed_up_not_connected: 'No account linked',
  connected_no_games: 'No games imported',
  synced_never_trained: 'Never trained',
  contacted: 'Contacted',
};

export const OUTREACH_SEGMENT_HINT: Record<OutreachSegment, string> = {
  demo_only: 'Entered a username on the landing page and never signed up.',
  signed_up_not_connected: 'Signed up without linking Lichess or chess.com. Email only.',
  connected_no_games: 'Linked a handle, but no games arrived.',
  synced_never_trained: 'Games analyzed, blunders waiting, never drilled one.',
  contacted: 'Everyone you have messaged, with what they did since.',
};

/** Who we are, in one clause. Keep it true. */
const ORIGIN = 'the site me and a friend made last summer';

/** "you {phrase} 6 times": past tense, plain words, one per motif. */
export const MOTIF_PHRASE: Record<Motif, string> = {
  hangingPiece: 'missed a free piece',
  leftPieceHanging: 'left a piece hanging',
  missedMate: 'missed a mate',
  allowedMate: 'walked into a mate',
  missedFork: 'missed a fork',
  allowedFork: 'walked into a fork',
  missedSkewer: 'missed a skewer',
  allowedSkewer: 'walked into a skewer',
  missedPin: 'missed a pin',
  allowedPin: 'walked into a pin',
  missedDiscoveredAttack: 'missed a discovered attack',
  allowedDiscoveredAttack: 'walked into a discovered attack',
  backRankWeakness: 'got caught on the back rank',
  trappedPiece: 'got a piece trapped',
  defensiveMistake: 'missed the one move that held',
};

function hey(username: string | null): string {
  return username ? `hey ${username}` : 'hey';
}

/** "you missed a fork 6 times, 2 of them when you were winning" */
export function motifSentence(f: BlunderFact): string {
  const base = `you ${MOTIF_PHRASE[f.motif]} ${f.count} times`;
  if (f.whileWinning <= 0) return base;
  const which =
    f.whileWinning === f.count ? 'every one of them' : f.whileWinning === 1 ? 'one of them' : `${f.whileWinning} of them`;
  return `${base}, ${which} when you were winning`;
}

/** "you've lost 7 of your last 10 games as Black in the Caro-Kann Defense" */
export function openingSentence(f: OpeningFact): string {
  const side = f.color === 'white' ? 'White' : 'Black';
  return `you've lost ${f.lost} of your last ${f.played} games as ${side} in the ${f.opening}`;
}

/** Every variant for a lead, default first. */
export function outreachVariants(segment: OutreachSegment, v: OutreachTemplateVars): OutreachDraft[] {
  const u = v.username;
  const fact = v.fact ?? null;
  switch (segment) {
    case 'demo_only': {
      if (fact?.kind === 'opening') {
        const s = openingSentence(fact);
        return [
          {
            id: 'demo_only/fact/a',
            text: `${hey(u)}, you put your username into PatternChess a while back (${ORIGIN}). I got curious and looked at your games again: ${s}. want me to send you the spot where you keep going wrong?`,
          },
          {
            id: 'demo_only/fact/b',
            text: `${hey(u)}! saw you checked out PatternChess. it's just two of us making it, so I'm messaging people one by one. I looked at your recent games and ${s}. want me to send you the spot where you keep going wrong?`,
          },
        ];
      }
      return [
        {
          id: 'demo_only/plain/a',
          text: `${hey(u)}, I saw you tried out PatternChess, ${ORIGIN}. it's just two of us, so I'm messaging people one by one. what did you think when it went through your games? even one word helps`,
        },
        {
          id: 'demo_only/plain/b',
          text: `${hey(u)}! you put your username into PatternChess a while back. no pitch, I'm one of the two people making it and trying to figure out what we got wrong. what made you leave?`,
        },
      ];
    }
    case 'signed_up_not_connected':
      return [
        {
          id: 'signed_up_not_connected/plain/a',
          text: `${hey(u)}, I'm one of the two people making PatternChess. you made an account but never got to your games. no pitch, I'm trying to figure out what we got wrong. what made you bounce?`,
        },
        {
          id: 'signed_up_not_connected/plain/b',
          text: `${hey(u)}! I saw you signed up for PatternChess, ${ORIGIN}. it never got as far as your games. what was the first thing that felt off? one word is plenty`,
        },
      ];
    case 'connected_no_games':
      return [
        {
          id: 'connected_no_games/plain/a',
          text: `${hey(u)}, I'm one of the two people making PatternChess. you made an account but your games never loaded, which is probably our fault. do you remember what you saw? even "it just sat there" helps`,
        },
        {
          id: 'connected_no_games/plain/b',
          text: `${hey(u)}! saw you signed up for PatternChess (me and a friend made it last summer). your games never showed up, which is on us. did it get stuck, or show an error?`,
        },
      ];
    case 'synced_never_trained':
    case 'contacted': {
      if (fact?.kind === 'motif') {
        const s = motifSentence(fact);
        return [
          {
            id: 'never_trained/fact/a',
            text: `${hey(u)}, I saw you tried out PatternChess, ${ORIGIN}. it went through your games and one thing jumped out: ${s}. want me to send you the one from your last game?`,
          },
          {
            id: 'never_trained/fact/b',
            text: `${hey(u)}! I'm one of the two people who make PatternChess. you signed up but never got to the training part. it went through your games and ${s}. want me to show you the worst one?`,
          },
        ];
      }
      const found =
        v.blunders && v.blunders > 0 ? `${v.blunders} spots in your games` : 'a few spots in your games';
      return [
        {
          id: 'never_trained/plain/a',
          text: `${hey(u)}, I saw you tried out PatternChess, ${ORIGIN}. it found ${found} where the game turned, but you never got to them. want me to send you the worst one?`,
        },
        {
          id: 'never_trained/plain/b',
          text: `${hey(u)}! one of the two people making PatternChess here. it found ${found} where things turned and you never got to look at them. was something off, or just not the right time?`,
        },
      ];
    }
  }
}

/** Default variant per lead: stable per lead key, so the two variants split the leads. */
export function defaultVariantIndex(leadKey: string, count: number): number {
  let h = 0;
  for (let i = 0; i < leadKey.length; i++) h = (h * 31 + leadKey.charCodeAt(i)) | 0;
  return count > 0 ? Math.abs(h) % count : 0;
}

/** The lead's default draft (its A/B variant by lead key). */
export function outreachDraft(
  segment: OutreachSegment,
  v: OutreachTemplateVars,
  leadKey: string,
  index?: number,
): OutreachDraft {
  const all = outreachVariants(segment, v);
  const i = index ?? defaultVariantIndex(leadKey, all.length);
  return all[((i % all.length) + all.length) % all.length];
}

/** Text of the first variant (kept for callers that don't track variants). */
export function outreachMessage(segment: OutreachSegment, v: OutreachTemplateVars): string {
  return outreachVariants(segment, v)[0].text;
}
