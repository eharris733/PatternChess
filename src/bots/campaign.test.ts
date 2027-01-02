import { describe, expect, it, vi } from 'vitest';
import type { Blunder } from '../models/blunder';
import { markStopDone, pickStopPositions, readDoneStops, stopStatus, type StopInput } from './campaign';

const b = (id: string, kind: Blunder['kind'] = 'tactic') => ({ id, kind }) as Blunder;
const base: StopInput = { signedIn: true, doneStops: new Set(), played: false, available: 3, limitReached: false };

describe('stopStatus', () => {
  it('asks for the stop until it is trained or the duel was played', () => {
    expect(stopStatus('radomir', base)).toBe('todo');
    expect(stopStatus('radomir', { ...base, doneStops: new Set(['radomir']) })).toBe('done');
    expect(stopStatus('radomir', { ...base, played: true })).toBe('done');
  });

  it('never blocks a duel when there is nothing to train', () => {
    expect(stopStatus('radomir', { ...base, signedIn: false })).toBe('skip');
    expect(stopStatus('radomir', { ...base, available: 0 })).toBe('skip');
    expect(stopStatus('radomir', { ...base, limitReached: true })).toBe('skip');
    // A stop already done stays done, positions or not.
    expect(stopStatus('radomir', { ...base, available: 0, doneStops: new Set(['radomir']) })).toBe('done');
  });
});

describe('pickStopPositions', () => {
  it('takes due tactics first, tops up from upcoming, skips other kinds and duplicates', () => {
    expect(pickStopPositions([b('a'), b('o', 'opening'), b('e', 'endgame')], [b('a'), b('c'), b('d'), b('x')])).toEqual(['a', 'c', 'd']);
    expect(pickStopPositions([b('a'), b('b'), b('c'), b('d')], [])).toEqual(['a', 'b', 'c']);
    expect(pickStopPositions([], [])).toEqual([]);
  });
});

describe('done stops', () => {
  it('are kept per player', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    markStopDone('u1', 'radomir');
    markStopDone('u1', 'radomir');
    expect([...readDoneStops('u1')]).toEqual(['radomir']);
    expect(readDoneStops('u2').size).toBe(0);
    expect(readDoneStops(null).size).toBe(0);
    vi.unstubAllGlobals();
  });
});
