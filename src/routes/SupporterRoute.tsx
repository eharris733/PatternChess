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
import { isCheckoutPlan } from '../lib/supporterPricing';
import { FOUNDER_SEATS, LIFETIME_CAP, LIFETIME_PRICE_USD } from '../lib/baronOffers';
import { useBaronOffers } from '../hooks/useBaronOffers';
import { BaronShowcase, FounderOffer } from '../components/supporter/BaronShowcase';
import { BaronCompare } from '../components/supporter/SupporterUnlockHost';
import { formatUsd } from '../lib/regionalPricing';
import { track } from '../lib/analytics';
import { usePlanChoice, useSupporterPricing } from '../hooks/useSupporterPricing';
import { SupporterPlanChoice } from '../components/supporter/SupporterPlanChoice';

const PERKS: { title: string; body: string }[] = [
  { title: 'Unlimited training', body: 'No daily limit on positions, opening reviews or endgames, and a daily goal past 20 blunders.' },
  { title: 'Double gold', body: 'Every coin you earn counts twice, so your knight climbs the journey twice as fast.' },
  { title: 'Crown squares', body: 'The journey squares only Barons can claim, with gear no one else can wear: Crown Helm, Cloak of Flame, Blade of the Board.' },
  { title: 'Every course lesson', body: 'Day 3 onward of every course, every new course as it launches, and the article at each milestone.' },
  { title: 'The Baron look', body: 'A gold coin by your name, a gold frame on your avatar and a gold row on every leaderboard.' },
  { title: 'Web and app', body: 'One barony on patternchess.com and in the iPhone app, with its higher limits.' },
];

