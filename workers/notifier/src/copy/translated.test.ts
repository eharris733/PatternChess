import { describe, expect, it } from 'vitest';
import { MOTIF_LABEL } from '../motifLabels';
import { buildLinks } from '../outbox';
import { SAMPLE_FULL, SAMPLE_MINIMAL } from '../preview/sample';
import { renderEmail } from '../templates/index';
import { countOf, dayMonth, esc, hi, longDate, num, planLine, plural, weekdayName } from '../templates/format';
import { EMAIL_KINDS, type EmailData, type EmailKind, type Locale, type MilestoneFacts } from '../templates/types';
import { COMMON_COPY } from './common';
import { confirmCopy } from './confirm';
import { dailyPlanCopy } from './daily_plan';
import { dayCopy } from './day';
import { featuredCopy } from './featured';
import { lessonOpenCopy } from './lesson_open';
import { milestoneCopy } from './milestone';
import { MOTIF_LABELS, motifLabel } from './motifs';
import { planCopy } from './plan';
import { readyCopy } from './ready';
import { recentCopy } from './recent';
import { reportExtrasCopy } from './report_extras';
import { streakAtRiskCopy } from './streak_at_risk';
import { streakSavedCopy } from './streak_saved';
import { byLocale, type LocaleTable } from './locale';
import { renderLocale, TRANSLATED_KINDS } from './translated';
import type { Variant, VariantPool } from './variants';
import { weeklyReportCopy } from './weekly_report';
import { welcomeCopy } from './welcome';
import { winbackCopy } from './winback';

// Feature 15: Spanish / Portuguese emails.

const BASES = { app: 'https://patternchess.com', email: 'https://email.patternchess.com' };
const EMOJI = /\p{Extended_Pictographic}/u;
const OTHER: readonly Exclude<Locale, 'en'>[] = ['es', 'pt'];
const SUBJECT_MAX = 70;
const PREHEADER_MAX = 110;

/** Copy accessors per kind, for the key-parity check. Add a kind when it gets es/pt copy. */
const KIND_COPY: Partial<Record<EmailKind, (l: Locale) => { copy: unknown; locale: Locale }>> = {
  welcome: welcomeCopy,
  ready: readyCopy,
  streak_at_risk: streakAtRiskCopy,
  daily_plan: dailyPlanCopy,
  weekly_report: weeklyReportCopy,
  confirm: confirmCopy,
  winback: winbackCopy,
  milestone: milestoneCopy,
  streak_saved: streakSavedCopy,
  lesson_open: lessonOpenCopy,
};

const isVariant = (e: unknown): e is Variant<unknown> =>
  !!e && typeof e === 'object' && 'id' in e && 'render' in e && typeof (e as Variant).render === 'function';
const isPool = (x: unknown): x is VariantPool<unknown> => Array.isArray(x) && x.length > 0 && x.every(isVariant);

/**
 * The shape of a copy object: keys, value kinds, and variant ids for pools.
 * Two locales of the same copy must have the same shape (same slots, same
 * variant ids, same fixed strings).
 */
function shape(x: unknown): unknown {
  if (typeof x === 'function') return 'fn';
  if (typeof x === 'string') return 'str';
  if (Array.isArray(x)) {
    if (isPool(x)) return { pool: x.map((e) => e.id) };
    return x.map(shape);
  }
  if (x && typeof x === 'object') {
    return Object.fromEntries(
      Object.keys(x)
        .sort()
        .map((k) => [k, shape((x as Record<string, unknown>)[k])]),
    );
  }
  return typeof x;
}

/** Every variant pool in a copy object, by its path ('slots.subject', 'steps.2.opener', 'sets.streak.closer'). */
function pools(x: unknown, path = ''): Map<string, VariantPool<unknown>> {
  const out = new Map<string, VariantPool<unknown>>();
  if (isPool(x)) out.set(path, x);
  else if (x && typeof x === 'object' && !Array.isArray(x)) {
    for (const [k, val] of Object.entries(x)) for (const [p, pool] of pools(val, path ? `${path}.${k}` : k)) out.set(p, pool);
  }
  return out;
}

// --- sample data ---------------------------------------------------------------------
// Enough variety that every variant of every pool renders at least once (checked below),
// so the null-parity and forced-render checks see every variant.

