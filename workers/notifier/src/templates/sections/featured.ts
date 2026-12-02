// Feature 1: "your own position". A board image of d.featured (board/url.ts,
// served by the Worker's /board/ route), "You played Nc3 here. What's
// stronger?", the game's context, and a tracked deep link straight to that
// drill: /training?b=<blunderId> (TrainingRoute turns it into a one-position
// focus; the sign-in redirect keeps the query). The best move is never shown:
// the drill is the reveal. Included by daily_plan, streak_at_risk, ready and
// winback; [] without d.featured.
import { featuredCopy } from '../../copy/featured';
import type { Block } from '../blocks';
import type { EmailData, EmailLinks, FeaturedPosition } from '../types';

/** The app path that opens this one position at /training. */
export function drillPath(blunderId: string): string {
  return `/training?b=${encodeURIComponent(blunderId)}`;
}

/** "White to move · move 4 · Blitz 3+2 · Nov 28 · Italian Game" */
export function featuredDetail(f: FeaturedPosition, d: Pick<EmailData, 'locale'>): string {
  const c = featuredCopy(d.locale);
  return [c.toMove(c.side[f.sideToMove]), c.move(f.moveNumber), f.timeControl, c.date(f.gameDate), f.openingName]
    .filter((x): x is string => !!x)
    .join(' · ');
}

export function featuredSection(d: EmailData, links: EmailLinks): Block[] {
  const f = d.featured;
  if (!f) return [];
  const c = featuredCopy(d.locale);
  return [
    {
      kind: 'board',
      imageUrl: links.board(f.fen, { orientation: f.orientation }),
      alt: c.alt(c.side[f.sideToMove], f.moveNumber, f.openingName ?? null),
      caption: c.question(f.playedSan),
      detail: featuredDetail(f, d),
      linkLabel: c.link,
      fen: f.fen,
      href: links.app('drill', drillPath(f.blunderId)),
    },
  ];
}
