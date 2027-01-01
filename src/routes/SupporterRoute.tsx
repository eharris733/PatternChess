import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LandingTopBar } from '../components/landing/LandingTopBar';
import { LandingFooter } from '../components/landing/LandingFooter';
import { CoinIcon } from '../components/icons/CoinIcon';
import { useAuth } from '../auth/useAuth';
import { LANDING_STATS_SNAPSHOT, useLandingStats } from '../hooks/useLandingStats';
import { useSupporter } from '../hooks/useSupporter';
import { useSupporterCheckout } from '../hooks/useSupporterCheckout';
import { useHead } from '../seo/useHead';
import { breadcrumbJsonLd } from '../seo/jsonLd';
import { loginUrlWithNext, supporterCheckoutResume } from '../lib/nextPath';
import { isSupporterPlan } from '../lib/supporterPricing';
import { formatUsd } from '../lib/regionalPricing';
import { track } from '../lib/analytics';
import { usePlanChoice, useSupporterPricing } from '../hooks/useSupporterPricing';
import { SupporterPlanChoice } from '../components/supporter/SupporterPlanChoice';

const PERKS: { title: string; body: string }[] = [
  { title: 'Unlimited training', body: 'No daily limit on positions, opening reviews or endgames, and a daily goal past 20 blunders.' },
  { title: 'Every course lesson', body: 'Day 3 onward of every course, every new course as it launches, and the article at each path milestone.' },
  { title: 'Every look', body: 'All board themes, piece sets and avatar items, without waiting for path milestones.' },
  { title: 'The Baron coin', body: 'The Baron title and a gold coin next to your name, on your profile and the leaderboards.' },
  { title: 'Mobile app', body: 'First in line for the beta when it opens.' },
  { title: 'Cancel any time', body: 'Monthly by default. Stop whenever you like from your profile, and keep your perks to the end of the month.' },
];

const CTA =
  'inline-block font-mono uppercase text-xs tracking-tight border-2 border-text-primary bg-gold-dark text-bg px-5 py-3 rounded-none shadow-card hover:shadow-card-hover hover:translate-x-[2px] hover:translate-y-[2px] transition-all disabled:opacity-60';

/**
 * Public: the Baron (supporter) tier, $12 monthly (the default) or $5/month
 * billed annually, in the visitor's price band (useSupporterPricing).
 * Checkout and the Customer Portal are
 * Stripe-hosted (functions/api/stripe/*); perks switch on from the webhook,
 * so the thank-you state polls until the `supporters` row turns active.
 */
