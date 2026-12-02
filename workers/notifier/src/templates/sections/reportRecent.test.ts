// Features 3, 6 and 9: the weekly report's note + week-over-week section, and
// the reaction to the latest games in daily_plan / streak_at_risk.
import { describe, expect, it } from 'vitest';
import { boardImageUrl } from '../../board/url';
import { boardSecret } from '../../links';
import { SAMPLE_FULL, SAMPLE_MINIMAL } from '../../preview/sample';
import { blockHtml, blockText, type Block } from '../blocks';
import { renderEmail } from '../index';
import type { EmailData, EmailLinks, RecentGames } from '../types';
import { deltaSection, noteSection } from './report';
import { RATING_GAIN_MIN, recentLine, recentSection, ROUGH_DAY_BLUNDERS } from './recent';

const links: EmailLinks = {
  train: 'https://patternchess.com/training',
  dashboard: 'https://patternchess.com/dashboard',
  settings: 'https://email.patternchess.com/settings?t=x',
  unsubscribe: 'https://email.patternchess.com/unsubscribe?t=x',
  app: (key, path) => `https://patternchess.com${path}${path.includes('?') ? '&' : '?'}k=${key}`,
  email: 'https://email.patternchess.com',
  board: (fen, opts) => boardImageUrl('https://email.patternchess.com', fen, opts, boardSecret({})),
  sendId: null,
};

const EMOJI = /\p{Extended_Pictographic}/u;
const FALLBACK: Block[] = [{ kind: 'stats', rows: [['Days trained', '6 of 7']] }];
const html = (bs: Block[], d: EmailData = SAMPLE_FULL) => bs.map((b) => blockHtml(b, d)).join('\n');
const text = (bs: Block[], d: EmailData = SAMPLE_FULL) => bs.map((b) => blockText(b, d)).join('\n');

describe('noteSection', () => {
  it('renders the note under its label', () => {
    const bs = noteSection(SAMPLE_FULL);
    expect(bs).toEqual([{ kind: 'note', text: SAMPLE_FULL.note!.body, label: 'Notes on your week' }]);
    expect(html(bs)).toContain('Notes on your week');
    expect(text(bs)).toContain(SAMPLE_FULL.note!.body);
  });

  it('is omitted without a note (or with a blank one)', () => {
    expect(noteSection(SAMPLE_MINIMAL)).toEqual([]);
    expect(noteSection({ ...SAMPLE_MINIMAL, note: { body: '  ', source: 'claude' } })).toEqual([]);
  });

  it('escapes the note', () => {
    const d = { ...SAMPLE_MINIMAL, note: { body: 'a <b>bold</b> & move', source: 'claude' as const } };
    expect(html(noteSection(d), d)).toContain('a &lt;b&gt;bold&lt;/b&gt; &amp; move');
  });
});

