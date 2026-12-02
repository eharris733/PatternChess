// Feature 2 (group B kinds): every copy variant of welcome, ready, daily_plan,
// weekly_report and confirm renders, stays inside the length limits and the
// copy rules (no emoji, "Elo" never "ELO", no "it's not X, it's Y" pattern,
// no stock AI phrases), and pool[0] of every slot renders with minimal data.
import { describe, expect, it } from 'vitest';
import { buildLinks } from '../outbox';
import { SAMPLE_FULL, SAMPLE_MINIMAL } from '../preview/sample';
import { renderEmail } from '../templates/index';
import type { EmailData, EmailKind } from '../templates/types';
import { confirmEn } from './confirm/en';
import { dailyPlanEn } from './daily_plan/en';
import { readyEn } from './ready/en';
import type { VariantPool } from './variants';
import { variantSlotIds } from './variants';
import { weeklyReportEn } from './weekly_report/en';
import { welcomeEn } from './welcome/en';

const KINDS: Array<[EmailKind, Record<string, VariantPool<unknown>>]> = [
  ['welcome', welcomeEn.slots],
  ['ready', readyEn.slots],
  ['daily_plan', dailyPlanEn.slots],
  ['weekly_report', weeklyReportEn.slots],
  ['confirm', confirmEn.slots],
];

