import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sounds', () => ({ playSound: vi.fn() }));
vi.mock('../lib/analytics', () => ({ track: vi.fn() }));

import { useGoldStore } from './goldStore';

const store = () => useGoldStore.getState();
const landAll = () => {
  for (const p of [...store().pops]) store().land(p.id);
};

describe('goldStore: gold the server already paid is counted once (2026-12-30 audit)', () => {
  beforeEach(() => {
    useGoldStore.setState({ pops: [], display: null, held: 0, lastLandAt: 0, session: {}, combo: 0, comboSeq: 0, baron: false });
  });

  it('a refetch that holds the purse before the coin lands never adds it twice', () => {
    store().syncBalance(25);
    store().award('achievement', 25); // server paid: balance is now 50
    store().syncBalance(50); // the refetch lands mid-flight
    expect(store().display).toBe(25);
    landAll();
    expect(store().display).toBe(50);
    store().syncBalance(50);
    expect(store().display).toBe(50);
  });

  it('the Baron welcome purse: awarded with a balance that already holds it', () => {
    store().syncBalance(171);
    store().award('baron_bonus', 500);
    store().syncBalance(671);
    landAll();
    expect(store().display).toBe(671);
  });

  it('a coin that lands before any refetch still adds once', () => {
    store().syncBalance(58);
    store().award('achievement', 25);
    landAll();
    expect(store().display).toBe(83);
    store().syncBalance(83);
    expect(store().display).toBe(83);
  });

  it('a treasure held for its reveal stays off the chip, then lands once', () => {
    store().syncBalance(200);
    useGoldStore.setState({ held: 130 }); // the jump paid 130 treasure
    store().syncBalance(330);
    expect(store().display).toBe(200);
    useGoldStore.setState({ held: 0 });
    store().award('treasure', 130);
    store().syncBalance(330);
    landAll();
    expect(store().display).toBe(330);
  });

  it("a drill's guessed coin still runs ahead of a read that doesn't hold it yet", () => {
    store().syncBalance(100);
    store().award('position');
    const guess = store().pops[0].amount;
    expect(store().pops[0].included).toBe(false);
    landAll();
    store().syncBalance(100); // the write hasn't landed yet
    expect(store().display).toBe(100 + guess);
  });
});
