// Features 3 + 6 for the weekly report.
//   noteSection   (feature 3) the personal note from d.note (email_notes,
//                 written by scripts/email/notes.ts) as a 'note' block; []
//                 without one.
//   deltaSection  (feature 6) this week's stats with the change vs the week
//                 before ('deltaStats'), then one line each for new personal
//                 bests, path rungs climbed and the most-drilled motif's
//                 first-try success, then the toughest position as a board
//                 linking to its drill. Returns `fallback` (the plain stats
//                 table) without d.reportDelta or d.report.
// Words: copy/report_extras/<locale>.ts.
import { reportExtrasCopy } from '../../copy/report_extras';
import type { PersonalBestId } from '../../facts/reportMath';
import { signedChange } from '../../facts/reportMath';
import type { Block } from '../blocks';
import { drillPath } from './featured';
import { esc, num } from '../format';
import type { EmailData, EmailLinks } from '../types';

export function noteSection(d: EmailData): Block[] {
  const body = d.note?.body?.trim();
  // Notes are written in English only (scripts/email/notes.ts): never put one
  // inside an es/pt email (a player who switched language after Saturday's run).
  if (!body || d.locale !== 'en') return [];
  return [{ kind: 'note', text: body, label: reportExtrasCopy(d.locale).copy.noteLabel }];
}

export function deltaSection(d: EmailData, links: EmailLinks, fallback: Block[]): Block[] {
  const r = d.report;
  const x = d.reportDelta;
  if (!r || !x) return fallback;
  const { copy } = reportExtrasCopy(d.locale);
  const p = x.previous;
  const rows: Array<[string, string, string]> = [
    [copy.rows.days, copy.daysValue(num(r.activeDays)), signedChange(r.activeDays, p.activeDays)],
    [copy.rows.solved, copy.solvedValue(num(r.solved), num(r.attempted)), signedChange(r.solved, p.solved)],
    [copy.rows.mastered, num(r.newlyMastered), signedChange(r.newlyMastered, p.newlyMastered)],
    [copy.rows.games, num(r.gamesPlayed), signedChange(r.gamesPlayed, p.gamesPlayed)],
    [copy.rows.minutes, copy.minutesValue(num(r.minutes)), signedChange(r.minutes, p.minutes)],
  ];
  if (r.eloChange != null) rows.push([copy.rows.rating, `${r.eloChange >= 0 ? '+' : ''}${r.eloChange}`, '']);
  if (r.leaderboardRank != null) rows.push([copy.rows.rank, `#${r.leaderboardRank}`, '']);
  const out: Block[] = [{ kind: 'deltaStats', rows, caption: copy.deltaCaption }];

  const bests = x.personalBests
    .map((id) => copy.personalBest[id as PersonalBestId])
    .filter((s): s is string => typeof s === 'string');
  if (bests.length) out.push({ kind: 'p', html: copy.personalBests(bests) });

  if (x.rungsClimbed > 0) {
    const pathLink = (words: string) => `<a href="${esc(links.app('path', '/path'))}" style="color:inherit;">${esc(words)}</a>`;
    const toNext = x.toNextRung != null && x.nextRungAt != null ? num(x.toNextRung) : null;
    out.push({ kind: 'p', html: copy.rungs(x.rungsClimbed, pathLink, toNext, x.nextRungAt != null ? num(x.nextRungAt) : null) });
  }

  const m = x.motifSuccess;
  if (m && m.attempted > 0) out.push({ kind: 'p', html: copy.motif(esc(m.motif), num(m.solved), num(m.attempted)) });

  const t = x.toughest;
  if (t && t.fen) {
    const orientation = t.fen.split(' ')[1] === 'b' ? 'black' : 'white';
    out.push({
      kind: 'board',
      imageUrl: links.board(t.fen, { orientation }),
      alt: copy.toughestAlt,
      caption: copy.toughestCaption(num(t.misses)),
      linkLabel: copy.toughestLink,
      fen: t.fen,
      href: links.app('drill', drillPath(t.blunderId)),
    });
  }
  return out;
}