const BASES = { app: 'https://patternchess.com', email: 'https://email.patternchess.com' };
const EMOJI = /\p{Extended_Pictographic}/u;
/** Phrases the copy must never use (CLAUDE.md "Site copy", the user's feedback). */
const BANNED = [
  /\bnot just\b/i,
  /\bit'?s not\b/i,
  /\bisn'?t just\b/i,
  /closer to GM/i,
  /level up/i,
  /dive in/i,
  /game[- ]changer/i,
  /shrinking/i,
  /\bELO\b/,
  /\belo\b/,
  /supporter/i,
  /undefined|NaN|null|\[object/,
];

/**
 * SAMPLE_FULL plus the variations that unlock the data-dependent variants:
 * every day of the week, a clean day yesterday, one fresh blunder, a quiet
 * week, a week down on last week, big numbers.
 */
const SCENARIOS: EmailData[] = [
  SAMPLE_FULL,
  ...[1, 2, 3, 4, 5, 6, 7].map((localDow) => ({ ...SAMPLE_FULL, localDow })),
  { ...SAMPLE_FULL, freshBlunders: 0, recent: { ...SAMPLE_FULL.recent!, gamesYesterday: 3, blundersYesterday: 0 } },
  { ...SAMPLE_FULL, freshBlunders: 1, recent: { ...SAMPLE_FULL.recent!, gamesYesterday: 1, blundersYesterday: 0 } },
  {
    ...SAMPLE_FULL,
    streak: 0,
    report: { ...SAMPLE_FULL.report!, activeDays: 0, solved: 0, attempted: 0, minutes: 0, newlyMastered: 0, gamesPlayed: 0, topMotif: null },
  },
  { ...SAMPLE_FULL, report: { ...SAMPLE_FULL.report!, activeDays: 2 } },
  { ...SAMPLE_FULL, report: { ...SAMPLE_FULL.report!, activeDays: 4 } },
  { ...SAMPLE_FULL, report: { ...SAMPLE_FULL.report!, activeDays: 3 } },
  {
    ...SAMPLE_FULL,
    firstName: 'Bartholomew-Alexander',
    dueNow: 1234,
    positionsGoal: 100,
    gamesGoal: 10,
    freshBlunders: 999,
    streak: 365,
    localDow: 1,
    report: { ...SAMPLE_FULL.report!, solved: 1234, attempted: 1500, minutes: 2400, newlyMastered: 321, gamesPlayed: 140 },
    reportDelta: { ...SAMPLE_FULL.reportDelta!, previous: { ...SAMPLE_FULL.reportDelta!.previous, solved: 999 } },
    streakFacts: { longest: 400, nextFreezeAt: 371, freezeUsedOn: null },
  },
];

const MINIMALS: EmailData[] = [
  SAMPLE_MINIMAL,
  ...[1, 2, 3, 4, 5, 6, 7].map((localDow) => ({ ...SAMPLE_MINIMAL, localDow })),
  { ...SAMPLE_MINIMAL, firstName: null, dueNow: 0, freshBlunders: 0, streak: 0, gamesGoal: 0 },
];

function links(kind: EmailKind) {
  return buildLinks(BASES, kind, 'tok', kind === 'confirm' ? 'conf' : undefined);
}

describe('rotating copy (group B kinds)', () => {
  for (const [kind, slots] of KINDS) {
    describe(kind, () => {
      it('has unique ids across slots, and 4–8 variants per slot (confirm: 1–2)', () => {
        const ids = Object.values(slots).flatMap((pool) => pool.map((x) => x.id));
        expect(new Set(ids).size).toBe(ids.length);
        for (const [slot, pool] of Object.entries(slots)) {
          if (kind === 'confirm') expect(pool.length, slot).toBeLessThanOrEqual(2);
          else if (['subject', 'preheader', 'opener', 'closer'].includes(slot)) {
            expect(pool.length, slot).toBeGreaterThanOrEqual(4);
            expect(pool.length, slot).toBeLessThanOrEqual(8);
          } else expect(pool.length, slot).toBeGreaterThanOrEqual(3);
        }
      });

      it('pool[0] of every slot renders with minimal data', () => {
        for (const d of MINIMALS) {
          for (const [slot, pool] of Object.entries(slots)) expect(pool[0].render(d), `${slot} ${pool[0].id}`).not.toBeNull();
        }
      });

      for (const [slot, pool] of Object.entries(slots)) {
        for (const variant of pool) {
          it(`${slot} ${variant.id} renders with full data and follows the copy rules`, () => {
            const d = SCENARIOS.find((s) => variant.render(s) !== null);
            expect(d, `${variant.id} renders for some SAMPLE_FULL scenario`).toBeDefined();
            const e = renderEmail(kind, { ...d!, variantOverride: variant.id }, links(kind));
            expect(variantSlotIds(e.variant).has(variant.id)).toBe(true);
            for (const s of SCENARIOS) {
              const text = variant.render(s);
              if (text === null) continue;
              expect(typeof text).toBe('string');
              if (slot === 'subject') expect((text as string).length, text as string).toBeLessThanOrEqual(70);
              if (slot === 'preheader') expect((text as string).length, text as string).toBeLessThanOrEqual(110);
              expect(text).not.toMatch(EMOJI);
              for (const re of BANNED) expect(text, `${variant.id}: ${re}`).not.toMatch(re);
            }
          });
        }
      }

      it('renders whole emails within the limits for every scenario', () => {
        for (const d of [...SCENARIOS, ...MINIMALS]) {
          const e = renderEmail(kind, d, links(kind));
          expect(e.subject.length, e.subject).toBeLessThanOrEqual(70);
          expect(e.preheader.length, e.preheader).toBeLessThanOrEqual(110);
          expect(e.variant).toMatch(new RegExp(`^${kind}:`));
          for (const part of [e.subject, e.preheader, e.html, e.text]) {
            expect(part).not.toMatch(EMOJI);
            expect(part).not.toMatch(/\bELO\b|undefined|NaN|\[object/);
          }
        }
      });

      it('rotates: different players get different subjects', () => {
        const subjects = new Set<string>();
        for (let i = 0; i < 60; i++) subjects.add(renderEmail(kind, { ...SAMPLE_FULL, variantSeed: `u${i}|2026-12-06` }, links(kind)).subject);
        expect(subjects.size).toBeGreaterThan(1);
      });
    });
  }

  it('never reveals the best move of the featured position', () => {
    for (const [kind, slots] of KINDS) {
      for (const pool of Object.values(slots)) {
        for (const variant of pool) {
          for (const d of SCENARIOS) {
            const text = variant.render(d);
            if (typeof text === 'string') expect(text, `${kind} ${variant.id}`).not.toContain(SAMPLE_FULL.featured!.bestSan!);
          }
        }
      }
    }
  });

  it('weekly_report leaves the motif line out when the week has no top motif', () => {
    const quiet = { ...SAMPLE_FULL, report: { ...SAMPLE_FULL.report!, topMotif: null } };
    for (const id of ['m1', 'm2', 'm3']) {
      const e = renderEmail('weekly_report', { ...quiet, variantOverride: id }, links('weekly_report'));
      expect(e.text).not.toMatch(/most common blunder|came up more than anything|One pattern led/);
    }
  });
});
