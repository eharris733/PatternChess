import { describe, expect, it } from 'vitest';
import {
  canOfferSample,
  canRetry,
  demoErrorTitleKey,
  needsScrollIntoView,
  sameDemoInput,
  shouldLookUpOtherPlatform,
} from './demoFlow';

describe('sameDemoInput', () => {
  it('matches the same site and name, ignoring case and spaces', () => {
    expect(sameDemoInput({ platform: 'lichess', username: 'Hikaru ' }, { platform: 'lichess', username: 'hikaru' })).toBe(true);
  });
  it('differs by site or name', () => {
    expect(sameDemoInput({ platform: 'lichess', username: 'a' }, { platform: 'chesscom', username: 'a' })).toBe(false);
    expect(sameDemoInput({ platform: 'lichess', username: 'a' }, { platform: 'lichess', username: 'b' })).toBe(false);
    expect(sameDemoInput(null, { platform: 'lichess', username: 'a' })).toBe(false);
  });
});

describe('error rules', () => {
  it('looks the name up on the other site only after a miss on a real run', () => {
    expect(shouldLookUpOtherPlatform('not-found', false)).toBe(true);
    expect(shouldLookUpOtherPlatform('no-games', false)).toBe(true);
    expect(shouldLookUpOtherPlatform('not-found', true)).toBe(false);
    expect(shouldLookUpOtherPlatform('timeout', false)).toBe(false);
  });

  it('offers the sample everywhere but engine failures and failed samples', () => {
    expect(canOfferSample('not-found', false)).toBe(true);
    expect(canOfferSample('no-games', false)).toBe(true);
    expect(canOfferSample('timeout', false)).toBe(true);
    expect(canOfferSample('rate-limited', false)).toBe(true);
    expect(canOfferSample('engine-failed', false)).toBe(false);
    expect(canOfferSample('timeout', true)).toBe(false);
  });

  it('retries only what a retry can fix', () => {
    expect(canRetry('timeout')).toBe(true);
    expect(canRetry('network')).toBe(true);
    expect(canRetry('not-found')).toBe(false);
    expect(canRetry('no-games')).toBe(false);
  });

  it('titles every kind', () => {
    expect(demoErrorTitleKey('not-found')).toBe('demo.notFound');
    expect(demoErrorTitleKey('no-games')).toBe('demo.title.noGames');
    expect(demoErrorTitleKey('timeout')).toBe('demo.title.slow');
    expect(demoErrorTitleKey('network')).toBe('demo.title.slow');
    expect(demoErrorTitleKey('rate-limited')).toBe('demo.title.busy');
    expect(demoErrorTitleKey('engine-failed')).toBe('demo.title.engine');
    expect(demoErrorTitleKey('too-short')).toBe('demo.title.tooShort');
  });
});

describe('needsScrollIntoView', () => {
  it('scrolls when the result starts below the fold or under the top bar', () => {
    expect(needsScrollIntoView(900, 720)).toBe(true);
    expect(needsScrollIntoView(20, 720)).toBe(true);
    expect(needsScrollIntoView(-300, 720)).toBe(true);
  });
  it('leaves a result the visitor can already see', () => {
    expect(needsScrollIntoView(200, 720)).toBe(false);
  });
});
