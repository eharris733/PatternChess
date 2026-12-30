import { rpc } from '../../lib/api';
import type { AvatarParts } from '../../lib/avatar';
import type { PieceSet } from '../../lib/pieceSets';
import type { BoardSkin } from '../../lib/boardSkins';
import { LEGACY_BOARD_THEMES, type BoardTheme } from '../../lib/themeIds';
import type { TablesUpdate } from '../../lib/database.types';
import type { ShopKind } from '../../lib/cosmeticShop';

/**
 * Writes the player's cosmetics (migration 0005): the pixel avatar (null =
 * back to the generated default), piece set, board skin (null = the theme's
 * board) and theme. A sold theme or piece set must be owned first
 * (cosmetics.buy; the server answers 403 `not_owned` otherwise).
 */
export async function updateCosmetics(patch: {
  avatar?: AvatarParts | null;
  pieceSet?: PieceSet;
  boardSkin?: BoardSkin | null;
  theme?: BoardTheme;
}): Promise<void> {
  const row: TablesUpdate<'profiles'> = {};
  if (patch.avatar !== undefined) row.avatar = patch.avatar as TablesUpdate<'profiles'>['avatar'];
  // NULL = the default (cburnett), so a default pick leaves no column value behind.
  if (patch.pieceSet !== undefined) row.piece_set = patch.pieceSet === 'cburnett' ? null : patch.pieceSet;
  if (patch.boardSkin !== undefined) row.board_skin = patch.boardSkin;
  if (patch.theme !== undefined) {
    row.theme = patch.theme;
    if (LEGACY_BOARD_THEMES.includes(patch.theme)) row.board_theme = patch.theme;
  }
  if (Object.keys(row).length === 0) return;
  await rpc('profile.update', { patch: row });
}

export interface PathRewardClaim {
  granted: boolean;
  /** 'not_reached' (the server counts fewer positions) or 'already_claimed'. */
  reason: string | null;
  streakFreezes: number | null;
}

/** Banks a /path rung's streak freeze (once per rung; the server re-checks the rung). */
export async function claimPathReward(rung: number): Promise<PathRewardClaim> {
  const d = await rpc<PathRewardClaim>('profile.claimPathReward', { rung });
  return { granted: !!d?.granted, reason: d?.reason ?? null, streakFreezes: d?.streakFreezes ?? null };
}

/** The player's owned sold cosmetics as `<kind>:<id>` keys (cosmetics.owned; grandfathers on first read). */
export async function getOwnedCosmetics(): Promise<string[]> {
  const d = await rpc<{ owned?: string[] } | null>('cosmetics.owned');
  return d?.owned ?? [];
}

/** Buys a sold cosmetic with gold (cosmetics.buy). Throws ApiError `short` when the balance doesn't cover it. */
export async function buyCosmetic(kind: ShopKind, id: string): Promise<{ charged: number; balance: number }> {
  const d = await rpc<{ charged: number; balance: number }>('cosmetics.buy', { kind, id });
  return { charged: Number(d?.charged ?? 0), balance: Number(d?.balance ?? 0) };
}
