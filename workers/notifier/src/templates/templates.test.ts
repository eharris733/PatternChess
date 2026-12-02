import { describe, expect, it } from 'vitest';
import { linkSecret } from '../links';
import { buildLinks } from '../outbox';
import { SAMPLE_FULL, SAMPLE_MINIMAL } from '../preview/sample';
import { renderEmail } from './index';
import { layout } from './layout';
import { TRANSLATED_KINDS } from '../copy/translated';
import { EMAIL_KINDS, type EmailKind } from './types';

const BASES = { app: 'https://patternchess.com', email: 'https://email.patternchess.com' };
// Any pictographic character (emoji) — the templates must never contain one.
const EMOJI = /\p{Extended_Pictographic}/u;

describe('every kind renders', () => {
  for (const kind of EMAIL_KINDS) {
    for (const [name, data] of [
      ['minimal data', SAMPLE_MINIMAL],
      ['every feature field', SAMPLE_FULL],
    ] as const) {
      it(`${kind} with ${name}, tracked and untracked`, () => {
        for (const links of [
          buildLinks(BASES, kind, 'tok', 'conf'),
          buildLinks(BASES, kind, 'tok', 'conf', { sendId: 5, secret: linkSecret({}) }),
        ]) {
          const e = renderEmail(kind, data, links);
          expect(e.subject.length).toBeGreaterThan(5);
          expect(e.preheader.length).toBeGreaterThan(5);
          expect(e.html).toMatch(/^<!doctype html>/);
          for (const part of [e.html, e.text]) {
            expect(part).toContain('2592 Mass Ave, Cambridge, MA 02140');
            expect(part).toContain('https://email.patternchess.com/unsubscribe?t=tok');
            expect(part).not.toMatch(EMOJI);
            expect(part).not.toMatch(/\bELO\b|undefined|NaN|\[object/);
          }
          expect(e.subject).not.toMatch(EMOJI);
          if (links.sendId) expect(e.html).not.toContain('href="https://patternchess.com/');
        }
      });
    }
  }

  it('escapes the player name', () => {
    const e = renderEmail('welcome', { ...SAMPLE_MINIMAL, firstName: '<b>Ada</b>' }, buildLinks(BASES, 'welcome', 'tok'));
    expect(e.html).toContain('Hi &lt;b&gt;Ada&lt;/b&gt;,');
  });

  it('records a variant only for kinds that use the variant engine', () => {
    const links = buildLinks(BASES, 'daily_plan', 'tok');
    expect(renderEmail('daily_plan', SAMPLE_MINIMAL, links).variant).toMatch(/^daily_plan:/);
    expect(renderEmail('welcome', SAMPLE_MINIMAL, links).variant).toMatch(/^welcome:/);
    // A kind that doesn't pass a variant to layout() records none.
    expect(layout({ subject: 'x', preheader: 'y', label: 'z', blocks: [] }, SAMPLE_MINIMAL, links).variant).toBeNull();
  });

  it('renders in the player\'s language, and the id says which copy was used', () => {
    const links = buildLinks(BASES, 'ready', 'tok');
    expect(renderEmail('ready', SAMPLE_MINIMAL, links).variant).toMatch(/^ready:/);
    expect(renderEmail('ready', { ...SAMPLE_MINIMAL, locale: 'es' }, links).variant).toMatch(/^ready@es:/);
    expect(renderEmail('ready', { ...SAMPLE_MINIMAL, locale: 'pt' }, links).variant).toMatch(/^ready@pt:/);
  });

  it('falls back to English, footer included, for a kind not listed in TRANSLATED_KINDS', () => {
    // Every kind is translated today (copy/translated.ts): unlist one for this test.
    const kinds = TRANSLATED_KINDS as Record<'es' | 'pt', readonly EmailKind[]>;
    const listed = kinds.es;
    kinds.es = listed.filter((k) => k !== 'ready');
    try {
      const links = buildLinks(BASES, 'ready', 'tok');
      const en = renderEmail('ready', SAMPLE_MINIMAL, links);
      const es = renderEmail('ready', { ...SAMPLE_MINIMAL, locale: 'es' }, links);
      expect(es).toEqual(en);
      expect(es.variant).toMatch(/^ready:/);
      const plan = renderEmail('daily_plan', { ...SAMPLE_MINIMAL, locale: 'es' }, buildLinks(BASES, 'daily_plan', 'tok'));
      expect(plan.variant).toMatch(/^daily_plan@es:/);
    } finally {
      kinds.es = listed;
    }
  });
});
