/**
 * The cosmetics shop (2026-12-30): themes, piece sets and flair titles bought
 * with gold (prices: src/lib/cosmeticShop.ts; ledger + ownership:
 * functions/_shared/cosmetics.ts).
 * - `cosmetics.owned`: the caller's owned sold items (`<kind>:<id>` keys),
 *   grandfathering their old unlocks on the first call.
 * - `cosmetics.buy({ kind, id })`: charges the price once and owns the item;
 *   409 `short` when the balance doesn't cover it, 400 for an item not sold.
 */
import { goldBalance } from '../gold';
import { buyCosmetic, ownedCosmetics } from '../cosmetics';
import { cosmeticPrice, isShopKind } from '../../../src/lib/cosmeticShop';
import { argString, badRequest, conflict, userRpc, type RpcRegistry } from './core';

export const handlers: RpcRegistry = {
  'cosmetics.owned': userRpc(async (ctx) => ({ owned: [...(await ownedCosmetics(ctx.db, ctx.user.id))] })),

  'cosmetics.buy': userRpc<{ kind: string; id: string }>(async (ctx, args) => {
    const kind = args.kind;
    if (!isShopKind(kind)) throw badRequest('unknown kind');
    const id = argString(args, 'id');
    const price = cosmeticPrice(kind, id);
    if (price == null) throw badRequest('not for sale', 'not_for_sale');
    const result = await buyCosmetic(ctx.db, ctx.user.id, kind, id, price);
    if (!result.ok) throw conflict('not enough gold', 'short');
    return { charged: result.charged, balance: await goldBalance(ctx.db, ctx.user.id) };
  }),
};
