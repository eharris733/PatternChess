/**
 * The knight's journey and its armory (2026-12-29, Baron phase 3). The rules
 * are the pure src/lib/journey.ts and src/lib/equipment.ts; every write here
 * re-checks them on the server's own state:
 * - `journey.state`: squares, the knight's place per map, gear, hammers,
 *   estate rent, and the Baron welcome purse (paid once, on read).
 * - `journey.jump({ map, square })`: a knight's move from where the knight
 *   stands. A claimed square is free to land on; an unclaimed one costs its
 *   price (boots discount it; the very first jump is free), needs Barony when
 *   it's a crown square, and pays its prize. Gold is spent with the guarded
 *   `spendGold`, so two jumps at once can't spend the same coins.
 * - `armory.equip({ itemId })` / `armory.unequip({ slot })`: one worn item a slot.
 * - `armory.upgrade({ itemId, hammer })`: the blacksmith, I → V, for gold or a hammer.
 * - `armory.setHidden({ slot, hidden })`: hide a slot's item on the knight's
 *   picture. It stays worn, so its perk still counts in every payout.
 * - `journey.collectRent({ localDate })`: estates pay on a day you trained,
 *   holding up to 7 days.
 * - `journey.introDone`: the tutorial was seen.
 * - `armory.look`: the worn items the knight's picture shows (for the
 *   sidebar and profile busts), granting a story skin first when the saved
 *   avatar still wears it as an old part (functions/_shared/earnedGear.ts).
 *   `journey.state` grants every earned item (story gear, the Crown).
 */
import { all, first, nowIso, run } from '../db';
import { awardGold, goldBalance, spendGold, wornItems } from '../gold';
import { hasSupporterPerks } from '../supporterGrants';
import { argBool, argString, badRequest, conflict, forbidden, notFound, userRpc, type RpcRegistry } from './core';
import { argToday } from './gold';
import { grantEarnedGear, shownLoadouts, wearsUngrantedPart } from '../earnedGear';
import { checkJump, knightMoves, mapById, mapOpen, rentDays, rentPerDay, type Prize } from '../../../src/lib/journey';
import { MAX_LEVEL, SLOTS, itemById, perkTotals, upgradeCost, type Slot } from '../../../src/lib/equipment';
import { BARON_WELCOME_GOLD, type GoldReason } from '../../../src/lib/gold';

interface StateRow {
  map: string;
  positions: Record<string, string>;
  hammers: number;
  rent_through: string | null;
  intro_at: string | null;
  hidden_slots: unknown;
}

async function loadState(db: D1Database, userId: string) {
  const st = await first<StateRow>(db, 'SELECT map, positions, hammers, rent_through, intro_at, hidden_slots FROM journey_state WHERE user_id = ?', [userId], 'journey_state');
  const claimed = await all<{ map: string; square: string }>(db, 'SELECT map, square FROM journey_squares WHERE user_id = ?', [userId]);
  const items = await all<{ item_id: string; level: number; equipped: boolean }>(db, 'SELECT item_id, level, equipped FROM armory_items WHERE user_id = ?', [userId], 'armory_items');
  return {
    map: st?.map ?? 'hamlet',
    positions: (st?.positions && typeof st.positions === 'object' ? st.positions : {}) as Record<string, string>,
    hammers: Number(st?.hammers ?? 0),
    rentThrough: st?.rent_through ?? null,
    introAt: st?.intro_at ?? null,
    hiddenSlots: Array.isArray(st?.hidden_slots) ? (st.hidden_slots as unknown[]).filter((x): x is Slot => SLOTS.includes(x as Slot)) : [],
    claimed,
    items: items.filter((i) => itemById(i.item_id)).map((i) => ({ id: i.item_id, level: Number(i.level) || 1, equipped: !!i.equipped })),
  };
}

