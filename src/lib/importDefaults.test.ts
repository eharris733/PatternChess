import { describe, expect, it } from 'vitest';
import { DEFAULT_TIME_CONTROLS, isDefaultImportFilter } from './importDefaults';

describe('isDefaultImportFilter', () => {
  it('is the new-account default: rated blitz, rapid and classical, in any order', () => {
    expect(isDefaultImportFilter(true, DEFAULT_TIME_CONTROLS)).toBe(true);
    expect(isDefaultImportFilter(true, ['classical', 'blitz', 'rapid'])).toBe(true);
  });

  it('is anything the player changed', () => {
    expect(isDefaultImportFilter(false, DEFAULT_TIME_CONTROLS)).toBe(false);
    expect(isDefaultImportFilter(true, ['blitz', 'rapid'])).toBe(false);
    expect(isDefaultImportFilter(true, ['bullet', 'blitz', 'rapid', 'classical'])).toBe(false);
    expect(isDefaultImportFilter(true, [])).toBe(false);
  });
});
