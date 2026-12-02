// Features 1, 5 and 12 on the rendering side: the featured board, the full
// plan block and planLine, and the lesson_open email.
import { describe, expect, it } from 'vitest';
import { linkSecret } from '../../links';
import { buildLinks } from '../../outbox';
import { SAMPLE_FULL, SAMPLE_MINIMAL } from '../../preview/sample';
import { lessonOpenCopy } from '../../copy/lesson_open';
import { blockHtml, blockText } from '../blocks';
import { planLine } from '../format';
import { renderEmail } from '../index';
import type { EmailData } from '../types';
import { drillPath, featuredSection } from './featured';
import { planRows, planSection } from './plan';

const BASES = { app: 'https://patternchess.com', email: 'https://email.patternchess.com' };
const EMOJI = /\p{Extended_Pictographic}/u;
const untracked = buildLinks(BASES, 'daily_plan', 'tok');
const tracked = buildLinks(BASES, 'daily_plan', 'tok', undefined, { sendId: 7, secret: linkSecret({}) });

describe('featured position', () => {
  it('is a board image of the position with a deep link to that drill', () => {
    const [b] = featuredSection(SAMPLE_FULL, untracked);
    expect(b).toMatchObject({
      kind: 'board',
      imageUrl: expect.stringMatching(
        /^https:\/\/email\.patternchess\.com\/board\/v1\/[A-Za-z0-9_-]{12}\/r1bqkb1r-pppp1ppp-2n2n2-4p2Q-2B1P3-8-PPPP1PPP-RNB1K1NR-w\.png$/,
      ),
      caption: "You played Nc3 here. What's stronger?",
      detail: 'White to move · move 4 · Blitz 3+2 · Nov 28 · Italian Game',
    });
    if (b.kind !== 'board') throw new Error('board');
    expect(b.href).toContain('/training?b=b-sample');
    expect(drillPath('a b')).toBe('/training?b=a%20b');
    const html = blockHtml(b, SAMPLE_FULL);
    expect(html).toContain('width="320" height="320"');
    expect(html).toContain('alt="Chess position from one of your games (Italian Game): White to move, move 4."');
    const text = blockText(b, SAMPLE_FULL);
    expect(text).toContain('FEN: r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
    expect(text).toContain('Find the stronger move: https://patternchess.com/training?b=b-sample');
    expect(text.split(b.caption!).length - 1).toBe(1);
    // Without a link label (the milestone board) the caption still appears once, then the bare URL.
    const bare = blockText({ ...b, linkLabel: undefined }, SAMPLE_FULL);
    expect(bare.split(b.caption!).length - 1).toBe(1);
    expect(bare.split('\n').at(-1)).toBe(b.href);
  });

  it('tracks the deep link through /r/ as the drill key', () => {
    const [b] = featuredSection(SAMPLE_FULL, tracked);
    if (b.kind !== 'board') throw new Error('board');
    expect(b.href).toMatch(/^https:\/\/email\.patternchess\.com\/r\/7\/drill\?/);
    expect(decodeURIComponent(b.href)).toContain('/training?b=b-sample');
  });

  it('flips for Black and is omitted without a position', () => {
    const black: EmailData = { ...SAMPLE_FULL, featured: { ...SAMPLE_FULL.featured!, sideToMove: 'black', orientation: 'black' } };
    const [b] = featuredSection(black, untracked);
    if (b.kind !== 'board') throw new Error('board');
    expect(b.imageUrl).toMatch(/-b\.png$/);
    expect(b.detail).toMatch(/^Black to move/);
    expect(featuredSection(SAMPLE_MINIMAL, untracked)).toEqual([]);
  });

  it('never shows the best move in any email that carries the board', () => {
    for (const kind of ['daily_plan', 'streak_at_risk', 'ready', 'winback'] as const) {
      const e = renderEmail(kind, SAMPLE_FULL, buildLinks(BASES, kind, 'tok'));
      for (const part of [e.subject, e.preheader, e.html, e.text]) expect(part).not.toContain('Qxf7');
    }
  });
});

describe('full plan', () => {
  it("lists the steps in the app's order with today's progress and links", () => {
    const rows = planRows(SAMPLE_FULL, untracked);
    expect(rows.map((r) => [r.label, r.value, r.detail])).toEqual([
      ["Today's lesson", '0/1 today', 'Caro-Kann Foundations · Day 3: What the Caro-Kann is really about'],
      ['Fix 10 blunders', '0/10 today', '23 in queue'],
      ['Review 3 openings', '1/3 today', '5 in queue'],
      ['Play 2 endgames', '0/2 today', '1 in queue'],
      ['Play 1 game', '', 'Unlocks when your plan is done.'],
    ]);
    expect(rows[0].href).toContain('/courses/caro-kann-foundations/3');
    expect(rows[1].href).toContain('/training');
    expect(rows[2].href).toContain('/openings');
    expect(rows[3].href).toContain('/endgames');
    expect(rows[4].href).toBeUndefined();
  });

  it('leaves out steps with no material, marks finished ones done, and says when a queue is clear', () => {
    const d: EmailData = {
      ...SAMPLE_FULL,
      plan: {
        positions: { goal: 10, due: 0, today: 12 },
        openings: { goal: 0, due: 0, today: 0 },
        endgames: { goal: 0, due: 0 },
        lesson: { courseTitle: 'Stop Hanging Pieces', day: 1, title: 'x', slug: 's', doneToday: true },
        games: { goal: 0 },
      },
    };
    expect(planRows(d, untracked).map((r) => [r.label, r.value, r.detail, !!r.done])).toEqual([
      ["Today's lesson", 'Done', 'Stop Hanging Pieces: done for today', true],
      ['Fix 10 blunders', 'Done', 'Queue clear: practice ahead', true],
    ]);
  });

  it('falls back to the kind’s own rows without d.plan, and renders HTML + text with it', () => {
    const fallback = [{ kind: 'p' as const, html: 'fallback' }];
    expect(planSection(SAMPLE_MINIMAL, untracked, fallback)).toBe(fallback);
    const [b] = planSection(SAMPLE_FULL, untracked, fallback);
    expect(blockHtml(b, SAMPLE_FULL)).toContain('Review 3 openings');
    expect(blockText(b, SAMPLE_FULL)).toContain('- Fix 10 blunders: 0/10 today (23 in queue)');
    expect(blockText(b, SAMPLE_FULL)).toContain('- Play 1 game (Unlocks when your plan is done.)');
  });

  it('planLine: unchanged without d.plan, every step with it', () => {
    expect(planLine(SAMPLE_MINIMAL)).toBe('train 10 positions, then play 1 game');
    expect(planLine({ ...SAMPLE_MINIMAL, gamesGoal: 0 })).toBe('train 10 positions');
    expect(planLine(SAMPLE_FULL)).toBe('10 positions, 3 opening reviews, 2 endgames and 1 game');
    const p = SAMPLE_FULL.plan!;
    expect(planLine({ ...SAMPLE_FULL, plan: { ...p, openings: { goal: 0, due: 0 }, games: { goal: 0 } } })).toBe('10 positions and 2 endgames');
    expect(planLine({ ...SAMPLE_FULL, plan: { ...p, openings: { goal: 0, due: 0 }, endgames: { goal: 0, due: 0 }, games: { goal: 0 } } })).toBe(
      '10 positions',
    );
    // Short enough for "Today's plan: …" subjects.
    expect(`Today's plan: ${planLine(SAMPLE_FULL)}`.length).toBeLessThanOrEqual(70);
  });
});

describe('lesson_open email', () => {
  const links = buildLinks(BASES, 'lesson_open', 'tok');

  it('names the lesson, the idea, your matching mistakes, links the day and credits the creator', () => {
    const e = renderEmail('lesson_open', SAMPLE_FULL, links);
    expect(e.variant).toMatch(/^lesson_open:s\d\.p\d\.o\d\.c\d$/);
    expect(e.html).toContain('https://patternchess.com/courses/caro-kann-foundations/2');
    expect(e.html).toContain('>Open day 2</a>');
    expect(e.text).toContain('The idea: White');
    expect(e.text).toContain('6 mistakes in this opening');
    expect(e.html).toContain('href="https://www.youtube.com/@HangingPawns"');
    expect(e.text).toContain('Video and ideas by Hanging Pawns on YouTube.');
  });

  it('every variant renders with full data; pool[0] with none', () => {
    const { copy } = lessonOpenCopy('en');
    for (const [slot, pool] of Object.entries(copy.slots)) {
      for (const variant of pool) {
        const value = variant.render(SAMPLE_FULL);
        expect(value, `${slot} ${variant.id}`).not.toBeNull();
        expect(value).not.toMatch(EMOJI);
        expect(value).not.toMatch(/\bELO\b/);
        if (slot === 'subject') expect(value!.length).toBeLessThanOrEqual(70);
        if (slot === 'preheader') expect(value!.length).toBeLessThanOrEqual(110);
        const e = renderEmail('lesson_open', { ...SAMPLE_FULL, variantOverride: variant.id }, links);
        expect(e.variant).toContain(variant.id);
      }
      expect(pool[0].render(SAMPLE_MINIMAL), `${slot} pool[0]`).not.toBeNull();
    }
  });

  it('without lesson data still sends a correct email to the courses page', () => {
    const e = renderEmail('lesson_open', SAMPLE_MINIMAL, links);
    expect(e.subject).toBe('Your next lesson is open');
    expect(e.html).toContain('https://patternchess.com/courses');
    expect(e.html).not.toContain('Video and ideas by');
  });

  it('leaves the takeaway and mistakes out when there are none (a supporter day, a clean record)', () => {
    const d: EmailData = { ...SAMPLE_FULL, lesson: { ...SAMPLE_FULL.lesson!, day: 3, takeaway: '', matchingMistakes: 0 } };
    const e = renderEmail('lesson_open', d, links);
    expect(e.text).not.toContain('The idea:');
    expect(e.text).not.toContain('mistake');
    expect(e.html).toContain('/courses/caro-kann-foundations/3');
  });
});
