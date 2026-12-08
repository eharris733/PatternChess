import { describe, expect, it } from 'vitest';
import { isBrowserNoiseException } from './errorNoise';

const PAGE = 'https://events.patternchess.com/events/10886';

function exception(frames: Array<{ filename?: string }> | null, value = 'boom', currentUrl: string | null = PAGE) {
  return {
    event: '$exception',
    properties: {
      $current_url: currentUrl ?? undefined,
      $exception_list: [{ type: 'TypeError', value, stacktrace: frames ? { frames } : undefined }],
    },
  };
}

describe('isBrowserNoiseException', () => {
  it('drops an opaque "Script error." with no stack', () => {
    expect(isBrowserNoiseException(exception(null, 'Script error.'))).toBe(true);
    expect(isBrowserNoiseException(exception([], 'Script error'))).toBe(true);
  });

  it('drops errors whose every frame is the page document (browser-injected script)', () => {
    // Safari's JSON-LD reader: "global code" frames on the event page itself.
    expect(isBrowserNoiseException(exception([{ filename: PAGE }, { filename: PAGE }]))).toBe(true);
    // Chrome iOS helper on a city page, after a client-side navigation.
    expect(
      isBrowserNoiseException(
        exception([{ filename: 'https://events.patternchess.com/mo/saint-louis' }], 'Maximum call stack size exceeded.'),
      ),
    ).toBe(true);
  });

  it('keeps errors from our scripts', () => {
    expect(isBrowserNoiseException(exception([{ filename: 'https://patternchess.com/assets/index-abc123.js' }]))).toBe(
      false,
    );
    expect(
      isBrowserNoiseException(
        exception([{ filename: PAGE }, { filename: 'https://events.patternchess.com/_astro/Layout.CfGH862X.js' }]),
      ),
    ).toBe(false);
    expect(
      isBrowserNoiseException(
        exception([{ filename: 'https://patternchess.com/stockfish/stockfish-18-lite.js' }], 'SharedArrayBuffer is not defined', 'https://patternchess.com/training'),
      ),
    ).toBe(false);
  });

  it('keeps stackless errors that are not "Script error." (e.g. a React removeChild crash)', () => {
    expect(isBrowserNoiseException(exception(null, "Failed to execute 'removeChild' on 'Node'"))).toBe(false);
  });

  it('keeps frames from other origins, blob workers and eval code', () => {
    expect(isBrowserNoiseException(exception([{ filename: 'https://cdn.example.com/widget' }]))).toBe(false);
    expect(isBrowserNoiseException(exception([{ filename: 'blob:https://patternchess.com/1234-abcd' }]))).toBe(false);
    expect(isBrowserNoiseException(exception([{ filename: '<anonymous>' }]))).toBe(false);
  });

  it('keeps document frames when the page URL is unknown', () => {
    expect(isBrowserNoiseException(exception([{ filename: PAGE }], 'boom', null))).toBe(false);
  });

  it('ignores non-exception events and malformed input', () => {
    expect(isBrowserNoiseException({ event: '$pageview', properties: {} })).toBe(false);
    expect(isBrowserNoiseException(null)).toBe(false);
    expect(isBrowserNoiseException({ event: '$exception', properties: { $exception_list: 'nope' } })).toBe(false);
  });
});
