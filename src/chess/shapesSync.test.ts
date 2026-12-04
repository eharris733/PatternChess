import { describe, expect, it } from 'vitest';
import { shapesInSync } from './shapesSync';

// chessground's cgHash: width,height,[current],orig,[dest],brush,...
const h = (orig: string, dest: string | undefined, brush: string) => ['640', '640', orig, dest, brush].filter(Boolean).join(',');

describe('shapesInSync', () => {
  it('matches the drawn arrows to the wanted ones', () => {
    expect(shapesInSync([], [])).toBe(true);
    expect(shapesInSync([{ orig: 'b2', dest: 'b4', brush: 'green' }], [h('b2', 'b4', 'green')])).toBe(true);
    expect(shapesInSync([{ orig: 'e4', brush: 'blue' }], [h('e4', undefined, 'blue')])).toBe(true);
  });

  it("catches a previous position's arrow left on screen", () => {
    expect(shapesInSync([], [h('e2', 'a6', 'green')])).toBe(false);
    expect(shapesInSync([{ orig: 'b2', dest: 'b4', brush: 'green' }], [h('e2', 'a6', 'green')])).toBe(false);
  });

  it('catches a missing arrow and ignores piece auto-shapes', () => {
    expect(shapesInSync([{ orig: 'd7', dest: 'c8', brush: 'red' }], [])).toBe(false);
    expect(shapesInSync([{ orig: 'e4', piece: { role: 'queen', color: 'white' } }], [])).toBe(true);
  });

  it('does not confuse squares that share a prefix', () => {
    expect(shapesInSync([{ orig: 'a1', dest: 'a8', brush: 'red' }], [h('a1', 'a8', 'green')])).toBe(false);
  });
});
