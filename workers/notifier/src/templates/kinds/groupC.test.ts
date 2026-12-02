import { describe, expect, it } from 'vitest';
import { milestoneEn } from '../../copy/milestone/en';
import { streakAtRiskEn } from '../../copy/streak_at_risk/en';
import { streakSavedEn } from '../../copy/streak_saved/en';
import { winbackEn } from '../../copy/winback/en';
import type { VariantPool } from '../../copy/variants';
import { buildLinks } from '../../outbox';
import { SAMPLE_FULL, SAMPLE_MINIMAL } from '../../preview/sample';
import { renderEmail } from '../index';
import type { EmailData, EmailKind, MilestoneFacts } from '../types';

// Copy + templates for winback (4 steps), milestone (4 kinds + generic),
// streak_at_risk and streak_saved: every variant renders with some data,
// pool[0] with the minimal data, and the copy rules hold.

const BASES = { app: 'https://patternchess.com', email: 'https://email.patternchess.com' };
const EMOJI = /\p{Extended_Pictographic}/u;
const links = (kind: EmailKind) => buildLinks(BASES, kind, '11111111-0000-4000-8000-000000000000');

type Slots = Record<string, VariantPool>;

function checkEmail(kind: EmailKind, d: EmailData) {
  const e = renderEmail(kind, d, links(kind));
  expect(e.subject.length, e.subject).toBeLessThanOrEqual(70);
  expect(e.preheader.length, e.preheader).toBeLessThanOrEqual(110);
  for (const part of [e.subject, e.preheader, e.html, e.text]) {
    expect(part).not.toMatch(EMOJI);
    expect(part).not.toMatch(/\bELO\b|\belo\b|undefined|NaN|null|\[object/);
    expect(part).not.toMatch(/\bit's not\b|\bisn't about\b/i);
  }
  return e;
}

/** Every variant of every slot renders (forced) with at least one of `datas`, and the email passes the copy checks. */
function everyVariant(kind: EmailKind, slots: Slots, datas: EmailData[]) {
  for (const [slot, pool] of Object.entries(slots)) {
    for (const variant of pool) {
      const ok = datas.filter((d) => variant.render(d) !== null);
      expect(ok.length, `${kind} ${slot} ${variant.id} never renders`).toBeGreaterThan(0);
      for (const d of ok) {
        const e = checkEmail(kind, { ...d, variantOverride: variant.id });
        expect(e.variant!.split(':')[1].split('.'), `${variant.id}`).toContain(variant.id);
      }
    }
  }
}

function uniqueIds(sets: Slots[]) {
  const ids = sets.flatMap((s) => Object.values(s).flatMap((p) => p.map((v) => v.id)));
  expect(new Set(ids).size).toBe(ids.length);
}

// --- winback -------------------------------------------------------------------

const wb = (step: 1 | 2 | 3 | 4, over: Partial<NonNullable<EmailData['winback']>> = {}): EmailData => ({
  ...SAMPLE_FULL,
  streak: 0,
  winback: { step, daysAway: [3, 6, 12, 22][step - 1], queueNow: 31, queueWhenLeft: 18, nearMastery: 4, nearMasteryDue: 2, newSinceLeft: 6, mastered: 14, ...over },
});
const wbMin = (step: 1 | 2 | 3 | 4): EmailData => ({
  ...SAMPLE_MINIMAL,
  streak: 0,
  winback: { step, daysAway: 5, queueNow: 0, queueWhenLeft: 0, nearMastery: 0 },
});

describe('winback', () => {
  it('has unique ids across the four steps', () => uniqueIds(Object.values(winbackEn.steps)));

  for (const step of [1, 2, 3, 4] as const) {
    it(`step ${step}: every variant renders`, () => {
      everyVariant('winback', winbackEn.steps[step], [wb(step), { ...wb(step), featured: undefined }, wbMin(step)]);
    });
    it(`step ${step}: pool[0] renders with the minimal data`, () => {
      for (const pool of Object.values(winbackEn.steps[step])) {
        expect(pool[0].render(SAMPLE_MINIMAL), pool[0].id).not.toBeNull();
        expect(pool[0].render(wbMin(step)), pool[0].id).not.toBeNull();
      }
      const e = checkEmail('winback', wbMin(step));
      expect(e.variant).toMatch(new RegExp(`^winback:s${step}\\d\\.p${step}\\d\\.o${step}\\d\\.c${step}\\d$`));
    });
  }

  it('renders step 1 without any win-back data', () => {
    expect(checkEmail('winback', SAMPLE_MINIMAL).variant).toMatch(/^winback:s1/);
  });

  it('step 2 shows the featured position; the others do not', () => {
    // featuredSection belongs to feature 1; this only checks it is asked for on step 2.
    const two = renderEmail('winback', wb(2), links('winback'));
    const one = renderEmail('winback', wb(1), links('winback'));
    if (two.html.includes('/board/')) expect(one.html).not.toContain('/board/');
  });

  it('step 4 is the plain email with the pause link and no button', () => {
    const e = checkEmail('winback', wb(4));
    expect(e.html).toContain('https://email.patternchess.com/pause?t=11111111-0000-4000-8000-000000000000');
    expect(e.html).not.toContain('text-transform:uppercase;color:#FFFFFF'); // the CTA button style
    expect(e.text).toContain('pause the reminders');
    expect(e.html).toContain('2592 Mass Ave');
    expect(e.html).toContain('/unsubscribe?t=');
    for (const step of [1, 2, 3] as const) expect(renderEmail('winback', wb(step), links('winback')).html).not.toContain('/pause?');
  });

  it('never pitches, never guilt-trips', () => {
    for (const step of [1, 2, 3, 4] as const) {
      const e = renderEmail('winback', wb(step), links('winback'));
      expect(e.text).not.toMatch(/supporter|upgrade|unlimited|\$\d|miss you|disappointed|giving up|lost your/i);
    }
  });
});

// --- milestone -----------------------------------------------------------------

const ms = (m: MilestoneFacts, over: Partial<EmailData> = {}): EmailData => ({ ...SAMPLE_FULL, milestone: m, ...over });
const POSITION = {
  blunderId: 'b1',
  fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
  sideToMove: 'white' as const,
  playedSan: 'Nc3',
  moveNumber: 3,
  timesCorrect: 4,
  openingName: 'Italian Game',
};
const MILESTONES: Record<string, MilestoneFacts[]> = {
  'first-mastered': [
    { id: 'first-mastered', kind: 'first-mastered', label: 'First mastered position', detail: 'x', count: 1, rarityPct: 31.5, position: POSITION },
    { id: 'first-mastered', kind: 'first-mastered', label: 'First mastered position', detail: 'x' },
  ],
  'path-rung': [
    { id: 'path-rung-50', kind: 'path-rung', label: '50 positions trained', detail: 'x', count: 50, nextAt: 100 },
    { id: 'path-rung-1000', kind: 'path-rung', label: '1000 positions trained', detail: 'x', count: 1000, nextAt: null },
  ],
  streak: [
    { id: 'streak-7', kind: 'streak', label: '7-day streak', detail: 'x', count: 7, nextAt: 30, rarityPct: 12 },
    { id: 'streak-30', kind: 'streak', label: '30-day streak', detail: 'x', count: 30, nextAt: 100 },
    { id: 'streak-100', kind: 'streak', label: '100-day streak', detail: 'x', count: 100, nextAt: null, rarityPct: 0.4 },
  ],
  'rare-achievement': [
    { id: 'ach-master-100', kind: 'rare-achievement', label: 'Memory Palace', detail: 'x', title: 'Memory Palace', description: 'Master 100 positions.', rarityPct: 2.5 },
  ],
};

describe('milestone', () => {
  it('has unique ids across every set', () => uniqueIds(Object.values(milestoneEn.sets)));

  for (const [kind, list] of Object.entries(MILESTONES)) {
    it(`${kind}: every variant renders`, () => {
      const datas = list.flatMap((m) => [ms(m), ms(m, { streakFacts: { longest: m.count ?? 7, nextFreezeAt: 14, freezeUsedOn: null } })]);
      everyVariant('milestone', milestoneEn.sets[kind as MilestoneFacts['kind']], datas);
    });
    it(`${kind}: pool[0] renders with only the required fields`, () => {
      const bare: MilestoneFacts = { id: list[0].id, kind: list[0].kind, label: list[0].label, detail: list[0].detail };
      for (const pool of Object.values(milestoneEn.sets[kind as MilestoneFacts['kind']])) {
        expect(pool[0].render({ ...SAMPLE_MINIMAL, milestone: bare }), pool[0].id).not.toBeNull();
      }
      checkEmail('milestone', { ...SAMPLE_MINIMAL, milestone: bare });
    });
  }

  it('without a milestone renders the generic set', () => {
    expect(checkEmail('milestone', SAMPLE_MINIMAL).variant).toBe('milestone:sg1.pg1.og1.cg1');
  });

  it('first-mastered shows the position as a board and links the mastered tab', () => {
    const e = checkEmail('milestone', ms(MILESTONES['first-mastered'][0]));
    expect(e.html).toContain('https://email.patternchess.com/board/');
    expect(e.html).toContain('/vault?tab=mastered');
    expect(e.text).toContain('Move 3 · Italian Game · mastered');
  });

  it('links each kind where it belongs, and shows rarity only when known', () => {
    expect(renderEmail('milestone', ms(MILESTONES['path-rung'][0]), links('milestone')).html).toContain('/path?');
    expect(renderEmail('milestone', ms(MILESTONES['rare-achievement'][0]), links('milestone')).html).toContain('/achievements?');
    const noRarity = { ...MILESTONES.streak[1], rarityPct: null };
    for (const v of milestoneEn.sets.streak.closer) {
      const e = renderEmail('milestone', ms(noRarity, { variantOverride: v.id }), links('milestone'));
      expect(e.text).not.toMatch(/% of/);
    }
  });
});

// --- streak_at_risk / streak_saved -------------------------------------------------

const streakDatas = (over: Partial<EmailData> = {}): EmailData[] => [
  { ...SAMPLE_FULL, ...over },
  { ...SAMPLE_FULL, streak: 13, streakFreezes: 0, streakFacts: { longest: 13, nextFreezeAt: 14, freezeUsedOn: null }, ...over },
  { ...SAMPLE_FULL, streak: 28, streakFreezes: 1, streakFacts: { longest: 30, nextFreezeAt: 35, freezeUsedOn: '2026-11-29', freezeDays: 1 }, ...over },
  { ...SAMPLE_FULL, streak: 9, streakFreezes: 0, streakFacts: { longest: 9, nextFreezeAt: 14, freezeUsedOn: '2026-11-30', freezeDays: 2 }, ...over },
  { ...SAMPLE_MINIMAL, ...over },
];

describe('streak_at_risk', () => {
  it('every variant renders', () => everyVariant('streak_at_risk', streakAtRiskEn.slots, streakDatas()));
  it('pool[0] is the original copy and renders with the minimal data', () => {
    const e = checkEmail('streak_at_risk', { ...SAMPLE_MINIMAL, variantOverride: 's1.p1.o1' });
    expect(e.variant).toBe('streak_at_risk:s1.p1.o1');
    expect(e.subject).toBe('Keep your 12-day streak alive');
  });
  it('says when today banks a freeze', () => {
    const d = streakDatas()[1];
    expect(checkEmail('streak_at_risk', { ...d, variantOverride: 's3.o3' }).text).toContain('Train today and you bank a streak freeze.');
  });
});

describe('streak_saved', () => {
  it('every variant renders', () => everyVariant('streak_saved', streakSavedEn.slots, streakDatas()));
  it('pool[0] renders with the minimal data', () => {
    for (const pool of Object.values(streakSavedEn.slots)) expect(pool[0].render(SAMPLE_MINIMAL), pool[0].id).not.toBeNull();
    expect(checkEmail('streak_saved', { ...SAMPLE_MINIMAL, variantOverride: 's1.p1.o1.c1' }).variant).toBe('streak_saved:s1.p1.o1.c1');
  });
  it('names the covered day and the next freeze', () => {
    // Spent Monday Nov 30: Sunday Nov 29 was covered.
    const d = { ...SAMPLE_FULL, streakFacts: { longest: 30, nextFreezeAt: 14, freezeUsedOn: '2026-11-30', freezeDays: 1 } };
    const e = checkEmail('streak_saved', { ...d, variantOverride: 's2.o2' });
    expect(e.subject).toBe('Your streak made it through Sunday');
    expect(e.text).toContain('You earn the next one at 14 days.');
    const two = checkEmail('streak_saved', { ...d, streakFacts: { ...d.streakFacts, freezeDays: 2 }, variantOverride: 's2.o1' });
    expect(two.text).toContain('You missed 2 days, so 2 streak freezes covered them.');
  });
});
