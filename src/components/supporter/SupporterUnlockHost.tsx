import { useEffect, useMemo, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useSupporterUnlockStore, type DailyLimitInfo, type SupporterUnlockRequest } from '../../state/supporterUnlockStore';
import { useSupporterCheckout } from '../../hooks/useSupporterCheckout';
import { useCountdown } from '../../hooks/useCountdown';
import { formatCountdown } from '../../lib/dailyLimit';
import { SupporterPlanChoice } from './SupporterPlanChoice';
import { BaronNameRow, BaronPortrait, FounderOffer } from './BaronShowcase';
import { useMyLook } from '../../hooks/useMyLook';
import { BaronCompare } from './BaronCompare';
import { CoinIcon } from '../icons/CoinIcon';
import { LockIcon } from '../icons/LockIcon';
import { CloseIcon } from '../icons/CloseIcon';
import { ItemIcon } from '../journey/pixels';
import { useJourneyWords } from '../journey/labels';
import { RARITY_COLOR } from '../../lib/armoryArt';
import { itemById, shownItemIds } from '../../lib/equipment';
import { useAuth } from '../../auth/useAuth';
import { supabaseService } from '../../services/supabaseService';
import { JOURNEY_KEY } from '../../hooks/useJourney';
import { useT } from '../../i18n/useT';
import { OtherWaysToUnlock } from './OtherWaysToUnlock';
import { track } from '../../lib/analytics';
import { sessionTotals, useGoldStore } from '../../state/goldStore';
import { BARON_MULTIPLIER } from '../../lib/gold';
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
 * The daily-limit context: for positions the player's backlog (positions
 * from their games never trained, `srBucket` 'new') and how long the free
 * plan takes to reach them, otherwise what today's free share was; then the
 * live countdown to the reset.
 */
function useBacklog(limit: DailyLimitInfo): { backlog: number; showBacklog: boolean } {
  // Opening drills have their own daily limit, so the backlog is every other kind.
  const backlog = useCycleDistribution().data?.newPositions ?? 0;
  return { backlog, showBacklog: limit.kind === 'positions' && backlog > 0 };
}

/** The sheet's heading on a daily limit: the backlog ("45 blunders still waiting") or which limit was reached. */
function DailyLimitTitle({ limit }: { limit: DailyLimitInfo }) {
  const t = useT();
  const { backlog, showBacklog } = useBacklog(limit);
  return <>{showBacklog ? t('limit.backlog.title', { count: backlog }) : t(LIMIT_TITLE[limit.kind])}</>;
}

function DailyLimitContext({ limit }: { limit: DailyLimitInfo }) {
  const t = useT();
  const left = useCountdown(limit.resetsAt);
  const { backlog, showBacklog } = useBacklog(limit);
  const days = Math.ceil(backlog / Math.max(1, limit.limit));
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm text-text-primary" data-testid="daily-limit-body">
        {showBacklog ? t('limit.backlog.body', { count: backlog }) : t(LIMIT_BODY[limit.kind], { count: limit.limit })}
      </p>
      {showBacklog && days >= 2 && (
        <p className="text-sm text-text-primary" data-testid="daily-limit-pace">
          {t('limit.backlog.pace', { limit: limit.limit, days })}
        </p>
      )}
      <div className="flex h-10 items-center justify-between gap-3 border-2 border-text-primary/20 bg-surface-3 px-3">
        <span className="label">{t('limit.unlocksInLabel')}</span>
        <span className="font-mono text-lg font-semibold tabular-nums text-text-primary" data-testid="daily-limit-timer">
          {formatCountdown(left)}
        </span>
      </div>
    </div>
  );
}

/** What was tapped: an armory item in its rarity frame with its perk, or any other locked thing with its hint. */
function ItemContext({ request }: { request: SupporterUnlockRequest }) {
  const t = useT();
  const { itemPerk } = useJourneyWords();
  const item = request.itemId ? itemById(request.itemId) : undefined;
  return (
    <div className="flex items-center gap-3" data-testid="supporter-unlock-context">
      <div
        className="flex h-[52px] w-[52px] shrink-0 items-center justify-center border-[3px] bg-surface p-1"
        style={{ borderColor: item ? RARITY_COLOR[item.rarity] : 'rgb(var(--gold-dark))' }}
      >
        {item ? <ItemIcon itemId={item.id} className="h-full w-full" /> : <LockIcon className="h-6 w-6" />}
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate font-bold text-text-primary" data-testid="supporter-unlock-item">
          {item?.name ?? request.item}
        </span>
        {item ? (
          <span className="truncate font-mono text-xs text-text-primary">{t('baronSheet.gear', { perk: itemPerk(item) })}</span>
        ) : (
          request.earnHint && <span className="text-sm text-text-primary">{request.earnHint}</span>
        )}
      </div>
    </div>
  );
}