async function saveState(db: D1Database, userId: string, patch: { map?: string; positions?: Record<string, string>; hammersDelta?: number; rentThrough?: string; introAt?: string }) {
  await run(
    db,
    `INSERT INTO journey_state (user_id, map, positions, hammers, rent_through, intro_at, updated_at)
     VALUES (?1, coalesce(?2, 'hamlet'), coalesce(?3, '{}'), max(0, coalesce(?4, 0)), ?5, ?6, ?7)
     ON CONFLICT (user_id) DO UPDATE SET
       map = coalesce(?2, map),
       positions = coalesce(?3, positions),
       hammers = max(0, hammers + coalesce(?4, 0)),
       rent_through = coalesce(?5, rent_through),
       intro_at = coalesce(intro_at, ?6),
       updated_at = ?7`,
    [userId, patch.map ?? null, patch.positions ? JSON.stringify(patch.positions) : null, patch.hammersDelta ?? null, patch.rentThrough ?? null, patch.introAt ?? null, nowIso()],
  );
}

function argSlot(args: Record<string, unknown>): Slot {
  const s = argString(args, 'slot');
  if (!SLOTS.includes(s as Slot)) throw badRequest('unknown slot');
  return s as Slot;
}

/** The view the client draws: what's claimed, where the knight is, what it owns. */
async function view(db: D1Database, userId: string) {
  const s = await loadState(db, userId);
  const owned = s.items.map((i) => ({ item: itemById(i.id)!, level: i.level }));
  const worn = s.items.filter((i) => i.equipped).map((i) => ({ item: itemById(i.id)!, level: i.level }));
  const totals = perkTotals(worn);
  return {
    gold: await goldBalance(db, userId),
    baron: await hasSupporterPerks(db, userId),
    currentMap: s.map,
    maps: ['hamlet', 'village', 'city', 'kingdom'].map((id) => ({
      id,
      open: mapOpen(id, s.claimed),
      at: s.positions[id] ?? mapById(id)!.start,
      claimed: s.claimed.filter((c) => c.map === id).map((c) => c.square),
    })),
    items: s.items,
    hammers: s.hammers,
    introAt: s.introAt,
    hiddenSlots: s.hiddenSlots,
    firstJump: s.claimed.length === 0,
    rentPerDay: Math.round(rentPerDay(s.claimed) * (1 + totals.rent / 100)),
    rentThrough: s.rentThrough,
    perks: totals,
    owned: owned.length,
  };
}

