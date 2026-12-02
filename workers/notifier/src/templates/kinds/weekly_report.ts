// weekly_report: local Sunday for players who have trained (rules/weekly_report.ts).
// Copy and its variants live in copy/weekly_report/<locale>.ts.
import { weeklyReportCopy } from '../../copy/weekly_report';
import { EMPTY_REPORT } from '../../copy/weekly_report/en';
import { pickSlots } from '../../copy/variants';
import type { Block } from '../blocks';
import { layout } from '../layout';
import { deltaSection, noteSection } from '../sections/report';
import { hi } from '../format';
import type { EmailData, EmailLinks, RenderedEmail } from '../types';

/**
 * The copy's top-motif line repeats the delta section's "most-drilled pattern"
 * line when both name the same motif, so it goes out only when the delta
 * section prints no motif line (no d.reportDelta / motifSuccess) or a
 * different one.
 */
function deltaNamesMotif(d: EmailData): boolean {
  const m = d.reportDelta?.motifSuccess;
  return !!(d.report && m && m.attempted > 0 && m.motif === d.report.topMotif);
}

export function renderWeeklyReport(d: EmailData, links: EmailLinks): RenderedEmail {
  const { copy, locale } = weeklyReportCopy(d.locale);
  const { values: s, variant } = pickSlots('weekly_report', locale, copy.slots, d);
  const r = d.report ?? EMPTY_REPORT;
  const t = copy.stats;
  const rows: Array<[string, string]> = [
    [t.daysTrained, t.daysValue(r.activeDays)],
    [t.solved, t.solvedValue(r.solved, r.attempted)],
    [t.mastered, String(r.newlyMastered)],
    [t.games, String(r.gamesPlayed)],
    [t.time, t.minutesValue(r.minutes)],
  ];
  if (r.eloChange != null) rows.push([t.rating, `${r.eloChange >= 0 ? '+' : ''}${r.eloChange}`]);
  if (r.leaderboardRank != null) rows.push([t.leaderboard, `#${r.leaderboardRank}`]);
  const blocks: Block[] = [
    { kind: 'p', html: hi(d) },
    { kind: 'p', html: s.headline },
    ...noteSection(d),
    { kind: 'streak' },
    ...deltaSection(d, links, [{ kind: 'stats', rows }]),
    ...(s.motif && !deltaNamesMotif(d) ? [{ kind: 'p' as const, html: s.motif }] : []),
    { kind: 'p', html: s.community },
    { kind: 'p', html: s.closer },
    { kind: 'cta', label: copy.cta, href: links.dashboard },
    ...(d.nearbyEvents?.items.length ? [{ kind: 'events' as const, events: d.nearbyEvents }] : []),
  ];
  return layout({ subject: s.subject, preheader: s.preheader, label: copy.label, variant, blocks }, d, links);
}
