import { describe, expect, it } from 'vitest';
import { externalReferrer, utmSource } from './signupSource';

describe('signupSource helpers', () => {
  it('keeps an external referrer without its query string', () => {
    expect(externalReferrer('https://www.google.com/search?q=chess+trainer', 'patternchess.com')).toBe(
      'https://www.google.com/search',
    );
    expect(externalReferrer('android-app://com.reddit.frontpage/', 'patternchess.com')).toBe(
      'android-app://com.reddit.frontpage/',
    );
    expect(externalReferrer('https://patternchess.com/watch', 'patternchess.com')).toBeNull();
    expect(externalReferrer('', 'patternchess.com')).toBeNull();
  });

  it('reads utm tags', () => {
    expect(utmSource('?utm_source=events&utm_medium=event&utm_campaign=otb')).toBe('events/event/otb');
    expect(utmSource('?utm_source=Instagram')).toBe('instagram//');
    expect(utmSource('?utm_medium=x')).toBeNull();
    expect(utmSource('?utm_source=bad%20value')).toBeNull();
  });
});
