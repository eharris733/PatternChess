import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import '../styles/journey.css';
import { useJourney } from '../hooks/useJourney';
import { useAuth } from '../auth/useAuth';
import { JumpConfirm, jumpConfirmOff } from '../components/journey/JumpConfirm';
import { supabaseService, type JourneyState } from '../services/supabaseService';
import { ApiError } from '../lib/api';
import { track } from '../lib/analytics';
import { JOURNEY_MAPS, JOURNEY_MAP_NAME, cheapestJump, jumpOptions, mapById, type JumpOption, type Prize } from '../lib/journey';
import { itemById, levelsOf, shownItemIds, type Slot } from '../lib/equipment';
import { RARITY_COLOR } from '../lib/armoryArt';
import { GOLD_RATES, formatMultiplier } from '../lib/gold';
import { DEFAULT_DAILY_GOALS } from '../lib/dailyGoal';
import { awardGold, useGoldStore } from '../state/goldStore';
import { openSupporterUnlock } from '../state/supporterUnlockStore';
import { playSound } from '../lib/sounds';
import { JourneyBoard, type JourneyBoardHandle } from '../components/journey/JourneyBoard';
import { ItemIcon, PrizeIcon, StartFlag } from '../components/journey/pixels';
import { CrownSheet, PrizeReveal, type RevealAction } from '../components/journey/PrizeDialog';
import { JourneyTour, type TourStep } from '../components/journey/JourneyTour';
import { ArmoryPanel } from '../components/journey/ArmoryPanel';
import { EstatesPanel } from '../components/journey/EstatesPanel';
import { JourneyHud, JOURNEY_VIEWS, type JourneyView } from '../components/journey/JourneyHud';
import { useLiveMultiplier } from '../components/gold/GoldMultiplierChip';
import { PixelFlameIcon } from '../components/icons/PixelFlameIcon';
import { CoinIcon } from '../components/icons/CoinIcon';
import { LockIcon } from '../components/icons/LockIcon';
import { usePricedJourneyWords } from '../components/journey/labels';
import { coinBurst, flash, nudge } from '../components/journey/fx';
import type { MessageKey } from '../i18n/i18n';

/**
 * The knight's journey (2026-12-29, Baron phase 3): spend the gold you earn
 * training to jump your knight across maps, a knight's move at a time; each
 * square holds gear, an estate that pays rent, gold, a streak freeze or a
 * blacksmith's hammer, and crown squares open for Barons. Rules in
 * src/lib/journey.ts, enforced again by functions/_shared/rpc/journey.ts.
 */
/** The first-visit tour's length (copy tour.1…tour.6). */
const TOUR_STEPS = 6;

/**
 * Where the tour's arrow points on the jump step: a free square, the lowest
 * rank first (then the rightmost), so it stays clear of the bubble above.
 */
function tourPointSquare(options: readonly JumpOption[]): string | null {
  const free = options.filter((o) => o.cost === 0 && o.kind !== 'travel');
  free.sort((a, z) => Number(a.sq[1]) - Number(z.sq[1]) || z.sq.charCodeAt(0) - a.sq.charCodeAt(0));
  return free[0]?.sq ?? null;
}

