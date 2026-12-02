// Feature 13: the plain (founder-style) layout and the Reply-To flag.
import { describe, expect, it } from 'vitest';
import { buildLinks } from '../outbox';
import { SAMPLE_FULL, SAMPLE_MINIMAL } from '../preview/sample';
import { renderEmail } from './index';
import { layout } from './layout';
import type { EmailKind } from './types';

const BASES = { app: 'https://patternchess.com', email: 'https://email.patternchess.com' };
const links = (kind: EmailKind) => buildLinks(BASES, kind, 'tok', kind === 'confirm' ? 'conf' : undefined);

describe('plain layout', () => {
  const body = {
    subject: 'Hello',
    preheader: 'A note',
    label: 'Label',
    style: 'plain' as const,
    blocks: [
      { kind: 'p' as const, html: 'Hi Ada,' },
      { kind: 'p' as const, html: '' },
      { kind: 'cta' as const, label: 'Start today', href: 'https://patternchess.com/training' },
    ],
  };

  it('keeps the footer, settings, one-click unsubscribe and postal address', () => {
    const e = layout(body, SAMPLE_MINIMAL, links('welcome'));
    for (const part of [e.html, e.text]) {
      expect(part).toContain('https://email.patternchess.com/unsubscribe?t=tok');
      expect(part).toContain('https://email.patternchess.com/settings?t=tok');
      expect(part).toContain('2592 Mass Ave, Cambridge, MA 02140');
      expect(part).toContain('Elliot');
    }
  });

  it('reads like a personal note: no card, no wordmark, no label, the CTA as a plain link', () => {
    const e = layout(body, SAMPLE_MINIMAL, links('welcome'));
    expect(e.html).not.toContain('Pattern<i');
    expect(e.html).not.toContain('Label');
    expect(e.html).not.toMatch(/border:2px solid/);
    expect(e.html).toMatch(/<a href="https:\/\/patternchess.com\/training"[^>]*text-decoration:underline[^>]*>Start today<\/a>/);
    expect(e.html).not.toContain('<p style="margin:0 0 16px;"></p>');
    expect(e.text).toContain('Start today: https://patternchess.com/training');
    expect(e.text).not.toMatch(/\n\n\n\nStart/);
  });

  it('the branded layout keeps the card and wordmark', () => {
    const e = layout({ ...body, style: 'branded' }, SAMPLE_MINIMAL, links('daily_plan'));
    expect(e.html).toContain('Pattern<i');
    expect(e.html).toContain('Label');
  });

  it('welcome uses the plain layout; the other group B kinds stay branded', () => {
    expect(renderEmail('welcome', SAMPLE_FULL, links('welcome')).html).not.toContain('Pattern<i');
    for (const kind of ['ready', 'daily_plan', 'weekly_report', 'confirm'] as const) {
      expect(renderEmail(kind, SAMPLE_FULL, links(kind)).html, kind).toContain('Pattern<i');
    }
  });
});

describe('Reply-To', () => {
  it('confirm opts out; welcome, ready, daily_plan and weekly_report allow it', () => {
    expect(renderEmail('confirm', SAMPLE_MINIMAL, links('confirm')).replyTo).toBe(false);
    for (const kind of ['welcome', 'ready', 'daily_plan', 'weekly_report'] as const) {
      expect(renderEmail(kind, SAMPLE_MINIMAL, links(kind)).replyTo, kind).toBeUndefined();
    }
  });

  it('layout passes replyTo: false through and omits it otherwise', () => {
    const b = { subject: 's', preheader: 'p', label: 'l', blocks: [] };
    expect(layout({ ...b, replyTo: false }, SAMPLE_MINIMAL, links('welcome')).replyTo).toBe(false);
    expect('replyTo' in layout(b, SAMPLE_MINIMAL, links('welcome'))).toBe(false);
  });
});