const F = SAMPLE_FULL;
const POSITION = {
  blunderId: 'b1',
  fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
  sideToMove: 'white' as const,
  playedSan: 'Nc3',
  moveNumber: 3,
  timesCorrect: 4,
  openingName: 'Italian Game',
};
const MILESTONES: MilestoneFacts[] = [
  { id: 'first-mastered', kind: 'first-mastered', label: 'First mastered position', detail: 'x', count: 1, rarityPct: 31.5, position: POSITION },
  { id: 'first-mastered', kind: 'first-mastered', label: 'First mastered position', detail: 'x', rarityPct: 0.4 },
  { id: 'path-rung-50', kind: 'path-rung', label: '50 positions trained', detail: 'x', count: 50, nextAt: 100 },
  { id: 'path-rung-1000', kind: 'path-rung', label: '1000 positions trained', detail: 'x', count: 1000, nextAt: null },
  { id: 'path-rung-1', kind: 'path-rung', label: '1 position trained', detail: 'x', count: 1, nextAt: 10 },
  { id: 'streak-7', kind: 'streak', label: '7-day streak', detail: 'x', count: 7, nextAt: 30, rarityPct: 12 },
  { id: 'streak-30', kind: 'streak', label: '30-day streak', detail: 'x', count: 30, nextAt: 100 },
  { id: 'streak-100', kind: 'streak', label: '100-day streak', detail: 'x', count: 100, nextAt: null, rarityPct: 0.4 },
  { id: 'ach-master-100', kind: 'rare-achievement', label: 'Memory Palace', detail: 'x', title: 'Memory Palace', description: 'Master 100 positions.', rarityPct: 2.5 },
  { id: 'ach-x', kind: 'rare-achievement', label: 'Night Owl', detail: 'x', title: 'Night Owl', rarityPct: 0.5 },
  { id: 'ach-y', kind: 'rare-achievement', label: 'Iron Will', detail: 'x' },
];
const WINBACK = (step: 1 | 2 | 3 | 4): EmailData[] => [
  { ...F, streak: 0, winback: { step, daysAway: [3, 6, 12, 22][step - 1], queueNow: 31, queueWhenLeft: 18, nearMastery: 4, nearMasteryDue: 2, newSinceLeft: 6, mastered: 14 } },
  { ...F, streak: 0, winback: { step, daysAway: 1, queueNow: 2, queueWhenLeft: 1, nearMastery: 1, nearMasteryDue: 1, newSinceLeft: 1, mastered: 1 } },
  { ...F, streak: 0, featured: undefined, winback: { step, daysAway: 5, queueNow: 1, queueWhenLeft: 0, nearMastery: 0 } },
  { ...SAMPLE_MINIMAL, streak: 0, winback: { step, daysAway: 5, queueNow: 0, queueWhenLeft: 0, nearMastery: 0 } },
];
const REPORT = F.report!;
const DELTA = F.reportDelta!;

