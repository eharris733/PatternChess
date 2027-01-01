import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LandingTopBar } from '../components/landing/LandingTopBar';
import { LandingFooter } from '../components/landing/LandingFooter';
import { CoinIcon } from '../components/icons/CoinIcon';
import { ChevronIcon } from '../components/icons/ChevronIcon';
import { useAuth } from '../auth/useAuth';
import { useSupporter } from '../hooks/useSupporter';
import { useSupporterCheckout } from '../hooks/useSupporterCheckout';
import { useHead } from '../seo/useHead';
import { breadcrumbJsonLd } from '../seo/jsonLd';
import { loginUrlWithNext, supporterCheckoutResume } from '../lib/nextPath';
import { isCheckoutPlan } from '../lib/supporterPricing';
import { FOUNDER_SEATS, LIFETIME_CAP, LIFETIME_PRICE_USD } from '../lib/baronOffers';
import { BaronNameRow, BaronPortrait, FounderOffer } from '../components/supporter/BaronShowcase';
import { BaronCompare } from '../components/supporter/BaronCompare';
import { track } from '../lib/analytics';
import { usePlanChoice, useSupporterPricing } from '../hooks/useSupporterPricing';
import { SupporterPlanChoice } from '../components/supporter/SupporterPlanChoice';
import { useT } from '../i18n/useT';
import type { MessageKey } from '../i18n/i18n';

const FAQ: { q: MessageKey; a: MessageKey }[] = [
  { q: 'baronPage.faq.whatQ', a: 'baronPage.faq.whatA' },
  { q: 'baronPage.faq.cancelQ', a: 'baronPage.faq.cancelA' },
  { q: 'baronPage.faq.patronQ', a: 'baronPage.faq.patronA' },
  { q: 'baronPage.faq.founderQ', a: 'baronPage.faq.founderA' },
  { q: 'baronPage.faq.lifetimeQ', a: 'baronPage.faq.lifetimeA' },
];

/** The one big gold button (checkout, or sign-in first). */
const CTA =
  'flex h-[52px] w-full items-center justify-center border-2 border-text-primary bg-gold-dark font-mono text-[15px] font-bold uppercase tracking-[0.06em] text-white shadow-card transition-all hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-card-hover disabled:opacity-60';

function Eyebrow({ className }: { className?: string }) {
  const t = useT();
  return (
    <span className={`items-center gap-2 font-mono text-xs font-bold uppercase text-gold-dark ${className ?? ''}`}>
      <CoinIcon className="h-[18px] w-[18px]" /> {t('baronPage.eyebrow')}
    </span>
  );
}

/**
 * Public: the Baron (supporter) tier. One screen (2026-12-29 round 2): the
 * player's own knight in the gold Baron frame with their gold leaderboard row
 * on the left; on the right the headline, Free vs Baron, the three plans
 * (monthly, annual in the visitor's price band, the one-time Lifetime), the
 * founder offer and one "Become a Baron". The questions sit below the fold.
 * Checkout and the Customer Portal are Stripe-hosted (functions/api/stripe/*);
 * perks switch on from the webhook, so the thank-you state polls until the
 * `supporters` row turns active.
 */
