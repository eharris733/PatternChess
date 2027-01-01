/**
 * Themes and piece sets for gold (functions/_shared/cosmetics.ts).
 * - `cosmetics.owned`: what the caller bought (`<kind>:<id>` keys).
 * - `cosmetics.buy({ kind, id })`: charges the price once; 409 `short` when the
 *   balance doesn't cover it, 400 for an item not sold here.
 */
import { goldBalance } from '../gold';
import { buyCosmetic, ownedCosmetics } from '../cosmetics';
import { cosmeticPrice } from '../../../src/lib/cosmeticShop';
import { argString, badRequest, conflict, userRpc, type RpcRegistry } from './core';

export const handlers: RpcRegistry = {
  'cosmetics.owned': userRpc(async (ctx) => ({ owned: [...(await ownedCosmetics(ctx.db, ctx.user.id))] })),

  'cosmetics.buy': userRpc<{ kind: string; id: string }>(async (ctx, args) => {
    const kind = args.kind;
    // Titles are still earned, as on the website.
    if (kind !== 'theme' && kind !== 'pieceSet') throw badRequest('unknown kind');
    const id = argString(args, 'id');
    const price = cosmeticPrice(kind, id);
    if (typeof price !== 'number') throw badRequest('not for sale', 'not_for_sale');
    const result = await buyCosmetic(ctx.db, ctx.user.id, kind, id, price);
    if (!result.ok) throw conflict('not enough gold', 'short');
    return { charged: result.charged, balance: await goldBalance(ctx.db, ctx.user.id) };
  }),
};