function samples(): EmailData[] {
  // Production sends no Claude note to es/pt players (scripts/email/noteFacts.ts), so none here.
  const full: EmailData = { ...F, note: undefined };
  return [
    full,
    SAMPLE_MINIMAL,
    { ...SAMPLE_MINIMAL, firstName: null, gamesGoal: 0, dueNow: 0, streakFreezes: 0, freshBlunders: 0 },
    { ...full, dueNow: 1, positionsGoal: 1, gamesGoal: 2, streakFreezes: 2, freshBlunders: 1, streak: 2 },
    { ...full, dueNow: 0, streak: 0, last7: [false, false, false, false, false, false, true] },
    { ...full, streak: 7, localDow: 1 },
    { ...full, localDow: 5 },
    { ...full, localDow: 7 },
    { ...full, featured: { ...F.featured!, timeControl: null, gameDate: null, openingName: null } },
    { ...full, plan: { ...F.plan!, openings: { goal: 0, due: 0, today: 0 }, endgames: { goal: 2, due: 1, today: 0 } } },
    { ...full, plan: { ...F.plan!, openings: { goal: 3, due: 5, today: 1 }, endgames: { goal: 0, due: 0, today: 0 } } },
    { ...full, recent: { gamesYesterday: 1, blundersYesterday: 0, ratingNow: 1500, ratingWeekAgo: 1490, timeControl: 'rapid' } },
    { ...full, recent: { gamesYesterday: 3, blundersYesterday: 0, ratingNow: null, ratingWeekAgo: null, timeControl: null } },
    // streak facts
    { ...full, streak: 13, streakFreezes: 0, streakFacts: { longest: 13, nextFreezeAt: 14, freezeUsedOn: null } },
    { ...full, streak: 28, streakFreezes: 1, streakFacts: { longest: 30, nextFreezeAt: 35, freezeUsedOn: '2026-11-29', freezeDays: 1 } },
    { ...full, streak: 9, streakFreezes: 0, streakFacts: { longest: 9, nextFreezeAt: 14, freezeUsedOn: '2026-11-30', freezeDays: 2 } },
    { ...full, streak: 10, streakFacts: { longest: 11, nextFreezeAt: 14, freezeUsedOn: '2026-12-01', freezeDays: 1 } },
    // weekly report
    { ...full, report: { ...REPORT, activeDays: 0, solved: 0, attempted: 0, minutes: 0, gamesPlayed: 0, newlyMastered: 0, eloChange: null, topMotif: null } },
    { ...full, report: { ...REPORT, activeDays: 3, solved: 1, newlyMastered: 1, eloChange: -5 }, reportDelta: { ...DELTA, previous: { ...DELTA.previous, activeDays: 2, solved: 0 } } },
    { ...full, report: { ...REPORT, activeDays: 3 }, reportDelta: { ...DELTA, previous: { ...DELTA.previous, activeDays: 4 }, personalBests: [] } },
    { ...full, report: { ...REPORT, activeDays: 3, topMotif: 'Allowed mate' }, reportDelta: { ...DELTA, previous: { ...DELTA.previous, activeDays: 3, solved: 60 } } },
    { ...full, reportDelta: undefined },
    // lessons
    { ...full, lesson: { ...F.lesson!, day: 1, totalDays: undefined, matchingMistakes: 1, creatorUrl: undefined, mistakesScope: undefined } },
    ...(['pattern', 'endgames', 'phase-opening', 'phase-middlegame', 'phase-endgame'] as const).map((s) => ({ ...full, lesson: { ...F.lesson!, mistakesScope: s } })),
    { ...full, lesson: { ...F.lesson!, courseTitle: 'A course title long enough to push the subject line past seventy characters' } },
    { ...full, lesson: undefined },
    // winback
    ...([1, 2, 3, 4] as const).flatMap((s) => WINBACK(s).map((d) => ({ ...d, note: undefined }))),
    // milestones
    ...MILESTONES.flatMap((m): EmailData[] => [
      { ...full, milestone: m },
      { ...full, milestone: m, streakFreezes: 0, streakFacts: { longest: (m.count ?? 7) + 5, nextFreezeAt: 14, freezeUsedOn: null } },
      { ...SAMPLE_MINIMAL, milestone: { id: m.id, kind: m.kind, label: m.label, detail: m.detail } },
    ]),
    { ...full, milestone: undefined },
  ];
}
const SAMPLES = samples();

/** The pools a kind actually renders for `d` (winback by step, milestone by set). */
function activePools(kind: EmailKind, copy: unknown, d: EmailData): VariantPool<unknown>[] {
  const c = copy as { slots?: object; steps?: Record<number, object>; sets?: Record<string, object> };
  const slots = kind === 'winback' ? c.steps![d.winback?.step ?? 1] : kind === 'milestone' ? c.sets![d.milestone?.kind ?? 'generic'] : c.slots!;
  return Object.values(slots) as VariantPool<unknown>[];
}

/** Data strings that come from elsewhere in English (names, titles, events), plus link targets: dropped before the English-phrase check. */
function scrub(html: string, d: EmailData): string {
  const data = [
    d.lesson?.title,
    d.lesson?.takeaway,
    d.lesson?.courseTitle,
    d.lesson?.creatorName,
    d.plan?.lesson?.title,
    d.plan?.lesson?.courseTitle,
    d.milestone?.title,
    d.milestone?.description,
    d.milestone?.description?.replace(/\.$/, ''),
    d.milestone?.label,
    d.featured?.openingName,
    d.featured?.timeControl,
    ...(d.nearbyEvents?.items.flatMap((e) => [e.title, e.when, e.where]) ?? []),
    d.nearbyEvents?.stateName,
  ].filter((s): s is string => !!s);
  let out = html.replace(/(href|src)="[^"]*"/g, '');
  for (const s of data.sort((a, b) => b.length - a.length)) out = out.split(esc(s)).join('').split(s).join('');
  return out;
}

