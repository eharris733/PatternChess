import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BRILLIANT_HEX, GREAT_HEX } from './moveClassStyle';

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('Brilliant / Great colours', () => {
  it('match the Tailwind tokens (both config files)', () => {
    for (const f of ['tailwind.config.ts', 'tailwind.config.js']) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).toContain(`brilliant: '${BRILLIANT_HEX}'`);
      expect(src, f).toContain(`great: '${GREAT_HEX}'`);
    }
  });

  it('carry white badge text at AA contrast', () => {
    for (const hex of [BRILLIANT_HEX, GREAT_HEX]) expect(1.05 / (luminance(hex) + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
});
