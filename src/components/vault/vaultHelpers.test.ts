import { describe, expect, it } from 'vitest';
import { clockText } from './vaultHelpers';

describe('clockText', () => {
  it('writes the base in minutes with the increment', () => {
    expect(clockText('600+0')).toBe('10+0');
    expect(clockText('180+2')).toBe('3+2');
    expect(clockText('90+1')).toBe('1.5+1');
    expect(clockText('30+0')).toBe('½+0');
    expect(clockText('300')).toBe('5+0');
  });

  it('is null for daily and unknown clocks', () => {
    expect(clockText('1/86400')).toBeNull();
    expect(clockText('-')).toBeNull();
    expect(clockText(null)).toBeNull();
  });
});