/** English copy that must never show in an es/pt email (word-bounded). */
const ENGLISH = [
  /\bpositions?\b/,
  /\bstreak\b/i,
  /\byour\b/i,
  /\byou\b/i,
  /\btoday\b/i,
  /\bweek\b/i,
  /\bthe\b/i,
  /\band\b/,
  /\bgames?\b/,
  /\bmastered\b/i,
  /\blesson\b/i,
  /\bblunders?\b/i,
  /\bmoves\b|\bMove \d/, // pt has its own "move" ("move a trilha")
  /\bfreeze/i,
  /\bThanks\b/,
  /\bHi\b/,
  /\bDay \d/,
];

describe('common copy', () => {
  it('es and pt have exactly the English keys', () => {
    for (const l of OTHER) expect(shape(COMMON_COPY[l]), l).toEqual(shape(COMMON_COPY.en));
  });
  it('keeps the postal address verbatim', () => {
    for (const l of OTHER) expect(COMMON_COPY[l]!.postalAddress).toBe(COMMON_COPY.en.postalAddress);
  });
});

/** Section copy the translated kinds include (their es/pt must match English too). */
const SECTION_COPY: Record<string, (l: Locale) => unknown> = {
  day: (l) => dayCopy(l).copy,
  recent: (l) => recentCopy(l).copy,
  plan: planCopy,
  featured: featuredCopy,
  report_extras: (l) => reportExtrasCopy(l).copy,
};

describe('section copy', () => {
  for (const [name, get] of Object.entries(SECTION_COPY)) {
    it(`${name}: es and pt exist and have the English shape`, () => {
      for (const l of OTHER) {
        expect(get(l), `${name}@${l}`).not.toBe(get('en'));
        expect(shape(get(l)), `${name}@${l}`).toEqual(shape(get('en')));
      }
    });
  }
  it('day: same number of lines per day in every language', () => {
    for (const l of OTHER) {
      for (let dow = 1; dow <= 7; dow++) {
        expect(dayCopy(l).copy.lines[dow]?.length ?? 0).toBe(dayCopy('en').copy.lines[dow]?.length ?? 0);
      }
    }
  });
  it('report_extras: personal bests, rungs, motif and the toughest position in es and pt', () => {
    for (const l of OTHER) {
      const c = reportExtrasCopy(l).copy;
      const link = (w: string) => `<a>${w}</a>`;
      for (const text of [
        c.personalBests([c.personalBest['most-solved-week']]),
        c.personalBests(Object.values(c.personalBest)),
        c.rungs(1, link, '38', '200'),
        c.rungs(2, link, null, null),
        c.toughestCaption('1'),
        c.toughestCaption('3'),
        c.motif('Missed fork', '9', '12'),
      ]) {
        expect(text).not.toMatch(/\b(positions?|your|the|rung|missed)\b/i);
      }
      expect(c.motif('Missed fork', '9', '12')).toContain(MOTIF_LABELS[l].missedFork);
    }
  });
});

describe('motif labels', () => {
  it('es and pt cover every motif id', () => {
    for (const l of OTHER) expect(Object.keys(MOTIF_LABELS[l]).sort()).toEqual(Object.keys(MOTIF_LABEL).sort());
  });
  it('translate the English label; English and unknown labels stay', () => {
    expect(motifLabel('Missed fork', 'es')).toBe('Ataque doble no visto');
    expect(motifLabel('Missed pin', 'pt')).toBe('Cravada não vista');
    expect(motifLabel('Missed fork', 'en')).toBe('Missed fork');
    expect(motifLabel('Something new', 'pt')).toBe('Something new');
  });
});

