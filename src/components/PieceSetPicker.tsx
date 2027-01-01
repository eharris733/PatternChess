import { useState } from 'react';
import clsx from 'clsx';
import { useCosmeticShop } from '../hooks/useCosmeticShop';
import { CosmeticBuyBar, ShopPrice } from './shop/ShopPrice';
import { useT } from '../i18n/useT';
import { openSupporterUnlock } from '../state/supporterUnlockStore';
import { useNavigate } from 'react-router-dom';
import { isStoryItem, STORY_PATH } from '../lib/rewards';
import { PIECE_SETS, PIECE_SET_INFO, type PieceSet } from '../lib/pieceSets';
import { usePieceImages } from '../hooks/usePieceImages';
import { LockIcon } from './icons/LockIcon';

/** Four pieces of one set on the current theme's squares. */
export function PieceSetStrip({ set, className }: { set: PieceSet; className?: string }) {
  const srcs = usePieceImages(set);
  const keys = ['wk', 'wn', 'bq', 'bp'];
  return (
    <div className={clsx('grid grid-cols-4 border border-text-primary/40', className)} aria-hidden>
      {keys.map((k, i) => (
        <div
          key={k}
          className="aspect-square"
          style={{ backgroundColor: i % 2 === 0 ? 'var(--board-light)' : 'var(--board-dark)' }}
        >
          {srcs?.[k] && <img src={srcs[k]} alt="" className="h-full w-full" draggable={false} />}
        </div>
      ))}
    </div>
  );
}

interface PieceSetPickerProps {
  value: PieceSet;
  onChange: (set: PieceSet) => void;
  /** Story sets the player hasn't earned (src/lib/rewards.ts) and what unlocks each. Sold sets are handled here. */
  locked?: (set: PieceSet) => string | null;
}

/**
 * /profile "Pieces": every bundled set with a live preview and its credit
 * (public/pieces/LICENSES.md). The classic set is free, the story's sets are
 * earned in The Lord of the Board, and the rest are bought with gold
 * (src/lib/cosmeticShop.ts): an unowned one shows its price and opens the buy
 * bar under the grid.
 */
export function PieceSetPicker({ value, onChange, locked }: PieceSetPickerProps) {
  const t = useT();
  const navigate = useNavigate();
  const shop = useCosmeticShop();
  const [picked, setPicked] = useState<PieceSet | null>(null);
  const pickedStatus = picked ? shop.status('pieceSet', picked) : null;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3" data-testid="piece-set-picker">
        {PIECE_SETS.map((set) => {
          const info = PIECE_SET_INFO[set];
          const active = value === set;
          const sale = shop.status('pieceSet', set);
          const forSale = (sale.state === 'buy' || sale.state === 'short') && !active;
          const waiting = sale.state !== 'free' && !shop.ready && !active;
          const lockHint = sale.state === 'free' ? (locked?.(set) ?? null) : null;
          return (
            <button
              key={set}
              type="button"
              aria-pressed={active}
              aria-label={lockHint ? `${info.label} (locked: ${lockHint})` : undefined}
              data-testid={`piece-set-option-${set}`}
              data-locked={lockHint != null || undefined}
              data-for-sale={forSale || undefined}
              disabled={waiting}
              onClick={() => {
                shop.clearError();
                if (forSale) setPicked(set);
                else if (lockHint && isStoryItem({ kind: 'pieceSet', id: set })) navigate(STORY_PATH);
                else if (lockHint)
                  openSupporterUnlock({
                    item: t('supporterUnlock.pieceSet', { name: info.label }),
                    earnHint: t('supporterUnlock.orEarn', { hint: lockHint }),
                  });
                else {
                  setPicked(null);
                  onChange(set);
                }
              }}
              className={clsx(
                'flex flex-col gap-2 border-2 bg-surface p-3 text-left transition-all disabled:cursor-wait',
                active ? 'border-text-primary shadow-card' : picked === set ? 'border-accent shadow-card' : 'border-text-primary/30 hover:border-text-primary',
                lockHint && 'hover:border-text-primary/60',
              )}
            >
              <PieceSetStrip set={set} className={clsx(lockHint && 'opacity-50')} />
              <span className="flex items-center gap-1 text-xs font-semibold text-text-primary">
                {lockHint && <LockIcon className="h-3.5 w-3.5" />}
                <span className="min-w-0 flex-1 truncate">{info.label}</span>
                {forSale && <ShopPrice price={sale.price} testId={`piece-set-price-${set}`} />}
              </span>
              <span className="text-[11px] leading-tight text-text-primary">
                {lockHint ?? `${info.author} · ${info.licence}`}
              </span>
            </button>
          );
        })}
      </div>
      {picked && pickedStatus && (pickedStatus.state === 'buy' || pickedStatus.state === 'short') && (
        <CosmeticBuyBar
          name={t('supporterUnlock.pieceSet', { name: PIECE_SET_INFO[picked].label })}
          status={pickedStatus}
          busy={shop.pending === `pieceSet:${picked}`}
          error={shop.error}
          onCancel={() => setPicked(null)}
          onBuy={() =>
            void shop.buy('pieceSet', picked).then((ok) => {
              if (!ok) return;
              setPicked(null);
              onChange(picked);
            })
          }
        />
      )}
    </div>
  );
}