/**
 * The gear the player's knight wears in the sheet: their own shown gear, with
 * the tapped armory item swapped into its slot (from the journey state, read
 * only for an armory item). Undefined = the portrait's own default (theirs).
 */
function useSheetLoadout(itemId: string | null | undefined): readonly string[] | undefined {
  const { user } = useAuth();
  const item = itemId ? itemById(itemId) : undefined;
  const q = useQuery({
    queryKey: [...JOURNEY_KEY, user?.id],
    queryFn: () => supabaseService.getJourneyState(),
    enabled: !!user && !!item,
    staleTime: 30_000,
  });
  return useMemo(() => {
    if (!item) return undefined;
    const worn = q.data ? shownItemIds(q.data.items, q.data.hiddenSlots) : [];
    return [...worn.filter((id) => itemById(id)?.slot !== item.slot), item.id];
  }, [item, q.data]);
}

/** "You, in the Crown Helm": the player's knight in the Baron frame and their gold name row. */
function SheetKnight({ request }: { request: SupporterUnlockRequest }) {
  const t = useT();
  const item = request.itemId ? itemById(request.itemId) : undefined;
  const itemLoadout = useSheetLoadout(request.itemId);
  const look = useMyLook();
  // A face option shows bare-headed: a helm would hide the hair it previews.
  const equipped = request.face ? (itemLoadout ?? look.data ?? []).filter((id) => itemById(id)?.slot !== 'helm') : itemLoadout;
  return (
    <div className="flex items-center gap-3" data-testid="baron-showcase">
      {/* Smaller on phones, so the name row beside it has room (audit 4.14: it read "au…"). */}
      <BaronPortrait equipped={equipped} face={request.face} className="h-24 w-24 shrink-0 sm:h-[132px] sm:w-[132px]" title={t('baron.knight')} />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="truncate text-sm font-semibold text-text-primary">
          {item
            ? t('baronSheet.youIn', { item: item.name })
            : request.face || request.flair
              ? t('baronSheet.youWith', { item: request.item })
              : t('baron.title')}
        </span>
        <BaronNameRow className="h-10" tag={false} flair={request.flair} />
        <span className="truncate font-mono text-xs text-text-primary">{t('baronSheet.frameRow')}</span>
      </div>
    </div>
  );
}

/**
 * What this session would have paid a Baron (audit 4.10): the player's own
 * number, which says more than "double gold". Nothing before any gold is earned.
 */
function SessionAsBaron() {
  const t = useT();
  const session = useGoldStore((s) => s.session);
  const baron = useGoldStore((s) => s.baron);
  const total = useMemo(() => sessionTotals(session).total, [session]);
  if (baron || !(total > 0)) return null;
  return (
    <p className="flex items-center gap-2 border-2 border-gold-dark bg-gold-light/20 px-3 py-2 text-sm font-semibold text-text-primary" data-testid="sheet-session-baron">
      <CoinIcon className="h-5 w-5 shrink-0" />
      <span>{t('baronSheet.sessionAsBaron', { gold: String(total), baron: String(total * BARON_MULTIPLIER) })}</span>
    </p>
  );
}

/**
 * The one "Unlock as a Baron" sheet (2026-12-29 round 2, one step): what was
 * tapped (an armory item in its rarity frame, any other locked thing, or the
 * daily limit with its countdown), the player's knight wearing it as a Baron,
 * Free vs Baron, the three plans, the founder offer and checkout. "Keep
 * playing free" closes it (from a daily limit it goes to the bots, which have
 * no limit). Stripe returns to this page.
 */
