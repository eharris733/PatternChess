import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useSupporter } from '../../hooks/useSupporter';
import { CoinIcon } from '../icons/CoinIcon';
import { CloseIcon } from '../icons/CloseIcon';
import { useT } from '../../i18n/useT';
import { useGoldStore } from '../../state/goldStore';
import { MyKnightBust } from '../knight/KnightBust';

/**
 * Back from Stripe Checkout on any app page (`?supporter=thanks`, added by
 * checkoutParams.withThanks): thanks the player and re-reads their supporter
 * row until the webhook switches the perks on (usually seconds).
 */
export function SupporterThanksNotice() {
  const [params, setParams] = useSearchParams();
  const thanks = params.get('supporter') === 'thanks';
  const { isSupporter, status } = useSupporter();
  const queryClient = useQueryClient();
  const t = useT();

  useEffect(() => {
    if (!thanks || isSupporter) return;
    const id = window.setInterval(() => void queryClient.invalidateQueries({ queryKey: ['supporter'] }), 2000);
    const stop = window.setTimeout(() => window.clearInterval(id), 60_000);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(stop);
    };
  }, [thanks, isSupporter, queryClient]);

  // The moment the perks switch on: a coin shower, once (audit 4.9).
  const shower = useGoldStore((s) => s.shower);
  const showered = useRef(false);
  useEffect(() => {
    if (!thanks || !isSupporter || showered.current) return;
    showered.current = true;
    shower();
  }, [thanks, isSupporter, shower]);

  if (!thanks) return null;
  const dismiss = () =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.delete('supporter');
        return next;
      },
      { replace: true },
    );
  return (
    <div
      role="status"
      data-testid="supporter-thanks"
      data-active={isSupporter || undefined}
      className="fixed bottom-4 right-4 z-40 max-w-sm card flex items-start gap-3 border-[3px] border-gold-dark pr-10 shadow-[4px_4px_0_rgb(var(--text-primary))]"
    >
      {isSupporter ? <MyKnightBust className="h-14 w-14" /> : <CoinIcon className="h-5 w-5 shrink-0 mt-0.5" />}
      <div className="flex flex-col gap-1">
        {isSupporter && <p className="heading-md">{t('supporterThanks.welcome')}</p>}
        <p className="text-sm text-text-primary">{isSupporter ? t('supporterThanks.active') : t('supporterThanks.pending')}</p>
        {isSupporter && status?.founderSeat && (
          <p className="text-sm font-semibold text-text-primary" data-testid="supporter-thanks-seat">
            {t('supporterThanks.seat', { seat: String(status.founderSeat.seat) })}
          </p>
        )}
      </div>
      <button type="button" aria-label={t('common.close')} className="btn-ghost absolute top-2 right-2 p-1" onClick={dismiss}>
        <CloseIcon className="h-4 w-4" />
      </button>
    </div>
  );
}
