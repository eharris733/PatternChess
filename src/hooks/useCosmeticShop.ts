import { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { GOLD_KEY, useGold } from './useGold';
import { buyCosmetic, getOwnedCosmetics } from '../services/db/cosmetics';
import { shopStatus, type ShopKind, type ShopStatus } from '../lib/cosmeticShop';
import { useGoldStore } from '../state/goldStore';
import { ApiError } from '../lib/api';
import { currentT } from '../i18n/useT';

export const OWNED_COSMETICS_KEY = ['cosmetics', 'owned'] as const;

/**
 * The cosmetics shop for the pickers (themes, piece sets, flair titles):
 * what the player owns (`cosmetics.owned`, which also grandfathers their old
 * unlocks on the first read), each item's state against the gold balance,
 * and `buy`, which spends the gold on the server and then counts the coins
 * down in the chip. Prices: src/lib/cosmeticShop.ts.
 */
export function useCosmeticShop() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const gold = useGold();
  const spend = useGoldStore((s) => s.spend);
  const ownedQuery = useQuery({
    queryKey: [...OWNED_COSMETICS_KEY, user?.id],
    queryFn: getOwnedCosmetics,
    enabled: !!user,
    staleTime: 5 * 60_000,
  });
  const owned = useMemo(() => new Set(ownedQuery.data ?? []), [ownedQuery.data]);
  const balance = gold.data?.balance ?? 0;
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const status = useCallback(
    (kind: ShopKind, id: string): ShopStatus => shopStatus(kind, id, owned, balance),
    [owned, balance],
  );

  /** Buys one item; true once it's owned. */
  const buy = useCallback(
    async (kind: ShopKind, id: string): Promise<boolean> => {
      setPending(`${kind}:${id}`);
      setError(null);
      try {
        const r = await buyCosmetic(kind, id);
        if (r.charged > 0) spend(r.charged);
        qc.setQueryData([...OWNED_COSMETICS_KEY, user?.id], (cur: string[] | undefined) => [...new Set([...(cur ?? []), `${kind}:${id}`])]);
        void qc.invalidateQueries({ queryKey: GOLD_KEY });
        return true;
      } catch (err) {
        console.warn('[shop] buy failed', err);
        const t = currentT();
        setError(err instanceof ApiError && err.code === 'short' ? t('shop.shortError') : t('shop.error'));
        void qc.invalidateQueries({ queryKey: GOLD_KEY });
        return false;
      } finally {
        setPending(null);
      }
    },
    [qc, spend, user?.id],
  );

  // `ready`: the owned list has loaded (until then a sold tile waits, so nobody is offered what may be theirs).
  return { owned, balance, ready: !!ownedQuery.data && !!gold.data, status, buy, pending, error, clearError: () => setError(null) };
}