export function SupporterUnlockHost() {
  const request = useSupporterUnlockStore((s) => s.request);
  const close = useSupporterUnlockStore((s) => s.close);
  const { checkout, pending, error } = useSupporterCheckout();
  const [plan, setPlan] = usePlanChoice();
  const { band, ready: bandReady } = useSupporterPricing();
  const navigate = useNavigate();
  const t = useT();

  // One event per opening, once the band is the server's.
  const logged = useRef<object | null>(null);
  useEffect(() => {
    if (!request || !bandReady || logged.current === request) return;
    logged.current = request;
    if (request.limit) track('daily_cap_hit', { kind: request.limit.kind, source: 'sheet', band });
    else track('paywall_viewed', { surface: 'unlock_sheet', band });
  }, [request, bandReady, band]);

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

  // Never a modal on a modal (audit 4.12): while the sheet is up, the dialog it
  // was opened from (flair, face, plan) hides, and comes back when it closes.
  useEffect(() => {
    if (!request) return;
    document.body.dataset.baronSheet = '1';
    return () => {
      delete document.body.dataset.baronSheet;
    };
  }, [request]);

  if (!request) return null;
  const limit = request.limit ?? null;
  const title = limit ? t(LIMIT_TITLE[limit.kind]) : t('supporterUnlock.title');
  const keepFree = () => {
    if (limit) {
      // Bots have no daily limit: keep playing there.
      track('keep_playing_clicked', { what: 'bot', source: 'sheet' });
      close();
      navigate('/play');
    } else close();
  };
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-text-primary/40 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid={limit ? 'daily-limit' : 'supporter-unlock'}
      data-baron-sheet-root=""
      onClick={close}
    >
      <div
        // Phones: one column that may scroll. From lg: two columns (who you'd be
        // on the left, the plans and checkout on the right) that fit 1280×720.
        className="relative flex max-h-full w-full max-w-[390px] flex-col gap-3 overflow-y-auto overscroll-contain border-2 border-text-primary bg-bg px-4 pb-4 pt-2.5 shadow-card lg:max-w-[880px] lg:gap-2 lg:px-5 lg:pb-5 lg:pt-3 [&>*]:shrink-0"
        onClick={(e) => e.stopPropagation()}
        data-testid="supporter-unlock-sheet"
      >
        <span aria-hidden className="h-[5px] w-12 self-center bg-text-primary/35 sm:hidden" />
        <div className="flex min-h-11 items-center justify-between gap-2">
          <h2 className="heading-md flex min-w-0 items-center gap-2">
            {limit ? <LockIcon className="h-5 w-5 shrink-0" /> : <CoinIcon className="h-[22px] w-[22px] shrink-0" />}
            <span className={limit ? 'min-w-0' : 'truncate'}>{limit ? <DailyLimitTitle limit={limit} /> : title}</span>
          </h2>
          <button
            type="button"
            aria-label={t('common.close')}
            className="flex h-11 w-11 shrink-0 items-center justify-center text-text-primary"
            onClick={close}
          >
            <CloseIcon className="h-[22px] w-[22px]" />
          </button>
        </div>
        <div className="flex flex-col gap-3 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6">
          <div className="flex flex-col gap-3">
            {limit ? <DailyLimitContext limit={limit} /> : <ItemContext request={request} />}
            <SheetKnight request={request} />
            <SessionAsBaron />
            <BaronCompare variant="short" />
          </div>
          <div className="flex flex-col gap-3">
            <SupporterPlanChoice value={plan} onChange={setPlan} variant="short" />
            <FounderOffer variant="short" />
            <button
              type="button"
              className="h-[52px] w-full border-2 border-text-primary bg-gold-dark font-mono text-[15px] font-bold uppercase tracking-[0.06em] text-white shadow-card transition-all hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-card-hover disabled:opacity-60"
              disabled={pending != null}
              onClick={() => checkout(plan, limit ? 'daily_limit' : 'unlock_sheet')}
              data-testid="supporter-unlock-checkout"
            >
              {pending === 'checkout' ? t('supporterUnlock.opening') : plan === 'lifetime' ? t('baron.plans.ctaLifetime') : t('baron.plans.cta')}
            </button>
            {error && <p className="text-sm text-incorrect">{error}</p>}
            <button
              type="button"
              className="-my-1 min-h-9 self-center text-sm font-semibold text-gold-dark underline underline-offset-2 hover:text-text-primary"
              onClick={keepFree}
              data-testid={limit ? 'keep-playing-bot' : 'supporter-unlock-dismiss'}
            >
              {t('baronSheet.keepFree')}
            </button>
            {/* The full page is where payers decided (audit 4.7: 2 of 3 recent payers came from /supporter). */}
            <Link
              to="/supporter"
              className="-my-1 min-h-9 self-center text-sm font-semibold text-text-primary underline underline-offset-2 hover:text-gold-dark"
              onClick={() => {
                track('supporter_page_opened', { source: limit ? 'daily_limit' : 'unlock_sheet' });
                close();
              }}
              data-testid="supporter-unlock-see-all"
            >
              {t('baronSheet.seeAll')}
            </Link>
            <OtherWaysToUnlock />
          </div>
        </div>
      </div>
    </div>
  );
}
