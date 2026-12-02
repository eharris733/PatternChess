/**
 * Win-back message templates for the admin outreach queue (/analytics). One
 * short, personal question per funnel segment: easy to answer in a line,
 * good-natured, and with no pitch and no link (people reply to a question;
 * a link reads as an ad, and Lichess's spam filter flags links to strangers).
 * The admin reads and edits each one before it goes out: Lichess leads by
 * "Send on Lichess" (one API call per click), chess.com leads by hand, Google
 * signups by email.
 */
import type { OutreachSegment, UnreachableReason } from '../hooks/useOutreach';

/** Why a lead is marked "Can't message" (the only source of these labels). */
export const UNREACHABLE_REASON_LABEL: Record<UnreachableReason, string> = {
  lichess_closed: "Doesn't accept new messages on Lichess",
  manual: 'Marked by hand',
};

export interface OutreachTemplateVars {
  username: string | null;
  blunders: number | null;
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

function hi(username: string | null): string {
  return username ? `Hi ${username}!` : 'Hi!';
}

const ME = "I'm Elliot, I make PatternChess.";

export function outreachMessage(segment: OutreachSegment, v: OutreachTemplateVars): string {
  switch (segment) {
    case 'demo_only':
      return `${hi(v.username)} ${ME} You looked up your games on it a little while back, and I'm curious: what's the one thing in your chess you most want to fix right now?`;
    case 'signed_up_not_connected':
      return `${hi(v.username)} ${ME} You made an account but never got as far as your games. What was the first thing that felt off? A one-word answer is perfect.`;
    case 'connected_no_games':
      return `${hi(v.username)} ${ME} Your games never showed up after you signed up, which is on me. What did you see when it got stuck?`;
    case 'synced_never_trained':
    case 'contacted': {
      const found =
        v.blunders && v.blunders > 0
          ? `It found ${v.blunders} positions from your games`
          : 'It found positions from your games';
      return `${hi(v.username)} ${ME} ${found}, but you never got to drilling them. What would have made it worth five minutes of your day?`;
    }
  }
}
