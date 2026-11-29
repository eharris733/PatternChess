import { describe, expect, it } from 'vitest';
import { channelFromReferrer, otherSiteHost, signupChannel } from './signupChannel';

describe('signupChannel', () => {
  it('prefers invite, then UTM, then the first-visit referrer, then the landing-view referrer', () => {
    expect(signupChannel({ referredBy: 'u1', signupSource: 'events/event/otb' })).toBe('invite');
    expect(signupChannel({ signupSource: 'events/event/otb', signupReferrer: 'https://www.reddit.com/' })).toBe('events');
    expect(signupChannel({ signupReferrer: 'https://www.reddit.com/r/chess/', funnelReferrer: 'https://google.com/' })).toBe('reddit');
    expect(signupChannel({ funnelReferrer: 'https://duckduckgo.com/' })).toBe('search');
    expect(signupChannel({})).toBe('unknown');
  });

  it('maps UTM sources, unknown ones to other', () => {
    expect(signupChannel({ signupSource: 'IG/bio/' })).toBe('instagram');
    expect(signupChannel({ signupSource: 'tiktok//' })).toBe('tiktok');
    expect(signupChannel({ signupSource: 'podcast/ad/' })).toBe('other');
    expect(otherSiteHost({ signupSource: 'podcast/ad/' })).toBe('utm: podcast');
  });

  it('classifies referrers, including Android app ids', () => {
    expect(channelFromReferrer('android-app://com.reddit.frontpage/')).toBe('reddit');
    expect(channelFromReferrer('android-app://com.google.android.googlequicksearchbox/')).toBe('search');
    expect(channelFromReferrer('https://www.google.co.uk/')).toBe('search');
    expect(channelFromReferrer('https://search.brave.com/search')).toBe('search');
    expect(channelFromReferrer('https://l.instagram.com/')).toBe('instagram');
    expect(channelFromReferrer('https://t.co/abc')).toBe('x');
    expect(channelFromReferrer('https://lichess.org/forum/x')).toBe('lichess');
    expect(channelFromReferrer('https://www.chess.com/forum')).toBe('chesscom');
    expect(channelFromReferrer('https://events.patternchess.com/ma')).toBe('events');
    expect(channelFromReferrer('https://chessforums.org/t/1')).toBe('other');
    expect(otherSiteHost({ signupReferrer: 'https://www.chessforums.org/t/1' })).toBe('chessforums.org');
  });

  it('ignores our own pages and the sign-in round-trip', () => {
    expect(channelFromReferrer('https://patternchess.com/watch')).toBeNull();
    expect(channelFromReferrer('https://feat-x.patternchess-1et.pages.dev/')).toBeNull();
    expect(channelFromReferrer('https://accounts.google.com/')).toBeNull();
    expect(channelFromReferrer('https://lichess.org/oauth?x=1')).toBeNull();
    expect(channelFromReferrer('')).toBeNull();
    expect(signupChannel({ signupReferrer: 'https://accounts.google.com/', funnelReferrer: 'https://reddit.com/' })).toBe('reddit');
  });
});