export default function JourneyRoute() {
  const { t, prizeLabel, prizeSub } = usePricedJourneyWords();
  const [params, setParams] = useSearchParams();
  const tab: JourneyView = JOURNEY_VIEWS.find((v) => v === params.get('tab')) ?? 'map';
  const { profile, user } = useAuth();
  const live = useLiveMultiplier();
  const q = useJourney();
  const { apply } = q;
  const s = q.data;
  const spend = useGoldStore((st) => st.spend);
  const [viewMap, setViewMap] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ prize: Prize; mapId: string } | null>(null);
  const [crown, setCrown] = useState<{ prize: Prize; mapId: string } | null>(null);
  const [ask, setAsk] = useState<JumpOption | null>(null);
  const [tour, setTour] = useState<number | null>(null);
  const boardRef = useRef<JourneyBoardHandle>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const armoryTabRef = useRef<HTMLButtonElement>(null);
  const trainRef = useRef<HTMLAnchorElement>(null);
  // A treasure the server already paid, held back from the counter until "Collect" flies it in.
  const heldBack = useRef(0);
  // Leaving before the reveal: the treasure still flies in, so the counter never stays short.
  useEffect(
    () => () => {
      if (!heldBack.current) return;
      useGoldStore.setState({ held: 0 });
      awardGold('treasure', heldBack.current);
      heldBack.current = 0;
    },
    [],
  );

  // Rent is collected after training (the session's end and the plan card) or by hand on the Estates view.

  // First visit: the tour, once (journey_state.intro_at). It resumes where it
  // stopped after a reload (audit 4.4): the step is kept per account, and once
  // the first jump is made it picks up after the jump.
  const tourStarted = useRef(false);
  const tourKey = user?.id ? `pc:journey-tour:${user.id}` : null;
  useEffect(() => {
    if (!s || tourStarted.current || tab !== 'map') return;
    tourStarted.current = true;
    if (s.introAt) return;
    const saved = Number(tourKey ? localStorage.getItem(tourKey) : NaN);
    const start = s.firstJump ? (Number.isInteger(saved) && saved >= 0 && saved <= 2 ? saved : 0) : Number.isInteger(saved) && saved >= 3 ? saved : 3;
    if (start >= TOUR_STEPS) return;
    setTour(start);
    track('journey_intro_step', { step: start + 1, resumed: start > 0 || undefined });
  }, [s, tab, tourKey]);
  useEffect(() => {
    if (!tourKey) return;
    try {
      if (tour == null) return;
      localStorage.setItem(tourKey, String(tour));
    } catch {
      /* private mode */
    }
  }, [tour, tourKey]);

  // The "open the armory" step moves on when the player opens it.
  useEffect(() => {
    if (tour === 3 && tab === 'armory') {
      setTour(4);
      track('journey_intro_step', { step: 5 });
    }
  }, [tour, tab]);

  const mapId = viewMap ?? s?.currentMap ?? 'hamlet';
  const map = mapById(mapId)!;
  const mapState = s?.maps.find((m) => m.id === mapId);
  const worn = useMemo(() => (s?.items ?? []).filter((i) => i.equipped).map((i) => i.id), [s?.items]);
  // What the knight's picture shows: worn gear minus the slots hidden in the armory.
  const shown = useMemo(() => shownItemIds(s?.items ?? [], s?.hiddenSlots ?? []), [s?.items, s?.hiddenSlots]);
  const options = useMemo<JumpOption[]>(() => {
    if (!s || !mapState) return [];
    return jumpOptions(map, mapState, { gold: s.gold, baron: s.baron, discountPct: s.perks?.jumps ?? 0, firstJump: s.firstJump });
  }, [s, mapState, map]);

  // The tour is over for good: on the server, and here so a failed write never reopens it.
  const doneTour = useCallback(() => {
    void supabaseService.markJourneyIntroDone().catch(() => {});
    try {
      if (tourKey) localStorage.setItem(tourKey, String(TOUR_STEPS));
    } catch {
      /* private mode */
    }
  }, [tourKey]);
  const finishTour = useCallback(
    (skipped: boolean) => {
      if (tour != null) track('journey_intro_step', { step: tour + 1, skipped });
      setTour(null);
      doneTour();
    },
    [tour, doneTour],
  );
  const nextTour = useCallback(() => {
    setTour((i) => {
      if (i == null) return null;
      const n = i + 1;
      if (n >= TOUR_STEPS) {
        doneTour();
        track('journey_intro_step', { step: TOUR_STEPS, done: true });
        return null;
      }
      // From the armory step back to the map, where Train is.
      if (i === 4) setParams({}, { replace: true });
      track('journey_intro_step', { step: n + 1 });
      return n;
    });
  }, [doneTour]);

  const fail = (e: unknown) => {
    setError(e instanceof ApiError && e.code === 'short' ? t('armory.short') : t('journey.error'));
    void q.refetch();
  };

  // A board tap on a square that costs gold selects it: its row's Jump button
  // spends the gold (2026-12-30 audit: one tap spent 420 of 671). Free jumps,
  // travel, crown and short squares act at once, like before.
  const pickOnBoard = (o: JumpOption) => {
    if (o.kind !== 'go' || o.cost === 0) return void doJump(o);
    // Until "Don't ask again", a tap on a paid square asks right there (walkthrough P6).
    if (!jumpConfirmOff(user?.id)) return void setAsk(o);
    setHot(o.sq);
    const btn = document.querySelector<HTMLButtonElement>(`[data-testid="jump-btn-${o.sq}"]`);
    btn?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    btn?.focus({ preventScroll: true });
  };

  // A paid jump asks once first (walkthrough P6): the Jump buttons come here.
  const requestJump = (o: JumpOption) => {
    if (o.kind === 'go' && o.cost > 0 && !jumpConfirmOff(user?.id)) return void setAsk(o);
    void doJump(o);
  };

  const doJump = async (o: JumpOption) => {
    if (!s || busy) return;
    if (o.kind === 'locked') {
      track('crown_square_viewed', { map: mapId, square: o.sq });
      setCrown({ prize: o.square.prize, mapId });
      return;
    }
    if (o.kind === 'short') {
      nudge(trainRef.current);
      trainRef.current?.focus();
      return;
    }
    if (o.kind === 'closed') return;
    setBusy(true);
    setError(null);
    setHot(null);
    try {
      const res = await supabaseService.journeyJump(mapId, o.sq);
      if (!res.travel) spend(res.cost);
      await boardRef.current?.playJump(o.sq);
      playSound('coin', { step: 0 });
      const treasure = res.prize?.type === 'gold' ? res.prize.amount : 0;
      heldBack.current = treasure;
      // Every read from here holds the treasure; keep it off the chip until its coin flies.
      useGoldStore.setState({ held: treasure });
      apply(res);
      if (!res.travel && res.prize) {
        track('square_claimed', { map: mapId, square: o.sq, prize: res.prize.type, cost: res.cost, crown: o.square.crown });
        setReveal({ prize: res.prize, mapId });
      }
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const onReveal = async (a: RevealAction, button: HTMLElement | null) => {
    const r = reveal;
    setReveal(null);
    if (!r || !s) return;
    const p = r.prize;
    if (a === 'equip' && p.type === 'item') {
      try {
        const next = await supabaseService.equipItem(p.id);
        apply(next);
        const it = itemById(p.id);
        track('item_equipped', { item: p.id, slot: it?.slot, rarity: it?.rarity, from: 'reveal' });
        flash(boardRef.current?.token() ?? null);
      } catch (e) {
        fail(e);
      }
    }
    if (heldBack.current) {
      if (a === 'collect' && p.type === 'gold') coinBurst(button, 12);
      // The coin now carries it (an included pop), so the hold ends with the award.
      useGoldStore.setState({ held: 0 });
      awardGold('treasure', heldBack.current);
      heldBack.current = 0;
    }
    if (a === 'collect' && p.type !== 'gold') playSound('coinBig', { step: 0 });
    if (a === 'gate') {
      const i = JOURNEY_MAPS.findIndex((m) => m.id === r.mapId);
      const next = JOURNEY_MAPS[i + 1];
      if (next) setViewMap(next.id);
    }
    if (tour === 2) {
      // Gear goes to the armory steps; a purse or an estate straight to Train.
      const n = p.type === 'item' ? 3 : 5;
      setTour(n);
      track('journey_intro_step', { step: n + 1 });
    }
  };

  const onEquip = async (itemId: string) => {
    setBusy(true);
    try {
      apply(await supabaseService.equipItem(itemId));
      const it = itemById(itemId);
      track('item_equipped', { item: itemId, slot: it?.slot, rarity: it?.rarity, from: 'armory' });
      flash(document.querySelector('[data-armory-portrait]'));
      playSound('coin', { step: 2 });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const onUnequip = async (slot: Slot) => {
    setBusy(true);
    try {
      apply(await supabaseService.unequipSlot(slot));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const onHide = async (slot: Slot, hidden: boolean) => {
    setBusy(true);
    try {
      apply(await supabaseService.setSlotHidden(slot, hidden));
      track('item_hidden', { slot, hidden });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const onUpgrade = async (itemId: string, hammer: boolean, el: HTMLElement | null) => {
    if (!s) return;
    setBusy(true);
    setError(null);
    try {
      const before = s.gold;
      const next = await supabaseService.upgradeItem(itemId, hammer);
      if (!hammer) spend(before - next.gold);
      apply(next);
      const lv = next.items.find((i) => i.id === itemId)?.level;
      track('item_upgraded', { item: itemId, level: lv, hammer });
      playSound('coinBig', { step: 0 });
      flash(el?.closest('[data-testid="armory-detail"]') ?? null);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  // After the first jump the tour takes the player to the armory to wear the
  // prize, then to Train (walkthrough F13).
  const tourSteps: TourStep[] = [
    { target: () => [boardRef.current?.token() ?? null], placeBy: () => [boardRef.current?.element() ?? null] },
    { target: () => [boardRef.current?.element() ?? null] },
    { target: () => [boardRef.current?.element() ?? null, listRef.current], wait: true },
    { target: () => [armoryTabRef.current], wait: true },
    {
      target: () => [
        document.querySelector<HTMLElement>('[data-testid="armory-equip-nudge"]') ?? document.querySelector<HTMLElement>('[data-armory-portrait]'),
      ],
    },
    { target: () => [trainRef.current] },
  ];

  const setView = (v: JourneyView) => setParams(v === 'map' ? {} : { tab: v }, { replace: true });

  if (q.isLoading || !s || !mapState) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <h1 className="sr-only">{t('journey.title')}</h1>
        <div className="h-[4.5rem] animate-pulse border-2 border-text-primary/20 bg-surface" />
        <div className="h-96 animate-pulse border-2 border-text-primary/20 bg-surface" />
      </div>
    );
  }

  const next = cheapestJump(options);
  const prizeOptions = options.filter((o) => o.kind !== 'travel');
  const estateCount = s.maps.reduce((n, m) => n + m.claimed.filter((sq) => mapById(m.id)?.squares[sq]?.prize.type === 'estate').length, 0);
  const goal = (profile?.dailyGoals ?? DEFAULT_DAILY_GOALS).positionsPerDay;
  // What a solved position pays (gear on positions + the streak, a Baron's double); the combo comes on top as you train.
  const mult = live.positionRate;
  const estimate = Math.max(5, Math.round((goal * GOLD_RATES.position * live.positionRate) / 5) * 5);
  const nextLine = s.firstJump ? t('journey.firstJump') : next && next.kind === 'short' ? t('journey.nextJump', { count: next.cost - s.gold }) : next ? t('journey.nextJumpReady') : null;

  return (
    <div className="jr-fit flex flex-col gap-4" data-testid="journey">
      <h1 className="sr-only">{t('journey.title')}</h1>
      <JourneyHud ref={armoryTabRef} view={tab} onView={setView} estates={estateCount} />

      {error && (
        <p className="border-2 border-incorrect bg-incorrect/10 p-2 text-sm text-text-primary" role="alert">
          {error}
        </p>
      )}

      {tab === 'armory' ? (
        <ArmoryPanel state={s} busy={busy} onEquip={onEquip} onUnequip={onUnequip} onUpgrade={onUpgrade} onHide={onHide} />
      ) : tab === 'estates' ? (
        <EstatesPanel state={s} onMap={() => setView('map')} />
      ) : (
        <div className="jr-map flex flex-col gap-5 lg:flex-row lg:items-start lg:gap-6" data-testid="journey-map">
          <div className="jr-mapboard mx-auto w-full max-w-[36rem] shrink-0 lg:mx-0 lg:max-w-none">
            <JourneyBoard
              ref={boardRef}
              map={map}
              at={mapState.at}
              claimed={mapState.claimed}
              options={options}
              equipped={shown}
              levels={levelsOf(s.items)}
              hot={hot}
              onHot={setHot}
              onPick={pickOnBoard}
              onCrown={(sq) => {
                track('crown_square_viewed', { map: mapId, square: sq, reach: 'far' });
                setCrown({ prize: map.squares[sq].prize, mapId });
              }}
              locked={busy || (tour != null && tour < 2)}
              hidePaths={tour === 0}
              pointAt={tour === 2 ? tourPointSquare(options) : null}
            />
          </div>

          <aside className="relative min-w-0 lg:flex-1 lg:self-stretch" data-testid="journey-panel">
            <div className="flex flex-col gap-3 lg:absolute lg:inset-0">
              <div className="grid shrink-0 grid-cols-4 border-2 border-text-primary" role="tablist" aria-label={t('journey.maps')}>
                {s.maps.map((m, i) => (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={m.id === mapId}
                    className={clsx(
                      'inline-flex h-10 min-w-0 items-center justify-center gap-1 whitespace-nowrap px-1 font-mono text-xs font-bold uppercase',
                      i > 0 && 'border-l-2 border-text-primary',
                      m.id === mapId ? 'bg-text-primary text-bg' : 'bg-surface text-text-primary hover:bg-accent/10',
                      !m.open && m.id !== mapId && 'opacity-60',
                    )}
                    onClick={() => setViewMap(m.id)}
                    data-testid={`journey-map-${m.id}`}
                    data-open={m.open ? 'true' : 'false'}
                  >
                    {!m.open && <LockIcon className="h-3 w-3 shrink-0" title={t('journey.mapLocked')} />}
                    <span className="truncate">{t.label('journeyMap', m.id, JOURNEY_MAP_NAME[m.id] ?? m.id)}</span>
                  </button>
                ))}
              </div>

              <div className="flex shrink-0 flex-col gap-0.5">
                <h2 className="heading-md truncate">
                  {prizeOptions.length > 0 ? t('journey.reach', { count: prizeOptions.length }) : t('journey.reachNone')}
                </h2>
                {nextLine && (
                  <span className="truncate text-sm text-text-primary" data-testid="journey-next-jump">
                    {nextLine}
                  </span>
                )}
              </div>

              <ul ref={listRef} className="flex shrink-0 flex-col gap-2 lg:min-h-0 lg:shrink lg:overflow-y-auto" data-testid="journey-jumps">
                {options.map((o) => {
                  const travel = o.kind === 'travel';
                  const p = travel ? (o.sq === map.start ? null : o.square.prize) : o.square.prize;
                  const it = p?.type === 'item' ? itemById(p.id) : null;
                  const frame = it ? RARITY_COLOR[it.rarity] : p?.type === 'estate' ? '#7A5A2E' : '#1C1612';
                  return (
                    <li
                      key={o.sq}
                      className={clsx(
                        'flex shrink-0 items-center gap-2.5 border-2 border-text-primary bg-surface px-2.5 sm:gap-3 sm:px-3',
                        // Two lines of detail when they need it (audit 4.13: Portuguese was cut off).
                        travel ? 'h-12' : 'min-h-[4.25rem] py-1.5',
                        hot === o.sq && '!bg-gold-light/25',
                      )}
                      onPointerEnter={() => setHot(o.sq)}
                      onPointerLeave={() => setHot(null)}
                      data-testid={`jump-${o.sq}`}
                      data-kind={o.kind}
                    >
                      <div className={clsx('flex shrink-0 items-center justify-center bg-white', travel ? 'h-8 w-8 border-2' : 'h-11 w-11 border-[3px]')} style={{ borderColor: frame }}>
                        {p ? <PrizeIcon prize={p} className={clsx(travel ? 'h-5 w-5 opacity-60' : 'h-8 w-8')} /> : <StartFlag className="h-5 w-5" />}
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className={clsx('truncate font-bold text-text-primary', travel ? 'text-sm' : 'text-[15px]')}>
                          {travel ? t('journey.next.travel', { square: o.sq }) : prizeLabel(p, mapId)}
                        </span>
                        {!travel && <span className="line-clamp-2 text-[13px] leading-snug text-text-primary">{prizeSub(p)}</span>}
                      </div>
                      {!travel && (
                        <span className="hidden w-12 shrink-0 items-center gap-1 font-mono text-sm font-bold tabular-nums text-text-primary sm:flex">
                          {o.cost > 0 && (
                            <>
                              <CoinIcon className="h-3.5 w-3.5 shrink-0" />
                              {o.cost}
                            </>
                          )}
                        </span>
                      )}
                      {o.kind === 'go' ? (
                        <button
                          type="button"
                          className="btn-primary !h-10 min-w-[4.75rem] shrink-0 !bg-text-primary !px-2 !text-xs"
                          disabled={busy || (tour != null && tour < 2)}
                          onClick={() => requestJump(o)}
                          data-testid={`jump-btn-${o.sq}`}
                        >
                          {o.cost === 0 ? (
                            t('journey.btn.free')
                          ) : (
                            <>
                              <span className="hidden sm:inline">{t('journey.btn.go')}</span>
                              <span className="inline-flex items-center gap-1 tabular-nums sm:hidden">
                                <CoinIcon className="h-3.5 w-3.5" />
                                {o.cost}
                              </span>
                            </>
                          )}
                        </button>
                      ) : o.kind === 'short' ? (
                        <button type="button" className="inline-flex h-10 min-w-[4.75rem] shrink-0 items-center justify-center whitespace-nowrap font-mono text-xs font-bold uppercase text-text-primary" onClick={() => requestJump(o)} data-testid={`jump-btn-${o.sq}`}>
                          {t('journey.btn.more', { count: o.cost - s.gold })}
                        </button>
                      ) : o.kind === 'locked' ? (
                        <button type="button" className="btn-primary !h-10 min-w-[4.75rem] shrink-0 !px-2 !text-xs" onClick={() => requestJump(o)} data-testid={`jump-btn-${o.sq}`}>
                          {t('journey.chip.baron')}
                        </button>
                      ) : o.kind === 'closed' ? (
                        <span className="min-w-[4.75rem] shrink-0 text-center font-mono text-[11px] uppercase text-text-primary">{t('journey.btn.closed')}</span>
                      ) : (
                        <button type="button" className="btn-outline !h-9 min-w-[4.75rem] shrink-0 !px-2 !text-xs" disabled={busy || tour != null} onClick={() => requestJump(o)} data-testid={`jump-btn-${o.sq}`}>
                          {t('journey.btn.travel')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {!mapState.open && <p className="shrink-0 text-sm text-text-primary">{t('journey.closed', { name: t.label('journeyMap', mapId, JOURNEY_MAP_NAME[mapId] ?? mapId) })}</p>}

              <div className="flex h-[3.75rem] shrink-0 items-center gap-2 border-2 border-text-primary bg-[#FDEBDD] px-2.5 text-[#1A1A1A] sm:gap-3 sm:px-3" data-testid="journey-session">
                <PixelFlameIcon className="h-[27px] w-[22px] shrink-0" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[13px] font-semibold sm:text-sm">{t('journey.session.pays', { mult: formatMultiplier(mult) })}</span>
                  <span className="truncate text-[13px]">{t('journey.session.about', { amount: estimate })}</span>
                </div>
                <Link ref={trainRef} to="/training" className="btn-outline !h-10 shrink-0 !bg-white !px-3 !text-xs !text-[#1A1A1A] sm:!px-4" data-testid="journey-train">
                  {t('journey.trainBtn')}
                </Link>
              </div>

              <div className="flex shrink-0 flex-wrap gap-x-4 gap-y-2.5 pt-1" data-testid="journey-legend">
                {LEGEND.map((l) => (
                  <span key={l.key} className="inline-flex items-center gap-1.5 whitespace-nowrap font-mono text-[11px] uppercase text-text-primary">
                    {l.prize ? <PrizeIcon prize={l.prize} className="h-5 w-5" /> : l.item ? <ItemIcon itemId={l.item} className="h-5 w-5" /> : <CoinIcon className="h-5 w-5" />}
                    {t(`journey.legend.${l.key}` as MessageKey)}
                  </span>
                ))}
              </div>
            </div>
          </aside>
        </div>
      )}

      {reveal && (
        <PrizeReveal
          prize={reveal.prize}
          mapId={reveal.mapId}
          wornInSlot={reveal.prize.type === 'item' ? (worn.find((id) => itemById(id)?.slot === itemById((reveal.prize as { id: string }).id)?.slot) ?? null) : null}
          onAction={onReveal}
        />
      )}
      {ask && (
        <JumpConfirm
          uid={user?.id}
          square={ask.sq}
          prize={prizeLabel(ask.square.prize, mapId)}
          cost={ask.cost}
          onCancel={() => setAsk(null)}
          onJump={() => {
            const o = ask;
            setAsk(null);
            void doJump(o);
          }}
        />
      )}
      {crown && (
        <CrownSheet
          prize={crown.prize}
          mapId={crown.mapId}
          onClose={() => setCrown(null)}
          onBecome={() => {
            setCrown(null);
            openSupporterUnlock({
              item: prizeLabel(crown.prize, crown.mapId),
              itemId: crown.prize.type === 'item' ? crown.prize.id : null,
              earnHint: null,
            });
          }}
        />
      )}
      {tour != null && <JourneyTour steps={tourSteps} step={tour} hidden={!!reveal || !!crown} onNext={nextTour} onSkip={() => finishTour(true)} />}
    </div>
  );
}

/** The map's legend (mockup Journey): each kind of prize and the Baron square. */
const LEGEND: ReadonlyArray<{ key: string; prize?: Prize; item?: string }> = [
  { key: 'gear', item: 'kettle-hat' },
  { key: 'estate', prize: { type: 'estate', id: 'mill' } },
  { key: 'purse', prize: { type: 'gold', amount: 0 } },
  { key: 'freeze', prize: { type: 'freeze' } },
  { key: 'hammer', prize: { type: 'hammer' } },
  { key: 'gate', prize: { type: 'gate' } },
  { key: 'baron' },
];
