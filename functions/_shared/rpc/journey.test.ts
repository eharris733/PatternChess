import { beforeEach, describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth';
import type { AppEnv } from '../db';
import { handlers as journey } from './journey';
import { awardGold } from '../gold';
import { openTestD1, type TestD1 } from './testD1';
import { mapById } from '../../../src/lib/journey';
import { BARON_WELCOME_GOLD, GOLD_RATES } from '../../../src/lib/gold';
import { upgradeCost } from '../../../src/lib/equipment';

const alice: SessionUser = { id: 'u-alice', email: 'alice@example.com', name: 'Alice', image: null, provider: 'google' };
let db: TestD1;

function call<T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const ctx = { db, env: { DB: db } as unknown as AppEnv, user: alice, request: new Request('https://x'), waitUntil: () => {} };
  return journey[name].handler(ctx, args) as Promise<T>;
}
const sql = (q: string, ...p: (string | number | null)[]) => db.sqlite.prepare(q).all(...p) as Record<string, unknown>[];
const balance = () => Number(sql('SELECT coalesce(sum(amount), 0) s FROM gold_ledger WHERE user_id = ?', alice.id)[0].s);
let g = 0;
const give = (amount: number) =>
  db.sqlite.prepare("INSERT INTO gold_ledger (id, user_id, amount, base, reason, ref, created_at) VALUES (?, ?, ?, ?, 'treasure', ?, ?)").run(`g${++g}`, alice.id, amount, amount, `test${g}`, new Date().toISOString());
const makeBaron = () => db.sqlite.prepare("INSERT INTO supporters (user_id, stripe_customer_id, status) VALUES (?, 'cus', 'active')").run(alice.id);
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
async function rejects(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string }).code ?? 'error';
  }
  return 'resolved';
}

beforeEach(async () => {
  db = await openTestD1();
  const now = new Date().toISOString();
  db.sqlite.prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)').run(alice.id, alice.name, alice.email!, now, now);
  db.sqlite.prepare('INSERT INTO profiles (id, referral_code, email_unsub_token, created_at) VALUES (?, ?, ?, ?)').run(alice.id, 'rc', 'tok', now);
});

describe('journey.jump', () => {
  it('makes the first jump free and pays its prize', async () => {
    const r = await call<{ cost: number; prize: { type: string; id: string }; items: unknown[] }>('journey.jump', { map: 'hamlet', square: 'a3' });
    expect(r.cost).toBe(0);
    expect(r.prize).toEqual({ type: 'item', id: 'straw-hood' });
    expect(sql('SELECT item_id, equipped FROM armory_items')).toEqual([{ item_id: 'straw-hood', equipped: 0 }]);
    expect(balance()).toBe(0);
  });

  it('accepts only knight moves, and lets you travel back for free', async () => {
    expect(await rejects(call('journey.jump', { map: 'hamlet', square: 'b2' }))).toBe('not_a_knight_move');
    await call('journey.jump', { map: 'hamlet', square: 'a3' });
    const back = await call<{ travel: boolean }>('journey.jump', { map: 'hamlet', square: 'b1' });
    expect(back.travel).toBe(true);
    expect(sql('SELECT count(*) n FROM journey_squares')[0].n).toBe(1);
  });

  it('charges the square price after the first jump, and refuses when gold is short', async () => {
    await call('journey.jump', { map: 'hamlet', square: 'a3' });
    const price = mapById('hamlet')!.squares.c2.cost;
    give(price - 1);
    expect(await rejects(call('journey.jump', { map: 'hamlet', square: 'c2' }))).toBe('short');
    give(1);
    const r = await call<{ cost: number }>('journey.jump', { map: 'hamlet', square: 'c2' });
    expect(r.cost).toBe(price);
    expect(balance()).toBe(0);
  });

  it('never spends the same coins twice when two jumps race', async () => {
    await call('journey.jump', { map: 'hamlet', square: 'a3' });
    const m = mapById('hamlet')!;
    give(Math.max(m.squares.c2.cost, m.squares.b5.cost));
    const results = await Promise.allSettled([call('journey.jump', { map: 'hamlet', square: 'c2' }), call('journey.jump', { map: 'hamlet', square: 'b5' })]);
    expect(balance()).toBeGreaterThanOrEqual(0);
    expect(results.filter((r) => r.status === 'fulfilled').length).toBeGreaterThanOrEqual(1);
  });

  it('keeps crown squares for Barons', async () => {
    await call('journey.jump', { map: 'hamlet', square: 'd2' }); // free: the Cudgel
    give(10_000);
    await call('journey.jump', { map: 'hamlet', square: 'c4' });
    expect(mapById('hamlet')!.squares.e3.crown).toBe(true);
    expect(await rejects(call('journey.jump', { map: 'hamlet', square: 'e3' }))).toBe('baron_only');
    makeBaron();
    expect(await rejects(call('journey.jump', { map: 'hamlet', square: 'e3' }))).toBe('resolved');
    expect(sql("SELECT item_id FROM armory_items WHERE item_id = 'crown-helm'")).toHaveLength(1);
  });

  it('opens the next map only once its gate is claimed', async () => {
    expect(await rejects(call('journey.jump', { map: 'village', square: 'b3' }))).toBe('map_closed');
    give(10_000);
    // b1 → c3 (the Mill) → a4 → c5 → d3, the gate.
    await call('journey.jump', { map: 'hamlet', square: 'c3' });
    await call('journey.jump', { map: 'hamlet', square: 'a4' });
    await call('journey.jump', { map: 'hamlet', square: 'c5' });
    const r = await call<{ nextMap: string; maps: Array<{ id: string; open: boolean }> }>('journey.jump', { map: 'hamlet', square: 'd3' });
    expect(r.nextMap).toBe('village');
    expect(r.maps.find((m) => m.id === 'village')!.open).toBe(true);
    expect(await rejects(call('journey.jump', { map: 'village', square: 'b3' }))).toBe('resolved');
  });
});

