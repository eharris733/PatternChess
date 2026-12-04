import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Blunder } from '../models/blunder';
import { useTrainingStore } from './trainingStore';

const b = (id: string): Blunder => ({ id } as Blunder);
const ids = () => useTrainingStore.getState().blunders.map((x) => x.id);

describe('trainingStore.mergeQueue', () => {
  const load = vi.fn(async () => {});
  beforeEach(() => {
    load.mockClear();
    useTrainingStore.setState({
      blunders: [b('a'), b('b'), b('c')],
      currentIndex: 0,
      phase: 'solving',
      cappedOut: false,
      attemptedBlunderIds: new Set(['a']),
      loadCurrentBlunder: load,
    });
  });

  it('adds new rows after the board position and re-ranks the untried rest', () => {
    useTrainingStore.getState().mergeQueue([b('b'), b('d'), b('e')], (rows) => [...rows].reverse());
    expect(ids()).toEqual(['a', 'e', 'd', 'c', 'b']);
    expect(useTrainingStore.getState().currentIndex).toBe(0);
    expect(load).not.toHaveBeenCalled();
  });

  it('keeps a requeued miss where it was', () => {
    useTrainingStore.setState({ currentIndex: 1, attemptedBlunderIds: new Set(['a', 'b', 'c']) });
    // Queue: a, b (on the board), c (a retry). New: d.
    useTrainingStore.getState().mergeQueue([b('d')]);
    expect(ids()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('resumes a session that ran out', () => {
    useTrainingStore.setState({ currentIndex: 3, phase: 'complete' });
    useTrainingStore.getState().mergeQueue([b('d')]);
    expect(ids()).toEqual(['a', 'b', 'c', 'd']);
    expect(useTrainingStore.getState().currentIndex).toBe(3);
    expect(useTrainingStore.getState().phase).toBe('loading');
    expect(load).toHaveBeenCalledOnce();
  });

  it('does nothing before the session starts or once the daily cap ended it', () => {
    useTrainingStore.setState({ phase: 'loading' });
    useTrainingStore.getState().mergeQueue([b('d')]);
    expect(ids()).toEqual(['a', 'b', 'c']);
    useTrainingStore.setState({ phase: 'complete', cappedOut: true });
    useTrainingStore.getState().mergeQueue([b('d')]);
    expect(ids()).toEqual(['a', 'b', 'c']);
  });
});
