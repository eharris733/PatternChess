import clsx from 'clsx';
import { Link } from 'react-router-dom';
import { CoinIcon } from '../icons/CoinIcon';
import { useT } from '../../i18n/useT';
import type { ShopStatus } from '../../lib/cosmeticShop';

/** A price on a shop tile: a coin and the number, in mono. */
export function ShopPrice({ price, className, testId }: { price: number; className?: string; testId?: string }) {
  const t = useT();
  return (
    <span
      className={clsx('inline-flex items-center gap-1 whitespace-nowrap font-mono text-xs font-bold tabular-nums', className)}
      aria-label={t('shop.price', { count: price })}
      data-testid={testId}
    >
      <CoinIcon className="h-3.5 w-3.5 shrink-0" />
      {price.toLocaleString()}
    </span>
  );
}

/**
 * The one-line bar under a picker once a sold item is picked: its name and
 * price, then Buy (spends the gold, then wears it) or, when gold is short,
 * how much more and a Train link. Two rows on phones (name + price, then
 * the actions), one from sm up; text never wraps.
 */
export function CosmeticBuyBar({
  name,
  status,
  busy,
  error,
  onBuy,
  onCancel,
  testId = 'shop-buy-bar',
}: {
  name: string;
  status: Extract<ShopStatus, { state: 'buy' | 'short' }>;
  busy: boolean;
  error: string | null;
  onBuy: () => void;
  onCancel: () => void;
  testId?: string;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-1" data-testid={testId}>
      <div className="flex flex-col gap-2 border-2 border-text-primary bg-surface px-3 py-2 shadow-card sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text-primary">{name}</span>
          <ShopPrice price={status.price} className="text-text-primary" />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {status.state === 'short' ? (
            <>
              <span className="flex-1 whitespace-nowrap font-mono text-xs text-text-primary" data-testid="shop-short">
                {t('shop.short', { count: status.short })}
              </span>
              <Link to="/training" className="btn-outline h-8 shrink-0 px-3 text-xs" data-testid="shop-train">
                {t('shop.train')}
              </Link>
            </>
          ) : (
            <button type="button" className="btn-primary ml-auto h-8 shrink-0 px-3 text-xs sm:ml-0" disabled={busy} onClick={onBuy} data-testid="shop-buy">
              {busy ? t('shop.buying') : t('shop.buy')}
            </button>
          )}
          <button type="button" className="btn-ghost h-8 shrink-0 px-2 text-xs" onClick={onCancel} data-testid="shop-cancel">
            {t('shop.cancel')}
          </button>
        </div>
      </div>
      {error && (
        <span className="text-sm text-incorrect" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