describe('copy of translated kinds', () => {
  it('every kind is translated, and every listed kind has a copy accessor here', () => {
    for (const l of OTHER) {
      expect([...TRANSLATED_KINDS[l]].sort()).toEqual([...EMAIL_KINDS].sort());
      for (const kind of TRANSLATED_KINDS[l]) expect(KIND_COPY[kind], kind).toBeDefined();
    }
  });
  for (const l of OTHER) {
    for (const kind of TRANSLATED_KINDS[l]) {
      it(`${kind}@${l}: has ${l} copy with the English shape`, () => {
        const get = KIND_COPY[kind];
        expect(get, `add ${kind} to KIND_COPY in this test`).toBeDefined();
        const en = get!('en');
        const other = get!(l);
        expect(other.locale).toBe(l);
        expect(shape(other.copy)).toEqual(shape(en.copy));
      });

      it(`${kind}@${l}: every variant returns null exactly when English does`, () => {
        const en = pools(KIND_COPY[kind]!('en').copy);
        const other = pools(KIND_COPY[kind]!(l).copy);
        expect([...other.keys()]).toEqual([...en.keys()]);
        for (const [path, enPool] of en) {
          const pool = other.get(path)!;
          enPool.forEach((enVariant, i) => {
            let rendered = 0;
            SAMPLES.forEach((d, n) => {
              const a = enVariant.render({ ...d, locale: 'en' });
              const b = pool[i].render({ ...d, locale: l });
              expect(b === null, `${path} ${pool[i].id} vs English on sample ${n}`).toBe(a === null);
              if (b !== null) rendered++;
            });
            expect(rendered, `${path} ${pool[i].id} never renders with the test samples`).toBeGreaterThan(0);
          });
        }
      });

      it(`${kind}@${l}: every variant, forced, renders a clean ${l} email within the length limits`, () => {
        const { copy } = KIND_COPY[kind]!(l);
        const links = buildLinks(BASES, kind, 'tok', 'conf');
        const common = COMMON_COPY[l]!;
        for (const base of SAMPLES) {
          for (const pool of activePools(kind, copy, base)) {
            for (const variant of pool) {
              const d: EmailData = { ...base, locale: l, variantOverride: variant.id };
              if (variant.render(d) === null) continue;
              const e = renderEmail(kind, d, links);
              const where = `${kind}@${l} ${variant.id}`;
              expect(e.variant!.startsWith(`${kind}@${l}:`), where).toBe(true);
              expect(e.variant!.split(':')[1].split('.'), where).toContain(variant.id);
              expect(e.subject.length, `${where}: ${e.subject}`).toBeLessThanOrEqual(SUBJECT_MAX);
              expect(e.preheader.length, `${where}: ${e.preheader}`).toBeLessThanOrEqual(PREHEADER_MAX);
              for (const part of [e.subject, e.preheader, e.html, e.text]) {
                expect(part, where).not.toMatch(EMOJI);
                expect(part, where).not.toMatch(/\bELO\b|\belo\b|undefined|NaN|\bnull\b|\[object/);
                // The "it's not X, it's Y" pattern, in both languages.
                expect(part, where).not.toMatch(/\bno es [^.,;:]+, (sino|es)\b|\bnão é [^.,;:]+, (mas|é)\b/i);
              }
              expect(e.html, where).toContain(common.footerWhy);
              const body = scrub(e.html, d);
              for (const re of ENGLISH) expect(body, `${where}: ${re} in ${body.match(re)?.input?.slice(Math.max(0, body.search(re) - 60), body.search(re) + 40)}`).not.toMatch(re);
              expect(scrub(e.subject, d), `${where}: ${e.subject}`).not.toMatch(/\b(your|positions?|streak|week|day)\b/i);
            }
          }
        }
      });
    }
  }
});

describe('format helpers', () => {
  it('keep their English output', () => {
    expect(num(12345)).toBe('12,345');
    expect(plural(1, 'position')).toBe('1 position');
    expect(plural(3, 'position')).toBe('3 positions');
    expect(countOf(2, ['game', 'games'])).toBe('2 games');
    expect(hi({ ...SAMPLE_MINIMAL, firstName: 'Ada' })).toBe('Hi Ada,');
    expect(hi({ ...SAMPLE_MINIMAL, firstName: null })).toBe('Hi,');
    expect(planLine({ ...SAMPLE_MINIMAL, positionsGoal: 10, gamesGoal: 1, plan: undefined })).toBe('fix 10 blunders, then play 1 game');
    expect(planLine({ ...SAMPLE_MINIMAL, positionsGoal: 1, gamesGoal: 0, plan: undefined })).toBe('fix 1 blunder');
    expect(longDate('2026-11-29')).toBe('Sunday, November 29');
    expect(dayMonth('2026-11-29')).toBe('Nov 29');
    expect(weekdayName(1)).toBe('Monday');
    expect(weekdayName(7)).toBe('Sunday');
  });
  it('speak Spanish and Portuguese', () => {
    expect(num(1234, 'pt')).toBe('1.234');
    expect(num(12345, 'es')).toBe('12.345');
    expect(plural(1, 'posición', 'posiciones', 'es')).toBe('1 posición');
    expect(plural(0, 'posição', 'posições', 'pt')).toBe('0 posições');
    expect(hi({ ...SAMPLE_MINIMAL, firstName: '<b>Ana</b>', locale: 'es' })).toBe('Hola, &lt;b&gt;Ana&lt;/b&gt;:');
    expect(hi({ ...SAMPLE_MINIMAL, firstName: 'Ana', locale: 'pt' })).toBe('Oi, Ana,');
    expect(planLine({ ...SAMPLE_MINIMAL, locale: 'es', positionsGoal: 10, gamesGoal: 1, plan: undefined })).toBe(
      'corrige 10 errores graves y luego juega 1 partida',
    );
    expect(planLine({ ...SAMPLE_MINIMAL, locale: 'pt', positionsGoal: 1, gamesGoal: 2, plan: undefined })).toBe(
      'corrija 1 erro grave e depois jogue 2 partidas',
    );
    expect(longDate('2026-11-29', 'es')).toBe('domingo, 29 de noviembre');
    expect(longDate('2026-11-29', 'pt')).toBe('domingo, 29 de novembro');
    expect(weekdayName(1, 'es')).toBe('lunes');
    expect(weekdayName(5, 'pt')).toBe('sexta-feira');
  });
});

describe('renderLocale', () => {
  it('English stays English; other languages only for translated kinds', () => {
    for (const kind of EMAIL_KINDS) {
      expect(renderLocale(kind, 'en')).toBe('en');
      for (const l of OTHER) expect(renderLocale(kind, l)).toBe(TRANSLATED_KINDS[l].includes(kind) ? l : 'en');
    }
  });
});

describe('every kind renders in es and pt', () => {
  for (const kind of EMAIL_KINDS) {
    for (const l of OTHER) {
      for (const [name, data] of [
        ['minimal data', SAMPLE_MINIMAL],
        ['every feature field', { ...SAMPLE_FULL, note: undefined }],
      ] as const) {
        it(`${kind}@${l} with ${name}`, () => {
          const links = buildLinks(BASES, kind, 'tok', 'conf');
          const d: EmailData = { ...data, locale: l };
          const e = renderEmail(kind, d, links);
          const en = renderEmail(kind, { ...data, locale: 'en' }, links);
          for (const part of [e.html, e.text]) {
            expect(part).toContain('2592 Mass Ave, Cambridge, MA 02140');
            expect(part).toContain('https://email.patternchess.com/unsubscribe?t=tok');
            expect(part).not.toMatch(EMOJI);
            expect(part).not.toMatch(/\bELO\b|undefined|NaN|\[object/);
          }
          if (!TRANSLATED_KINDS[l].includes(kind)) {
            // Untranslated: the English email, word for word (footer included).
            expect(e).toEqual(en);
            return;
          }
          const common = COMMON_COPY[l]!;
          expect(e.subject).not.toBe(en.subject);
          if (e.variant) expect(e.variant.startsWith(`${kind}@${l}:`)).toBe(true);
          expect(e.html).toContain(common.footerWhy);
          expect(e.text).toContain(common.footerUnsubscribeText);
          // A few English strings that must not survive translation.
          const body = scrub(e.html, d);
          for (const english of [
            "You're getting this",
            'Choose which emails',
            'unsubscribe in one click',
            'day streak',
            'Events near you',
            "Today's plan",
            'positions',
            'What&#39;s stronger',
            "What's stronger",
            'to move',
            'in queue',
            'rating is up',
            'Find the stronger move',
            'Your week',
            'Keep the streak',
            'Should I stop',
            'Confirm my email',
            'Most-drilled pattern',
            'Missed fork',
            'Change vs the week before',
            'Try it again',
            'The idea:',
            'Video and ideas by',
            'Milestone',
          ]) {
            expect(body, english).not.toContain(english);
          }
          expect(e.html).not.toMatch(/>Hi( |,)/);
          expect(e.subject).not.toMatch(/positions?\b|opening review|endgames?\b/);
        });
      }
    }
  }
});

describe('byLocale', () => {
  it('falls back to English for a missing language', () => {
    const table: LocaleTable<string> = { en: 'hello', es: 'hola' };
    expect(byLocale(table, 'es')).toEqual({ copy: 'hola', locale: 'es' });
    expect(byLocale(table, 'pt')).toEqual({ copy: 'hello', locale: 'en' });
  });
});
