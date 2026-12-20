import { describe, expect, it, vi } from 'vitest';
import type { Query } from '@tanstack/react-query';

vi.mock('idb-keyval', () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }));

const { shouldPersistQuery, asStale } = await import('./queryPersist');

const q = (queryKey: unknown[], status = 'success') =>
  ({ queryKey, state: { status } }) as unknown as Query;

describe('shouldPersistQuery', () => {
  it('persists read-only stats and lists', () => {
    expect(shouldPersistQuery(q(['games', 'list', 'u1']))).toBe(true);
    expect(shouldPersistQuery(q(['blunders', 'stats', 'u1']))).toBe(true);
  });

  it('never persists the onboarding game count (a restored 0 re-shows onboarding)', () => {
    expect(shouldPersistQuery(q(['games', 'totalCount', 'u1']))).toBe(false);
  });

  it('never persists the due queue, unknown roots or unfinished queries', () => {
    expect(shouldPersistQuery(q(['blunders', 'due', 'u1']))).toBe(false);
    expect(shouldPersistQuery(q(['profile', 'u1']))).toBe(false);
    expect(shouldPersistQuery(q(['games', 'list', 'u1'], 'pending'))).toBe(false);
  });
});

describe('asStale', () => {
  it('marks every restored query out of date, so screens read it again', () => {
    const client = {
      timestamp: 1,
      buster: '',
      clientState: { mutations: [], queries: [{ queryKey: ['courses', 'progress'], queryHash: 'x', state: { data: 1, isInvalidated: false } }] },
    } as unknown as Parameters<typeof asStale>[0];
    expect(asStale(client)?.clientState.queries[0].state).toMatchObject({ data: 1, isInvalidated: true });
    expect(asStale(undefined)).toBeUndefined();
  });
});