export function SupporterRoute() {
  const t = useT();
  const { session, loading: authLoading } = useAuth();
  const [params, setParams] = useSearchParams();
  // `supporter=thanks` from Checkout (checkoutParams.withThanks); `thanks=1` from older sessions.
  const thanks = params.get('supporter') === 'thanks' || params.get('thanks') === '1';
  // `checkout=1` (older links) means the default plan; `checkout=monthly|annual|lifetime` names one.
  const resumeParam = params.get('checkout');
  const resumeCheckout = resumeParam === '1' || isCheckoutPlan(resumeParam);
  const [plan, setPlan] = usePlanChoice(isCheckoutPlan(resumeParam) ? resumeParam : null);
  const { status, isSupporter, isPending: supporterPending } = useSupporter();
  const { checkout, manage, pending, error } = useSupporterCheckout();
  const resumed = useRef(false);
  const queryClient = useQueryClient();
  const { band, ready: bandReady } = useSupporterPricing();
  const viewLogged = useRef(false);
  useEffect(() => {
    if (!bandReady || viewLogged.current) return;
    viewLogged.current = true;
    track('paywall_viewed', { surface: 'supporter_page', band, signed_in: !!session });
  }, [bandReady, band, session]);

  useHead({
    title: 'Become a Baron',
    description:
      'PatternChess is a free daily chess-training plan. Barons train without a daily limit, earn double gold, claim the crown squares and open every course lesson, from $5 a month billed annually. Lifetime Baron: $250 once, 25 places.',
    canonical: '/supporter',
    jsonLd: [
      breadcrumbJsonLd([
        { name: 'Home', url: '/' },
        { name: 'Baron', url: '/supporter' },
      ]),
    ],
  });

  // Back from sign-in (`/login?next=/supporter?checkout=1`): start checkout
  // once, as soon as we know this player isn't a supporter already. The param
  // is dropped first so a Back from Stripe doesn't bounce straight there again.
  useEffect(() => {
    if (!resumeCheckout || !session || supporterPending || resumed.current) return;
    resumed.current = true;
    setParams(
      (p) => {
        const nextParams = new URLSearchParams(p);
        nextParams.delete('checkout');
        return nextParams;
      },
      { replace: true },
    );
    if (!isSupporter) checkout(plan);
  }, [resumeCheckout, session, supporterPending, isSupporter, checkout, setParams, plan]);

  // Back from Checkout: the webhook usually lands within seconds.
  useEffect(() => {
    if (!thanks || isSupporter || !session) return;
    const id = window.setInterval(() => void queryClient.invalidateQueries({ queryKey: ['supporter'] }), 2000);
    const stop = window.setTimeout(() => window.clearInterval(id), 60_000);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(stop);
    };
  }, [thanks, isSupporter, session, queryClient]);

  const toFaq = () => document.getElementById('faq')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const terms = plan === 'lifetime' ? t('supporterPlan.lifetimeTerms') : null;
  const termsLine = (
    <div className="flex items-center justify-center gap-3 lg:justify-between">
      <span className="whitespace-nowrap text-[13px] text-text-primary lg:text-sm" data-testid="supporter-terms">
        {terms ?? (
          <>
            <span className="hidden lg:inline">{t('baronPage.terms')}</span>
            <span className="lg:hidden">{t('baronPage.termsShort')}</span>
          </>
        )}
      </span>
      <button
        type="button"
        onClick={toFaq}
        className="hidden items-center gap-1 whitespace-nowrap text-sm font-semibold text-gold-dark underline underline-offset-2 hover:text-text-primary lg:flex"
      >
        {t('baronPage.questions')} <ChevronIcon className="h-4 w-4 rotate-90" />
      </button>
    </div>
  );

  let cta: JSX.Element;
  if (authLoading || (session && supporterPending)) {
    // Holds the plans' place so nothing jumps once the session is known.
    cta = <div className="h-[244px] lg:h-[260px]" aria-busy="true" data-testid="supporter-cta-loading" />;
  } else if (thanks && !isSupporter && session) {
    cta = (
      <p className="border-2 border-gold-dark bg-gold-light/25 p-4 text-text-primary" role="status">
        {t('baronPage.thanksPending')}
      </p>
    );
  } else if (isSupporter) {
    cta = (
      <div className="flex flex-col gap-2 border-2 border-gold-dark bg-gold-light/25 p-4">
        <p className="flex items-center gap-2 text-lg font-semibold">
          <CoinIcon className="h-5 w-5" /> {t('baronPage.isBaron')}
        </p>
        {status?.founderSeat && (
          <p className="text-sm text-text-primary" data-testid="supporter-founder-seat">
            {t('baronPage.founderSeat', { seat: String(status.founderSeat.seat), total: String(FOUNDER_SEATS) })}{' '}
            {status.founderSeat.callDone && status.founderSeat.diagnosisSent ? t('baronPage.founderDone') : t('baronPage.founderBook')}
          </p>
        )}
        <p className="text-sm text-text-primary">
          {status?.lifetime
            ? t('baronPage.lifetime')
            : status?.cancelAtPeriodEnd && status.currentPeriodEnd
              ? t('baronPage.endsOn', { date: status.currentPeriodEnd.toLocaleDateString() })
              : t('baronPage.pickFlair')}
        </p>
        <div className="flex flex-wrap gap-3">
          <Link to="/profile" className="btn-outline">
            {t('baronPage.chooseFlair')}
          </Link>
          {!status?.lifetime && status?.subscribed && (
            <button type="button" className="btn-ghost" disabled={pending != null} onClick={manage}>
              {pending === 'portal' ? t('baronPage.opening') : t('baronPage.manage')}
            </button>
          )}
        </div>
      </div>
    );
  } else {
    cta = (
      <>
        <SupporterPlanChoice value={plan} onChange={setPlan} />
        <FounderOffer />
        {session ? (
          <button type="button" className={CTA} disabled={pending != null} onClick={() => checkout(plan)} data-testid="supporter-checkout">
            {pending === 'checkout' ? t('supporterUnlock.opening') : plan === 'lifetime' ? t('baron.plans.ctaLifetime') : t('baron.plans.cta')}
          </button>
        ) : (
          <Link to={loginUrlWithNext(supporterCheckoutResume(plan))} className={CTA} data-testid="supporter-sign-in">
            {t('baronPage.signIn')}
          </Link>
        )}
        {session ? termsLine : <p className="text-center text-[13px] text-text-primary lg:text-left lg:text-sm">{t('baronPage.signInLine')}</p>}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-bg text-text-primary font-sans flex flex-col">
      <LandingTopBar wide />
      <main id="main" className="flex-1 scroll-mt-20">
        <div className="mx-auto grid max-w-[1280px] gap-3 px-4 py-4 sm:px-6 lg:grid-cols-[460px_minmax(0,1fr)] lg:gap-12 lg:px-10 lg:py-6">
          <section className="flex items-stretch gap-3 lg:flex-col lg:gap-3.5" aria-label={t('baron.title')} data-testid="baron-showcase">
            <BaronPortrait className="h-28 w-28 lg:h-[452px] lg:w-[452px]" title={t('baron.knight')} />
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-2.5 lg:flex-none lg:gap-3.5">
              <Eyebrow className="flex lg:hidden" />
              <BaronNameRow className="h-10 lg:h-11 lg:text-base" rank="wide" />
              <p className="hidden whitespace-nowrap text-sm text-text-primary lg:block">{t('baronPage.youEverywhere')}</p>
            </div>
          </section>

          <section className="flex min-w-0 flex-col gap-3">
            <Eyebrow className="hidden lg:flex" />
            <h1 className="text-2xl font-bold leading-tight tracking-tight lg:text-[32px] lg:leading-[1.15]">
              <span className="block whitespace-nowrap">{t('baronPage.titleA')}</span> <span className="block whitespace-nowrap">{t('baronPage.titleB')}</span>
            </h1>
            <BaronCompare />
            {!session && (
              // Signed out, "Gold ×2" and "Crown squares" mean nothing yet (audit 4.11): one line each.
              <dl className="flex flex-col gap-1.5 text-sm text-text-primary" data-testid="baron-explainer">
                {(['gold', 'journey', 'crown'] as const).map((k) => (
                  <div key={k} className="flex gap-2">
                    <dt className="w-[84px] shrink-0 font-semibold lg:w-[120px]">{t(`baronPage.explain.${k}Term` as MessageKey)}</dt>
                    <dd className="min-w-0">{t(`baronPage.explain.${k}` as MessageKey)}</dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="flex flex-col gap-3" data-testid="supporter-cta">
              {cta}
              {error && <p className="text-sm text-incorrect">{error}</p>}
            </div>
          </section>
        </div>

        <section id="faq" className="mx-auto flex max-w-3xl scroll-mt-24 flex-col gap-3 px-4 pb-12 pt-1 sm:px-6 lg:pt-12" data-testid="supporter-faq">
          <h2 className="heading-lg hidden lg:block">{t('baronPage.questions')}</h2>
          {FAQ.map((f) => (
            <details key={f.q} className="group border-2 border-text-primary bg-surface">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-3.5 py-2 font-semibold [&::-webkit-details-marker]:hidden">
                {t(f.q)}
                <ChevronIcon className="h-4 w-4 shrink-0 rotate-90 transition-transform group-open:-rotate-90" />
              </summary>
              <p className="px-3.5 pb-3 text-sm text-text-primary">
                {t(f.a, { seats: String(FOUNDER_SEATS), price: String(LIFETIME_PRICE_USD), cap: String(LIFETIME_CAP) })}
              </p>
            </details>
          ))}
          <p className="mt-2 text-sm text-text-primary">{t('baronPage.money')}</p>
          <p className="text-sm text-text-primary">
            {t.rich('baronPage.payments', {
              terms: (
                <Link to="/terms#supporter" className="underline">
                  {t('baronPage.termsLink')}
                </Link>
              ),
            })}
          </p>
        </section>
      </main>
      <LandingFooter />
    </div>
  );
}
