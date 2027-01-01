import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSupporterUnlockStore, type DailyLimitInfo } from '../../state/supporterUnlockStore';
import { useSupporterCheckout } from '../../hooks/useSupporterCheckout';
import { useCountdown } from '../../hooks/useCountdown';
import { formatCountdown } from '../../lib/dailyLimit';
import { SupporterPlanChoice } from './SupporterPlanChoice';
import { BaronShowcase, FounderOffer } from './BaronShowcase';
import { ChevronIcon } from '../icons/ChevronIcon';
import { CoinIcon } from '../icons/CoinIcon';
import { LockIcon } from '../icons/LockIcon';
import { CloseIcon } from '../icons/CloseIcon';
import { LANDING_STATS_SNAPSHOT, useLandingStats } from '../../hooks/useLandingStats';
import { TESTIMONIALS } from '../../content/testimonials';
import { useT } from '../../i18n/useT';
import { OtherWaysToUnlock } from './OtherWaysToUnlock';
import { KeepPlayingFree } from './KeepPlayingFree';
import { track } from '../../lib/analytics';
import { useCycleDistribution } from '../../hooks/useCycleDistribution';
import { usePlanChoice, useSupporterPricing } from '../../hooks/useSupporterPricing';
import type { MessageKey, TKey } from '../../i18n/i18n';

const LIMIT_TITLE: Record<DailyLimitInfo['kind'], MessageKey> = {
  positions: 'limit.title.positions',
  openings: 'limit.title.openings',
  endgames: 'limit.title.endgames',
};
const LIMIT_BODY: Record<DailyLimitInfo['kind'], TKey> = {
  positions: 'limit.body.positions',
  openings: 'limit.body.openings',
  endgames: 'limit.body.endgames',
};

/**
 * The daily-limit header. For positions it leads with the player's backlog
 * (positions from their games never trained, `srBucket` 'new') and how long
 * the free plan takes to reach them; otherwise what today's free share was.
 * Then the live countdown to the reset.
 */
function DailyLimitHeader({ limit }: { limit: DailyLimitInfo }) {
  const t = useT();
  const left = useCountdown(limit.resetsAt);
  // Opening drills have their own daily limit, so the backlog is every other kind.
  const backlog = useCycleDistribution().data?.newPositions ?? 0;
  const showBacklog = limit.kind === 'positions' && backlog > 0;
  const days = Math.ceil(backlog / Math.max(1, limit.limit));
  return (
    <>
      <h2 className="heading-md flex items-center gap-2 pr-8">
        <LockIcon className="h-5 w-5" />
        {showBacklog ? t('limit.backlog.title', { count: backlog }) : t(LIMIT_TITLE[limit.kind])}
      </h2>
      <p className="text-text-primary" data-testid="daily-limit-body">
        {showBacklog ? t('limit.backlog.body', { count: backlog }) : t(LIMIT_BODY[limit.kind], { count: limit.limit })}
      </p>
      {showBacklog && days >= 2 && (
        <p className="text-text-primary" data-testid="daily-limit-pace">
          {t('limit.backlog.pace', { limit: limit.limit, days })}
        </p>
      )}
      <div className="border-2 border-text-primary/20 bg-surface-3 px-3 py-2 flex flex-col items-center">
        <span className="label">{t('limit.unlocksInLabel')}</span>
        <span className="font-mono text-2xl font-semibold text-text-primary tabular-nums" data-testid="daily-limit-timer">
          {formatCountdown(left)}
        </span>
      </div>
    </>
  );
}

/** A player's own words (verbatim, in English) and how much everyone has trained. */
const PAYWALL_QUOTE = TESTIMONIALS.find((q) => q.name === 'Chess dad') ?? TESTIMONIALS[0];

function SocialProof() {
  const t = useT();
  const stats = useLandingStats().data ?? LANDING_STATS_SNAPSHOT;
  return (
    <figure className="flex flex-col gap-1 border-l-4 border-gold-dark pl-3" data-testid="paywall-proof">
      <blockquote className="text-sm text-text-primary">“{PAYWALL_QUOTE.quote}”</blockquote>
      <figcaption className="text-xs text-text-primary">
        {PAYWALL_QUOTE.name}, {PAYWALL_QUOTE.detail} · {t('paywall.trained', { count: stats.positionsReviewed })}
      </figcaption>
    </figure>
  );
}

/** Free vs Baron, row by row: what the money changes, in numbers where there are numbers. */
const COMPARE: { label: MessageKey; free: MessageKey; baron: MessageKey }[] = [
  { label: 'baron.compare.training', free: 'baron.compare.trainingFree', baron: 'baron.compare.trainingBaron' },
  { label: 'baron.compare.gold', free: 'baron.compare.goldFree', baron: 'baron.compare.goldBaron' },
  { label: 'baron.compare.journey', free: 'baron.compare.journeyFree', baron: 'baron.compare.journeyBaron' },
  { label: 'baron.compare.courses', free: 'baron.compare.coursesFree', baron: 'baron.compare.coursesBaron' },
  { label: 'baron.compare.mark', free: 'baron.compare.markFree', baron: 'baron.compare.markBaron' },
];