export function SupporterRoute() {
  const { session, loading: authLoading } = useAuth();
  const [params, setParams] = useSearchParams();
  // `supporter=thanks` from Checkout (checkoutParams.withThanks); `thanks=1` from older sessions.
  const thanks = params.get('supporter') === 'thanks' || params.get('thanks') === '1';
  // `checkout=1` (older links) means the default plan; `checkout=monthly|annual` names one.
  const resumeParam = params.get('checkout');
  const resumeCheckout = resumeParam === '1' || isSupporterPlan(resumeParam);
  const [plan, setPlan] = usePlanChoice(isSupporterPlan(resumeParam) ? resumeParam : null);
  const { status, isSupporter, isPending: supporterPending } = useSupporter();
  const { checkout, manage, pending, error } = useSupporterCheckout();
  const resumed = useRef(false);
  const { data: stats } = useLandingStats();
  const elo = (stats ?? LANDING_STATS_SNAPSHOT).eloGained;
  const queryClient = useQueryClient();
  const { pricing, band, ready: bandReady } = useSupporterPricing();
  const viewLogged = useRef(false);
  useEffect(() => {
    if (!bandReady || viewLogged.current) return;
    viewLogged.current = true;
    track('paywall_viewed', { surface: 'supporter_page', band, signed_in: !!session });
  }, [bandReady, band, session]);

  useHead({
    title: 'Become a Baron',
    description:
      'PatternChess is a free daily chess-training plan. Barons train without a daily limit, open every course lesson and look, and wear the Baron coin, from $5 a month billed annually.',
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

  return (
    <div className="min-h-screen bg-bg text-text-primary font-sans flex flex-col">
      <LandingTopBar />
      <main id="main" className="flex-1 scroll-mt-20">
        <div className="max-w-3xl mx-auto px-6 py-12 flex flex-col gap-10">
          <header className="flex flex-col gap-3">
            <span className="font-mono uppercase text-xs tracking-tight text-gold-dark flex items-center gap-1.5">
              <CoinIcon className="h-4 w-4" /> Become a Baron
            </span>
            <h1 className="text-3xl font-bold tracking-tight">No daily limit on your own blunders.</h1>
            <p className="text-lg text-text-primary leading-relaxed">
              Your daily plan on PatternChess stays free for everyone. Barons train as much as they want, open
              every course lesson and every look, and wear the Baron coin. ${formatUsd(pricing.monthly.perMonth)} a month, or $
              {formatUsd(pricing.annual.perMonth)} a month billed annually.
            </p>
            {elo > 0 && (
              <p className="text-text-primary">
                PatternChess players have gained +{elo.toLocaleString()} Elo between them so far.
              </p>
            )}
          </header>

          <section className="border-2 border-text-primary bg-surface p-6 flex flex-col gap-4" data-testid="supporter-cta">
            {authLoading || (session && supporterPending) ? (
              <div className="h-12" aria-busy="true" data-testid="supporter-cta-loading" />
            ) : thanks && !isSupporter && session ? (
              <p className="text-text-primary" role="status">
                Thank you! Your Baron perks switch on in a few seconds.
              </p>
            ) : isSupporter ? (
              <>
                <p className="flex items-center gap-2 text-lg font-semibold">
                  <CoinIcon className="h-5 w-5" /> You're a Baron. Thank you.
                </p>
                <p className="text-sm text-text-primary">
                  {status?.cancelAtPeriodEnd && status.currentPeriodEnd
                    ? `Your barony ends on ${status.currentPeriodEnd.toLocaleDateString()}. You keep the Founding Baron flair after that.`
                    : 'Pick your Baron flair from your profile.'}
                </p>
                <div className="flex flex-wrap gap-3">
                  <Link to="/profile" className="btn-outline">
                    Choose flair
                  </Link>
                  <button type="button" className="btn-ghost" disabled={pending != null} onClick={manage}>
                    {pending === 'portal' ? 'Opening…' : 'Manage subscription'}
                  </button>
                </div>
              </>
            ) : session ? (
              <>
                <SupporterPlanChoice value={plan} onChange={setPlan} className="max-w-md" />
                <div>
                  <button
                    type="button"
                    className={CTA}
                    disabled={pending != null}
                    onClick={() => checkout(plan)}
                    data-testid="supporter-checkout"
                  >
                    {pending === 'checkout' ? 'Opening checkout…' : 'Become a Baron'}
                  </button>
                </div>
                <p className="text-sm text-text-primary">Cancel any time. Your daily training stays free either way.</p>
              </>
            ) : (
              <>
                <SupporterPlanChoice value={plan} onChange={setPlan} className="max-w-md" />
                <p className="text-text-primary">Sign in and we'll take you straight to checkout.</p>
                <div>
                  <Link to={loginUrlWithNext(supporterCheckoutResume(plan))} className={CTA} data-testid="supporter-sign-in">
                    Sign in to become a Baron
                  </Link>
                </div>
              </>
            )}
            {error && <p className="text-incorrect text-sm">{error}</p>}
          </section>

          <section className="flex flex-col gap-4">
            <h2 className="font-mono uppercase tracking-tight text-xl">What Barons get</h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {PERKS.map((p) => (
                <li key={p.title} className="border-2 border-text-primary bg-surface p-4 flex flex-col gap-1">
                  <span className="font-mono uppercase text-xs tracking-tight text-gold-dark">{p.title}</span>
                  <span className="text-sm text-text-primary">{p.body}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="font-mono uppercase tracking-tight text-xl">Where the money goes</h2>
            <p className="text-text-primary">
              Hosting, the database, and the email reminders. Stockfish runs in your own browser, so your
              games never cost us a server.
            </p>
            <p className="text-sm text-text-primary">
              Payments are handled by Stripe for EH Solutions LLC. See the{' '}
              <Link to="/terms#supporter" className="underline">
                terms
              </Link>{' '}
              for cancellation and refunds.
            </p>
          </section>
        </div>
      </main>
      <LandingFooter />
    </div>
  );
}