describe('journey.state', () => {
  it('pays a Baron the welcome purse once', async () => {
    makeBaron();
    const a = await call<{ paid: Array<{ amount: number }>; gold: number }>('journey.state');
    expect(a.paid).toEqual([{ reason: 'baron_bonus', amount: BARON_WELCOME_GOLD }]);
    const b = await call<{ paid: unknown[]; gold: number }>('journey.state');
    expect(b.paid).toEqual([]);
    expect(b.gold).toBe(BARON_WELCOME_GOLD);
  });
});

describe('armory', () => {
  it('wears one item per slot', async () => {
    db.sqlite.prepare("INSERT INTO armory_items (user_id, item_id, level, equipped, source, acquired_at) VALUES (?, 'straw-hood', 1, 0, 't', 'x'), (?, 'kettle-hat', 1, 0, 't', 'x')").run(alice.id, alice.id);
    await call('armory.equip', { itemId: 'straw-hood' });
    await call('armory.equip', { itemId: 'kettle-hat' });
    expect(sql('SELECT item_id FROM armory_items WHERE equipped = 1')).toEqual([{ item_id: 'kettle-hat' }]);
    expect(await rejects(call('armory.equip', { itemId: 'crown-helm' }))).toBe('not_owned');
  });

  it('raises payouts by what you wear', async () => {
    db.sqlite.prepare("INSERT INTO armory_items (user_id, item_id, level, equipped, source, acquired_at) VALUES (?, 'flameblade', 5, 1, 't', 'x')").run(alice.id);
    // Blade of the Board: legendary +18% from positions, ×1.8 at level V = +32%.
    const paid = await awardGold(db, alice.id, { reason: 'position', ref: 'x' });
    expect(paid.amount).toBe(Math.round(GOLD_RATES.position * 1.32));
  });

  it('hides a slot on the picture, and the hidden item keeps its perk', async () => {
    db.sqlite.prepare("INSERT INTO armory_items (user_id, item_id, level, equipped, source, acquired_at) VALUES (?, 'flameblade', 5, 1, 't', 'x'), (?, 'kettle-hat', 1, 1, 't', 'x')").run(alice.id, alice.id);
    const before = await awardGold(db, alice.id, { reason: 'position', ref: 'before' });
    const hid = await call<{ hiddenSlots: string[]; perks: { positions: number } }>('armory.setHidden', { slot: 'weapon', hidden: true });
    expect(hid.hiddenSlots).toEqual(['weapon']);
    await call('armory.setHidden', { slot: 'helm', hidden: true });
    expect((await call<{ hiddenSlots: string[] }>('journey.state')).hiddenSlots).toEqual(['helm', 'weapon']);
    // Still worn: the perk total and the payout are unchanged.
    expect(sql('SELECT count(*) n FROM armory_items WHERE equipped = 1')[0].n).toBe(2);
    expect(hid.perks.positions).toBeGreaterThan(0);
    const after = await awardGold(db, alice.id, { reason: 'position', ref: 'after' });
    expect(after.amount).toBe(before.amount);
    const shown = await call<{ hiddenSlots: string[] }>('armory.setHidden', { slot: 'weapon', hidden: false });
    expect(shown.hiddenSlots).toEqual(['helm']);
    expect(await rejects(call('armory.setHidden', { slot: 'cape', hidden: true }))).toBe('bad_request');
    expect(await rejects(call('armory.setHidden', { slot: 'helm', hidden: 'yes' }))).toBe('bad_request');
  });

  it('upgrades for gold or a hammer, up to level V', async () => {
    db.sqlite.prepare("INSERT INTO armory_items (user_id, item_id, level, equipped, source, acquired_at) VALUES (?, 'cudgel', 1, 1, 't', 'x')").run(alice.id);
    expect(await rejects(call('armory.upgrade', { itemId: 'cudgel' }))).toBe('short');
    give(upgradeCost('common', 1)!);
    await call('armory.upgrade', { itemId: 'cudgel' });
    expect(balance()).toBe(0);
    expect(await rejects(call('armory.upgrade', { itemId: 'cudgel', hammer: true }))).toBe('no_hammer');
    db.sqlite.prepare("INSERT INTO journey_state (user_id, hammers, updated_at) VALUES (?, 3, 'x')").run(alice.id);
    for (let i = 0; i < 3; i++) await call('armory.upgrade', { itemId: 'cudgel', hammer: true });
    expect(sql('SELECT level FROM armory_items')[0].level).toBe(5);
    expect(await rejects(call('armory.upgrade', { itemId: 'cudgel', hammer: true }))).toBe('max_level');
  });
});

describe('journey.collectRent', () => {
  it('pays estates on a day you trained, once a day', async () => {
    await call('journey.jump', { map: 'hamlet', square: 'c3' }); // the Mill, 10 a day
    const day = today();
    expect((await call<{ gold: number }>('journey.collectRent', { localDate: day })).gold).toBe(0);
    db.sqlite
      .prepare("INSERT INTO training_sessions (id, user_id, local_date, started_at) VALUES ('s1', ?, ?, ?)")
      .run(alice.id, day, new Date().toISOString());
    expect((await call<{ gold: number }>('journey.collectRent', { localDate: day })).gold).toBe(10);
    expect((await call<{ gold: number }>('journey.collectRent', { localDate: day })).gold).toBe(0);
  });
});