describe('deltaSection', () => {
  it('falls back without the delta or the report', () => {
    expect(deltaSection(SAMPLE_MINIMAL, links, FALLBACK)).toBe(FALLBACK);
    expect(deltaSection({ ...SAMPLE_FULL, report: undefined }, links, FALLBACK)).toBe(FALLBACK);
  });

  it('shows each stat with its change vs last week', () => {
    const [table] = deltaSection(SAMPLE_FULL, links, FALLBACK);
    expect(table).toMatchObject({ kind: 'deltaStats', caption: 'Change vs the week before' });
    const rows = (table as Extract<Block, { kind: 'deltaStats' }>).rows;
    expect(rows).toContainEqual(['Days trained', '6 of 7', '+2']);
    expect(rows).toContainEqual(['Positions solved', '52 of 61', '+12']);
    expect(rows).toContainEqual(['Games played', '9', '-2']);
    expect(rows).toContainEqual(['Rating change', '+18', '']);
    expect(rows).toContainEqual(['Weekly leaderboard', '#7', '']);
  });

  it('adds personal bests, rungs, the motif and the toughest position as a board', () => {
    const bs = deltaSection(SAMPLE_FULL, links, FALLBACK);
    const t = text(bs);
    expect(t).toContain('New personal best: the most positions you have solved in a week.');
    expect(t).toContain('You climbed a rung on your path this week. The next one opens at 200 positions, 38 to go.');
    expect(t).toContain('Most-drilled pattern: Missed fork, 9 of 12 solved on the first try.');
    const board = bs.find((b) => b.kind === 'board') as Extract<Block, { kind: 'board' }>;
    expect(board.imageUrl.startsWith('https://email.patternchess.com/board/')).toBe(true);
    expect(board.href).toBe('https://patternchess.com/training?b=b-tough&k=drill');
    expect(board.caption).toContain('missed 3 times');
    expect(html(bs)).toContain('https://patternchess.com/path?k=path');
  });

  it('leaves out lines with nothing to say', () => {
    const d: EmailData = {
      ...SAMPLE_FULL,
      reportDelta: { ...SAMPLE_FULL.reportDelta!, rungsClimbed: 0, motifSuccess: null, toughest: null, personalBests: [] },
    };
    expect(deltaSection(d, links, FALLBACK).map((b) => b.kind)).toEqual(['deltaStats']);
  });

  it('several bests and rungs read naturally; the top of the path has no "next"', () => {
    const d: EmailData = {
      ...SAMPLE_FULL,
      reportDelta: { ...SAMPLE_FULL.reportDelta!, rungsClimbed: 2, nextRungAt: null, toNextRung: null, personalBests: ['most-solved-week', 'most-active-days', 'unknown-id'] },
    };
    const t = text(deltaSection(d, links, FALLBACK));
    expect(t).toContain('New personal bests: the most positions you have solved in a week and the most days you have trained in a week.');
    expect(t).toContain('You climbed 2 rungs on your path this week. That was the top rung.');
  });

  it('the weekly report renders with and without it, no emoji, "Elo" only', () => {
    for (const d of [SAMPLE_FULL, SAMPLE_MINIMAL]) {
      const e = renderEmail('weekly_report', d, links);
      expect(e.html + e.text).not.toMatch(EMOJI);
      expect(e.html + e.text).not.toMatch(/\bELO\b/);
    }
    const full = renderEmail('weekly_report', SAMPLE_FULL, links);
    expect(full.text).toContain('Notes on your week'.toUpperCase());
    expect(full.text).toContain('Days trained: 6 of 7 (+2)');
  });

  it('names the top motif once: the copy line yields to the delta line when they match', () => {
    const textOf = (d: EmailData) => renderEmail('weekly_report', { ...d, variantOverride: 'm2' }, links).text;
    const count = (d: EmailData, motif: string) => textOf(d).split(motif).length - 1;
    const motifSuccess = SAMPLE_FULL.reportDelta!.motifSuccess!;
    expect(motifSuccess.motif).toBe(SAMPLE_FULL.report!.topMotif);
    expect(count(SAMPLE_FULL, 'Missed fork')).toBe(1);
    expect(textOf(SAMPLE_FULL)).not.toContain('came up more than anything else');
    // No delta motif line: the copy line names it.
    const noDeltaMotif = { ...SAMPLE_FULL, reportDelta: { ...SAMPLE_FULL.reportDelta!, motifSuccess: null } };
    expect(count(noDeltaMotif, 'Missed fork')).toBe(1);
    expect(textOf(noDeltaMotif)).toContain('came up more than anything else');
    // Different motifs: both lines, each a different fact.
    const other = { ...SAMPLE_FULL, reportDelta: { ...SAMPLE_FULL.reportDelta!, motifSuccess: { ...motifSuccess, motif: 'Pin' } } };
    expect(textOf(other)).toContain('came up more than anything else');
    expect(count(other, 'Missed fork')).toBe(1);
  });
});

// --- feature 9 -------------------------------------------------------------------

const withRecent = (r: Partial<RecentGames>): EmailData => ({
  ...SAMPLE_MINIMAL,
  recent: { gamesYesterday: 3, blundersYesterday: 0, ratingNow: null, ratingWeekAgo: null, timeControl: null, ...r },
});

describe('recentSection', () => {
  it('says nothing without data or with 0 games yesterday', () => {
    expect(recentSection(SAMPLE_MINIMAL)).toEqual([]);
    expect(recentSection(withRecent({ gamesYesterday: 0, blundersYesterday: 9, ratingNow: 1600, ratingWeekAgo: 1500, timeControl: 'blitz' }))).toEqual([]);
  });

  it('a rough day at the threshold, not below', () => {
    expect(recentLine(withRecent({ blundersYesterday: ROUGH_DAY_BLUNDERS - 1 }))).toBeNull();
    expect(recentLine(withRecent({ blundersYesterday: ROUGH_DAY_BLUNDERS }))).toBe(
      'Yesterday was a rough one: 3 blunders in 3 games. Each of those is now a position from your own play, and drilling them is how they stop showing up.',
    );
  });

  it('a rating gain at the threshold, never a drop', () => {
    const r = { ratingWeekAgo: 1500, timeControl: 'blitz' };
    expect(recentLine(withRecent({ ...r, ratingNow: 1500 + RATING_GAIN_MIN - 1 }))).toBeNull();
    expect(recentLine(withRecent({ ...r, ratingNow: 1500 + RATING_GAIN_MIN }))).toBe(
      'Your blitz rating is up <b>10</b> this week, to 1510. The training is showing up in your games.',
    );
    expect(recentLine(withRecent({ ...r, ratingNow: 1450, blundersYesterday: 0 }))).toBeNull();
    expect(recentLine(withRecent({ ...r, ratingNow: 1530, timeControl: null }))).toBeNull();
  });

  it('both in one paragraph; singulars', () => {
    expect(recentLine(withRecent({ gamesYesterday: 1, blundersYesterday: 4, ratingNow: 1530, ratingWeekAgo: 1500, timeControl: 'rapid' }))).toBe(
      'Yesterday was a rough one: 4 blunders in 1 game. Your rapid rating is still up <b>30</b> on the week, and those positions are in your queue now.',
    );
  });

  it('shows up in daily_plan and streak_at_risk', () => {
    const d = withRecent({ blundersYesterday: 5 });
    for (const kind of ['daily_plan', 'streak_at_risk'] as const) {
      const e = renderEmail(kind, d, links);
      expect(e.text).toContain('Yesterday was a rough one');
      expect(e.html + e.text).not.toMatch(EMOJI);
    }
  });
});
