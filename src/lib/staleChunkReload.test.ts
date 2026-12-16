import { describe, expect, it } from 'vitest';
import { chunkUrlsIn, isChunkLoadError } from './staleChunkReload';

const origin = 'https://patternchess.com';

describe('chunkUrlsIn', () => {
  it('finds the module a dynamic import failed on', () => {
    const msg = 'Failed to fetch dynamically imported module: https://patternchess.com/s/abc1234567/CourseDayRoute-bnXrBCq_12.js';
    expect(chunkUrlsIn(msg, origin)).toEqual(['https://patternchess.com/s/abc1234567/CourseDayRoute-bnXrBCq_12.js']);
  });

  it('resolves a path-only CSS preload', () => {
    expect(chunkUrlsIn('Unable to preload CSS for /s/abc/chessground-x1.css', origin)).toEqual([
      'https://patternchess.com/s/abc/chessground-x1.css',
    ]);
  });

  it('skips other origins and messages without a file', () => {
    expect(chunkUrlsIn('Failed to fetch dynamically imported module: https://cdn.example.com/a.js', origin)).toEqual([]);
    expect(chunkUrlsIn('Importing a module script failed.', origin)).toEqual([]);
  });

  it('still recognises chunk errors', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://patternchess.com/s/a/x.js'))).toBe(true);
  });
});