const FAQ: { q: string; a: string }[] = [
  {
    q: 'What is a Baron?',
    a: 'A Baron is a PatternChess member who pays to train without limits. Your rank (Peasant to Blade of the Board) is earned by training and stays yours either way; Baron is the coin and gold frame on top of it.',
  },
  {
    q: 'What happens if I cancel?',
    a: 'Nothing is deleted. You keep your gold, gear, rank and every position you trained, and your daily plan goes back to the free limits at the end of the month you paid for.',
  },
  {
    q: 'I already pay for Chess.com or Lichess Patron.',
    a: 'Keep it: PatternChess trains the blunders from those games. Chess.com and Lichess are where you play; this is where your mistakes from there become drills that come back until you stop making them.',
  },
  {
    q: 'What are the founder call and diagnosis?',
    a: `The first ${FOUNDER_SEATS} Barons get a video call with a founder about their chess and a written diagnosis of their own games: the patterns behind their losses and what to train first. We email you to book it within 2 days of joining.`,
  },
  {
    q: 'What is Lifetime Baron?',
    a: `One payment of $${LIFETIME_PRICE_USD}, and you're a Baron for as long as PatternChess runs, with every future course. Only ${LIFETIME_CAP} will ever be sold, and while founder seats last, Lifetime Barons get one.`,
  },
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
  // `checkout=1` (older links) means the default plan; `checkout=monthly|annual|lifetime` names one.
  const resumeParam = params.get('checkout');
  const resumeCheckout = resumeParam === '1' || isCheckoutPlan(resumeParam);
  const [plan, setPlan] = usePlanChoice(isCheckoutPlan(resumeParam) ? resumeParam : null);
  const { lifetimeLeft } = useBaronOffers();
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

  return (
    <div className="min-h-screen bg-bg text-text-primary font-sans flex flex-col">
      <LandingTopBar />
      <main id="main" className="flex-1 scroll-mt-20">
        <div className="max-w-3xl mx-auto px-6 py-12 flex flex-col gap-10">
          <header className="flex flex-col gap-3">
            <span className="font-mono uppercase text-xs tracking-tight text-gold-dark flex items-center gap-1.5">
              <CoinIcon className="h-4 w-4" /> Become a Baron
            </span>
            <h1 className="text-3xl font-bold tracking-tight">Train without limits. Wear the coin.</h1>
            <p className="text-lg text-text-primary leading-relaxed">
              Your daily plan on PatternChess stays free for everyone. Barons train as much as they want, earn
              double gold, claim the crown squares on the journey and open every course lesson. $
              {formatUsd(pricing.monthly.perMonth)} a month, ${formatUsd(pricing.annual.perMonth)} a month billed
              annually, or ${formatUsd(LIFETIME_PRICE_USD)} once for life.
            </p>
            {elo > 0 && (
              <p className="text-text-primary">
                PatternChess players have gained +{elo.toLocaleString()} Elo between them so far.
              </p>
            )}
          </header>

          <BaronShowcase size="lg" />
          <FounderOffer />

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
                {status?.founderSeat && (
                  <p className="text-sm text-text-primary" data-testid="supporter-founder-seat">
                    Baron #{status.founderSeat.seat} of the first {FOUNDER_SEATS}.{' '}
                    {status.founderSeat.callDone && status.founderSeat.diagnosisSent
                      ? 'Your founder call and diagnosis are done.'
                      : "We'll email you to book your founder call and your games diagnosis."}
                  </p>
                )}
                <p className="text-sm text-text-primary">
                  {status?.lifetime
                    ? "You're a Lifetime Baron: nothing to renew, ever."
                    : status?.cancelAtPeriodEnd && status.currentPeriodEnd
                    ? `Your barony ends on ${status.currentPeriodEnd.toLocaleDateString()}. You keep the Founding Baron flair after that.`
                    : 'Pick your Baron flair from your profile.'}
                </p>
                <div className="flex flex-wrap gap-3">
                  <Link to="/profile" className="btn-outline">
                    Choose flair
                  </Link>
                  {!status?.lifetime && status?.subscribed && (
                    <button type="button" className="btn-ghost" disabled={pending != null} onClick={manage}>
                      {pending === 'portal' ? 'Opening…' : 'Manage subscription'}
                    </button>
                  )}
                </div>
              </>
            ) : session ? (
              <>
                <SupporterPlanChoice value={plan} onChange={setPlan} lifetime className="max-w-md" />
                <div>
                  <button
                    type="button"
                    className={CTA}
                    disabled={pending != null}
                    onClick={() => checkout(plan)}
                    data-testid="supporter-checkout"
                  >
                    {pending === 'checkout' ? 'Opening checkout…' : plan === 'lifetime' ? 'Become a Lifetime Baron' : 'Become a Baron'}
                  </button>
                </div>
                <p className="text-sm text-text-primary">
                  {plan === 'lifetime'
                    ? `One payment. ${lifetimeLeft} of ${LIFETIME_CAP} Lifetime places left.`
                    : 'Cancel any time. You keep your gold, gear and rank, and your daily training stays free either way.'}
                </p>
              </>
            ) : (
              <>
                <SupporterPlanChoice value={plan} onChange={setPlan} lifetime className="max-w-md" />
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

          <section className="flex flex-col gap-3">
            <h2 className="font-mono uppercase tracking-tight text-xl">Free or Baron</h2>
            <div className="border-2 border-text-primary bg-surface p-4">
              <BaronCompare />
            </div>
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

          <section className="flex flex-col gap-3" data-testid="supporter-faq">
            <h2 className="font-mono uppercase tracking-tight text-xl">Questions</h2>
            <dl className="flex flex-col gap-3">
              {FAQ.map((f) => (
                <div key={f.q} className="border-2 border-text-primary bg-surface p-4 flex flex-col gap-1">
                  <dt className="font-semibold">{f.q}</dt>
                  <dd className="text-sm text-text-primary">{f.a}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="font-mono uppercase tracking-tight text-xl">Where the money goes</h2>
            <p className="text-text-primary">
              Hosting, the database, new courses, and ads to bring more players in. Stockfish runs in your own
              browser, so your games never cost us a server.
            </p>
            <p className="text-sm text-text-primary">
              Payments are handled by Stripe for EH Solutions LLC. See the{' '}
              <Link to="/terms#supporter" className="underline">
                terms
              </Link>{' '}
              for cancellation and Lifetime Baron.
            </p>
          </section>
        </div>
      </main>
      <LandingFooter />
    </div>
  );
}