export function BaronCompare({ className }: { className?: string }) {
  const t = useT();
  return (
    <table className={'w-full border-collapse text-sm ' + (className ?? '')} data-testid="baron-compare">
      <thead>
        <tr>
          <th className="sr-only">{t('baron.compare.what')}</th>
          <th className="label pb-1 text-left font-semibold">{t('baron.compare.free')}</th>
          <th className="label pb-1 text-left font-semibold">
            <span className="inline-flex items-center gap-1">
              <CoinIcon className="h-3.5 w-3.5" /> {t('baron.tag')}
            </span>
          </th>
        </tr>
      </thead>
      <tbody>
        {COMPARE.map((r) => (
          <tr key={r.label} className="border-t border-text-primary/15 align-top">
            <th scope="row" className="py-1.5 pr-2 text-left font-semibold text-text-primary">
              {t(r.label)}
            </th>
            <td className="py-1.5 pr-2 text-text-primary">{t(r.free)}</td>
            <td className="py-1.5 font-semibold text-text-primary">{t(r.baron)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The one "Unlock as a Baron" sheet, in two steps (the "value, then price"
 * pattern): first what the player tried to use (or which daily limit they
 * reached, with the countdown) and what a Baron is (BaronShowcase, the
 * founder offer); then Free vs Baron, the plans (monthly, annual, the
 * one-time Lifetime) and checkout. Stripe returns to this page.
 */
export function SupporterUnlockHost() {
  const request = useSupporterUnlockStore((s) => s.request);
  const close = useSupporterUnlockStore((s) => s.close);
  const { checkout, pending, error } = useSupporterCheckout();
  const [plan, setPlan] = usePlanChoice();
  const [step, setStep] = useState<'why' | 'plans'>('why');
  const { band, ready: bandReady } = useSupporterPricing();
  const t = useT();

  // One event per opening, once the band is the server's.
  const logged = useRef<object | null>(null);
  useEffect(() => {
    if (!request || !bandReady || logged.current === request) return;
    logged.current = request;
    if (request.limit) track('daily_cap_hit', { kind: request.limit.kind, source: 'sheet', band });
    else track('paywall_viewed', { surface: 'unlock_sheet', band });
  }, [request, bandReady, band]);

  // Every opening starts on the first step.
  useEffect(() => setStep('why'), [request]);

  useEffect(() => {
    if (!request) return;
    // Capture phase + stop: Escape closes only this sheet, not a picker
    // modal underneath it (FlairPickerModal listens on window too).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [request, close]);

  if (!request) return null;
  const limit = request.limit ?? null;
  const title = limit ? t(LIMIT_TITLE[limit.kind]) : t('supporterUnlock.title');
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-text-primary/40 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid={limit ? 'daily-limit' : 'supporter-unlock'}
      onClick={close}
    >
      <div className="card relative flex max-h-full w-full max-w-sm flex-col gap-3 overflow-y-auto overscroll-contain [&>*]:shrink-0" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          aria-label={t('common.close')}
          className="btn-ghost absolute top-3 right-3 p-1 text-text-primary"
          onClick={close}
        >
          <CloseIcon className="h-5 w-5" />
        </button>
        {step === 'why' ? (
          <>
            {limit ? (
              <DailyLimitHeader limit={limit} />
            ) : (
              <>
                <h2 className="heading-md flex items-center gap-2 pr-8">
                  <CoinIcon className="h-5 w-5" />
                  {title}
                </h2>
                <p className="text-text-primary font-semibold" data-testid="supporter-unlock-item">
                  {request.item}
                </p>
                {request.earnHint && <p className="text-sm text-text-primary">{request.earnHint}</p>}
              </>
            )}
            <BaronShowcase />
            <FounderOffer />
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setStep('plans');
                track('paywall_step', { step: 'plans', surface: limit ? 'daily_limit' : 'unlock_sheet', band });
              }}
              data-testid="supporter-unlock-next"
            >
              {limit ? t('limit.cta') : t('supporterUnlock.cta')}
            </button>
            <OtherWaysToUnlock />
            {limit && (
              <button type="button" className="btn-outline" onClick={close} data-testid="daily-limit-dismiss">
                {t('limit.notNow')}
              </button>
            )}
            {limit && <KeepPlayingFree source="sheet" onNavigate={close} className="items-center text-center" />}
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn-ghost self-start -ml-2 flex items-center gap-1 px-2 py-1 text-sm"
              onClick={() => setStep('why')}
              data-testid="supporter-unlock-back"
            >
              <ChevronIcon className="h-4 w-4 rotate-180" /> {t('common.back')}
            </button>
            <h2 className="heading-md flex items-center gap-2 pr-8">
              <CoinIcon className="h-5 w-5" />
              {t('baron.plans.title')}
            </h2>
            <BaronCompare />
            <SupporterPlanChoice value={plan} onChange={setPlan} lifetime className="mt-2" />
            <button
              type="button"
              className="btn-primary"
              disabled={pending != null}
              onClick={() => checkout(plan, limit ? 'daily_limit' : 'unlock_sheet')}
              data-testid="supporter-unlock-checkout"
            >
              {pending === 'checkout'
                ? t('supporterUnlock.opening')
                : plan === 'lifetime'
                  ? t('baron.plans.ctaLifetime')
                  : t('baron.plans.cta')}
            </button>
            <p className="-mt-1 text-center text-xs text-text-primary" data-testid="supporter-unlock-terms">
              {plan === 'lifetime' ? t('supporterPlan.lifetimeTerms') : t('supporterPlan.cancelKeep')}
            </p>
            <SocialProof />
            <Link to="/supporter" className="text-xs underline self-start" onClick={close}>
              {t('supporterUnlock.more')}
            </Link>
          </>
        )}
        {error && <p className="text-incorrect text-sm">{error}</p>}
      </div>
    </div>
  );
}
