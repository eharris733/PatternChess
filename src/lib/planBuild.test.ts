import { describe, expect, it } from 'vitest';
import { middleStepOrder, planBuildPercent, stallReason, STALL_MS } from './planBuild';

describe('planBuildPercent', () => {
  it('climbs through fetching and analysis and reaches 100 only with a position', () => {
    expect(planBuildPercent({ phase: 'idle', fetched: 0, analyzeIndex: 0, blundersFound: 0 })).toBe(0);
    expect(planBuildPercent({ phase: 'fetching', fetched: 10, analyzeIndex: 0, blundersFound: 0 })).toBe(21);
    expect(planBuildPercent({ phase: 'analyzing', fetched: 20, analyzeIndex: 0, blundersFound: 0 })).toBe(40);
    expect(planBuildPercent({ phase: 'analyzing', fetched: 20, analyzeIndex: 3, blundersFound: 0 })).toBe(97);
    expect(planBuildPercent({ phase: 'analyzing', fetched: 20, analyzeIndex: 3, blundersFound: 2 })).toBe(100);
    expect(planBuildPercent({ phase: 'done', fetched: 20, analyzeIndex: 20, blundersFound: 0 })).toBe(100);
  });
});

describe('stallReason', () => {
  const fetching = { phase: 'fetching' as const, fetched: 0, analyzeIndex: 0, blundersFound: 0 };
  it('names the slow part only after the stall window', () => {
    expect(stallReason(fetching, STALL_MS - 1)).toBeNull();
    expect(stallReason(fetching, STALL_MS)).toBe('site');
    expect(stallReason({ ...fetching, phase: 'analyzing' }, STALL_MS)).toBe('engine');
    expect(stallReason({ ...fetching, phase: 'done' }, STALL_MS)).toBeNull();
  });
});

describe('middleStepOrder', () => {
  it('puts Endgames first only when picked before Openings', () => {
    expect(middleStepOrder(null)).toEqual(['openings', 'endgames']);
    expect(middleStepOrder(['endgames'])).toEqual(['endgames', 'openings']);
    expect(middleStepOrder(['openings', 'endgames'])).toEqual(['openings', 'endgames']);
    expect(middleStepOrder(['tactics', 'endgames', 'openings'])).toEqual(['endgames', 'openings']);
    expect(middleStepOrder(['tactics'])).toEqual(['openings', 'endgames']);
  });
});