export const handlers: RpcRegistry = {
  'journey.state': userRpc(async (ctx) => {
    const paid: Array<{ reason: GoldReason; amount: number }> = [];
    if (await hasSupporterPerks(ctx.db, ctx.user.id)) {
      const welcome = await awardGold(ctx.db, ctx.user.id, { reason: 'baron_bonus', ref: 'v1', base: BARON_WELCOME_GOLD, multiply: false });
      if (welcome.amount > 0) paid.push({ reason: 'baron_bonus', amount: welcome.amount });
    }
    const granted = await grantEarnedGear(ctx.db, ctx.user.id);
    return { ...(await view(ctx.db, ctx.user.id)), paid, granted };
  }),

  'armory.look': userRpc(async (ctx) => {
    if (await wearsUngrantedPart(ctx.db, ctx.user.id)) await grantEarnedGear(ctx.db, ctx.user.id);
    return { shown: (await shownLoadouts(ctx.db, [ctx.user.id])).get(ctx.user.id) ?? [] };
  }),

  'journey.jump': userRpc<{ map: string; square: string }>(async (ctx, args) => {
    const uid = ctx.user.id;
    const map = mapById(argString(args, 'map'));
    if (!map) throw notFound('no such map');
    const sq = argString(args, 'square');
    if (!map.squares[sq]) throw badRequest('no such square');
    const s = await loadState(ctx.db, uid);
    if (!mapOpen(map.id, s.claimed)) throw forbidden('this map is not open yet', 'map_closed');
    const at = s.positions[map.id] ?? map.start;
    if (!knightMoves(at, map.size).includes(sq)) throw badRequest('not a knight move from your square', 'not_a_knight_move');
    const claimedHere = new Set(s.claimed.filter((c) => c.map === map.id).map((c) => c.square));
    const positions = { ...s.positions, [map.id]: sq };

    // Landing on a square you already hold (or the start) is travel: free, no prize.
    if (claimedHere.has(sq) || sq === map.start) {
      await saveState(ctx.db, uid, { map: map.id, positions });
      return { travel: true, prize: null, cost: 0, ...(await view(ctx.db, uid)) };
    }

    const worn = await wornItems(ctx.db, uid);
    const check = checkJump(map, {
      at,
      claimed: claimedHere,
      gold: await goldBalance(ctx.db, uid),
      baron: await hasSupporterPerks(ctx.db, uid),
      discountPct: perkTotals(worn).jumps,
      firstJump: s.claimed.length === 0,
    }, sq);
    if (!check.ok) {
      if (check.reason === 'baron_only') throw forbidden('crown squares open for Barons', 'baron_only');
      if (check.reason === 'short') throw conflict('not enough gold', 'short');
      throw badRequest('cannot jump there', check.reason);
    }
    if (!(await spendGold(ctx.db, uid, { reason: 'jump', ref: `${map.id}:${sq}`, cost: check.cost }))) throw conflict('not enough gold', 'short');

    await run(ctx.db, 'INSERT INTO journey_squares (user_id, map, square, claimed_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', [uid, map.id, sq, nowIso()]);
    const prize: Prize = map.squares[sq].prize;
    let nextMap: string | null = null;
    switch (prize.type) {
      case 'item':
        await run(ctx.db, `INSERT INTO armory_items (user_id, item_id, level, equipped, source, acquired_at) VALUES (?, ?, 1, 0, ?, ?) ON CONFLICT DO NOTHING`, [uid, prize.id, `map:${map.id}:${sq}`, nowIso()]);
        break;
      case 'gold':
        await awardGold(ctx.db, uid, { reason: 'treasure', ref: `${map.id}:${sq}`, base: prize.amount, multiply: false });
        break;
      case 'freeze': {
        const res = await run(ctx.db, 'UPDATE profiles SET streak_freezes = streak_freezes + 1 WHERE id = ? AND streak_freezes < 2', [uid]);
        // Freezes already full: the square pays a little gold instead.
        if ((res.changes ?? 0) === 0) await awardGold(ctx.db, uid, { reason: 'treasure', ref: `${map.id}:${sq}`, base: 50, multiply: false });
        break;
      }
      case 'hammer':
        await saveState(ctx.db, uid, { hammersDelta: 1 });
        break;
      case 'gate': {
        const i = ['hamlet', 'village', 'city', 'kingdom'].indexOf(map.id);
        nextMap = ['hamlet', 'village', 'city', 'kingdom'][i + 1] ?? null;
        break;
      }
      default:
        break;
    }
    await saveState(ctx.db, uid, { map: nextMap ?? map.id, positions });
    return { travel: false, prize, cost: check.cost, nextMap, ...(await view(ctx.db, uid)) };
  }),

  'armory.equip': userRpc<{ itemId: string }>(async (ctx, args) => {
    const item = itemById(argString(args, 'itemId'));
    if (!item) throw notFound('no such item');
    let owned = await first(ctx.db, 'SELECT 1 AS x FROM armory_items WHERE user_id = ? AND item_id = ?', [ctx.user.id, item.id]);
    // Earned gear (a story win, the 1,000-position Crown) may not be granted yet: "Use it now" in the reward reveal grants it first.
    if (!owned && item.earned && (await grantEarnedGear(ctx.db, ctx.user.id)).includes(item.id)) owned = { x: 1 };
    if (!owned) throw forbidden('you do not own this item', 'not_owned');
    const sameSlot = (await all<{ item_id: string }>(ctx.db, 'SELECT item_id FROM armory_items WHERE user_id = ? AND equipped = 1', [ctx.user.id])).filter((r) => itemById(r.item_id)?.slot === item.slot);
    for (const r of sameSlot) await run(ctx.db, 'UPDATE armory_items SET equipped = 0 WHERE user_id = ? AND item_id = ?', [ctx.user.id, r.item_id]);
    await run(ctx.db, 'UPDATE armory_items SET equipped = 1 WHERE user_id = ? AND item_id = ?', [ctx.user.id, item.id]);
    return view(ctx.db, ctx.user.id);
  }),

  'armory.unequip': userRpc<{ slot: Slot }>(async (ctx, args) => {
    const slot = argSlot(args);
    const worn = await all<{ item_id: string }>(ctx.db, 'SELECT item_id FROM armory_items WHERE user_id = ? AND equipped = 1', [ctx.user.id]);
    for (const r of worn) if (itemById(r.item_id)?.slot === slot) await run(ctx.db, 'UPDATE armory_items SET equipped = 0 WHERE user_id = ? AND item_id = ?', [ctx.user.id, r.item_id]);
    return view(ctx.db, ctx.user.id);
  }),

  'armory.upgrade': userRpc<{ itemId: string; hammer?: boolean }>(async (ctx, args) => {
    const uid = ctx.user.id;
    const item = itemById(argString(args, 'itemId'));
    if (!item) throw notFound('no such item');
    const row = await first<{ level: number }>(ctx.db, 'SELECT level FROM armory_items WHERE user_id = ? AND item_id = ?', [uid, item.id]);
    if (!row) throw forbidden('you do not own this item', 'not_owned');
    const level = Number(row.level) || 1;
    const cost = upgradeCost(item.rarity, level);
    if (cost == null || level >= MAX_LEVEL) throw conflict('already at the top level', 'max_level');
    if (args.hammer != null && argBool(args, 'hammer')) {
      const used = await run(ctx.db, 'UPDATE journey_state SET hammers = hammers - 1, updated_at = ? WHERE user_id = ? AND hammers > 0', [nowIso(), uid]);
      if ((used.changes ?? 0) === 0) throw conflict('no hammers left', 'no_hammer');
    } else if (!(await spendGold(ctx.db, uid, { reason: 'upgrade', ref: `${item.id}:${level + 1}`, cost }))) {
      throw conflict('not enough gold', 'short');
    }
    await run(ctx.db, 'UPDATE armory_items SET level = ? WHERE user_id = ? AND item_id = ? AND level = ?', [level + 1, uid, item.id, level]);
    return view(ctx.db, uid);
  }),

  'armory.setHidden': userRpc<{ slot: Slot; hidden: boolean }>(async (ctx, args) => {
    const slot = argSlot(args);
    const hidden = argBool(args, 'hidden');
    const s = await loadState(ctx.db, ctx.user.id);
    const next = SLOTS.filter((x) => (x === slot ? hidden : s.hiddenSlots.includes(x)));
    await run(
      ctx.db,
      `INSERT INTO journey_state (user_id, hidden_slots, updated_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (user_id) DO UPDATE SET hidden_slots = ?2, updated_at = ?3`,
      [ctx.user.id, JSON.stringify(next), nowIso()],
    );
    return view(ctx.db, ctx.user.id);
  }),

  'journey.collectRent': userRpc<{ localDate: string }>(async (ctx, args) => {
    const uid = ctx.user.id;
    const today = argToday(args);
    const trained = await first<{ n: number }>(ctx.db, 'SELECT count(*) AS n FROM training_sessions WHERE user_id = ? AND local_date = ?', [uid, today]);
    const s = await loadState(ctx.db, uid);
    const perDay = rentPerDay(s.claimed);
    const days = rentDays(s.rentThrough, today);
    if (!Number(trained?.n) || perDay <= 0 || days <= 0) return { gold: 0, days: 0, balance: await goldBalance(ctx.db, uid) };
    const rentPct = perkTotals(await wornItems(ctx.db, uid)).rent;
    const paid = await awardGold(ctx.db, uid, { reason: 'rent', ref: today, base: Math.round(days * perDay * (1 + rentPct / 100)) });
    await saveState(ctx.db, uid, { rentThrough: today });
    return { gold: paid.amount, days, balance: await goldBalance(ctx.db, uid) };
  }),

  'journey.introDone': userRpc(async (ctx) => {
    await saveState(ctx.db, ctx.user.id, { introAt: nowIso() });
    return { ok: true };
  }),
};

