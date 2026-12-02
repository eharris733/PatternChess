import { describe, expect, it, vi } from 'vitest';
import { EMAIL_OPEN_EVENT, readEmailVisit, trackEmailVisit, withoutEv } from './emailVisit';

function fakeWindow(href: string) {
  const url = new URL(href);
  const replaceState = vi.fn();
  return {
    win: {
      location: { search: url.search, href: url.href, pathname: url.pathname } as Location,
      history: { state: { k: 1 }, replaceState } as unknown as History,
    },
    replaceState,
  };
}

describe('readEmailVisit', () => {
  it('reads the send id, kind and link key', () => {
    expect(readEmailVisit('?utm_source=email&utm_campaign=daily_plan&utm_content=drill&ev=42')).toEqual({
      sendId: 42,
      kind: 'daily_plan',
      link: 'drill',
    });
  });
  it('ignores a missing or malformed ev, and odd utm values', () => {
    expect(readEmailVisit('?utm_campaign=daily_plan')).toBeNull();
    expect(readEmailVisit('?ev=abc')).toBeNull();
    expect(readEmailVisit('?ev=1e3')).toBeNull();
    expect(readEmailVisit('?ev=7&utm_campaign=<script>')).toEqual({ sendId: 7, kind: null, link: null });
  });
});

describe('withoutEv', () => {
  it('drops ev and keeps everything else', () => {
    expect(withoutEv('https://x.test/training?b=abc&utm_source=email&ev=5#top')).toBe('/training?b=abc&utm_source=email#top');
    expect(withoutEv('https://x.test/dashboard?ev=5')).toBe('/dashboard');
  });
});

describe('trackEmailVisit', () => {
  it('captures email_open_app once and scrubs ev', () => {
    const { win, replaceState } = fakeWindow('https://x.test/training?utm_campaign=weekly_report&utm_content=report&ev=9');
    const capture = vi.fn();
    expect(trackEmailVisit(win, capture)).toEqual({ sendId: 9, kind: 'weekly_report', link: 'report' });
    expect(capture).toHaveBeenCalledWith(EMAIL_OPEN_EVENT, {
      send_id: 9,
      email_kind: 'weekly_report',
      email_link: 'report',
      path: '/training',
    });
    expect(replaceState).toHaveBeenCalledWith({ k: 1 }, '', '/training?utm_campaign=weekly_report&utm_content=report');
  });
  it('does nothing without ev', () => {
    const { win, replaceState } = fakeWindow('https://x.test/dashboard?utm_source=email');
    const capture = vi.fn();
    expect(trackEmailVisit(win, capture)).toBeNull();
    expect(capture).not.toHaveBeenCalled();
    expect(replaceState).not.toHaveBeenCalled();
  });
  it('scrubs a malformed ev without an event', () => {
    const { win, replaceState } = fakeWindow('https://x.test/dashboard?ev=nope');
    const capture = vi.fn();
    expect(trackEmailVisit(win, capture)).toBeNull();
    expect(capture).not.toHaveBeenCalled();
    expect(replaceState).toHaveBeenCalledWith({ k: 1 }, '', '/dashboard');
  });
});
