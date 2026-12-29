import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import '../styles/journey.css';
import { useJourney } from '../hooks/useJourney';
import { useRentClaim } from '../hooks/useJourney';
import { supabaseService, type JourneyState } from '../services/supabaseService';
import { ApiError } from '../lib/api';
import { track } from '../lib/analytics';
import { JOURNEY_MAPS, JOURNEY_MAP_NAME, cheapestJump, jumpOptions, mapById, type JumpOption, type Prize } from '../lib/journey';
import { itemById, type Slot } from '../lib/equipment';
import { RARITY_COLOR } from '../lib/armoryArt';
import { awardGold, useGoldStore } from '../state/goldStore';
import { openSupporterUnlock } from '../state/supporterUnlockStore';
import { playSound } from '../lib/sounds';
import { JourneyBoard, type JourneyBoardHandle } from '../components/journey/JourneyBoard';
import { PixelKnight, PrizeIcon, StartFlag } from '../components/journey/pixels';
import { CrownSheet, PrizeReveal, type RevealAction } from '../components/journey/PrizeDialog';
import { JourneyTour, type TourStep } from '../components/journey/JourneyTour';
import { ArmoryPanel } from '../components/journey/ArmoryPanel';
import { useJourneyWords } from '../components/journey/labels';
import { coinBurst, flash, nudge } from '../components/journey/fx';
import type { MessageKey } from '../i18n/i18n';

type Tab = 'map' | 'armory';

/**
 * The knight's journey (2026-12-29, Baron phase 3): spend the gold you earn
 * training to jump your knight across maps, a knight's move at a time; each
 * square holds gear, an estate that pays rent, gold, a streak freeze or a
 * blacksmith's hammer, and crown squares open for Barons. Rules in
 * src/lib/journey.ts, enforced again by functions/_shared/rpc/journey.ts.
 */
export default function JourneyRoute() {
  const { t, prizeLabel, prizeSub, perk } = useJourneyWords();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'armory' ? 'armory' : 'map';
  const q = useJourney();
  const { apply } = q;
  const s = q.data;
  const spend = useGoldStore((st) => st.spend);
  const sync = useGoldStore((st) => st.syncBalance);
  const [viewMap, setViewMap] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ prize: Prize; mapId: string } | null>(null);
  const [crown, setCrown] = useState<{ prize: Prize; mapId: string } | null>(null);
  const [tour, setTour] = useState<number | null>(null);
  const boardRef = useRef<JourneyBoardHandle>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const portraitRef = useRef<HTMLDivElement>(null);
  const trainRef = useRef<HTMLAnchorElement>(null);
  // A treasure the server already paid, held back from the counter until "Collect" flies it in.
  const heldBack = useRef(0);

  useRentClaim(!!s && s.rentPerDay > 0);

  // First visit: the tour, once (journey_state.intro_at).
  const tourStarted = useRef(false);
  useEffect(() => {
    if (!s || tourStarted.current || tab !== 'map') return;
    tourStarted.current = true;
    if (!s.introAt && s.firstJump) {
      setTour(0);
      track('journey_intro_step', { step: 1 });
    }
  }, [s, tab]);

  const mapId = viewMap ?? s?.currentMap ?? 'hamlet';
  const map = mapById(mapId)!;
  const mapState = s?.maps.find((m) => m.id === mapId);
  const worn = useMemo(() => (s?.items ?? []).filter((i) => i.equipped).map((i) => i.id), [s?.items]);
  const options = useMemo<JumpOption[]>(() => {
    if (!s || !mapState) return [];
    return jumpOptions(map, mapState, { gold: s.gold, baron: s.baron, discountPct: s.perks?.jumps ?? 0, firstJump: s.firstJump });
  }, [s, mapState, map]);

  const finishTour = useCallback(
    (skipped: boolean) => {
      if (tour != null) track('journey_intro_step', { step: tour + 1, skipped });
      setTour(null);
      void supabaseService.markJourneyIntroDone().catch(() => {});
    },
    [tour],
  );
  const nextTour = useCallback(() => {
    setTour((i) => {
      if (i == null) return null;
      const n = i + 1;
      if (n >= 5) {
        void supabaseService.markJourneyIntroDone().catch(() => {});
        track('journey_intro_step', { step: 5, done: true });
        return null;
      }
      track('journey_intro_step', { step: n + 1 });
      return n;
    });
  }, []);

  const fail = (e: unknown) => {
    setError(e instanceof ApiError && e.code === 'short' ? t('armory.short') : t('journey.error'));
    void q.refetch();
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
      apply(res);
      if (treasure) sync(res.gold - treasure);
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
        flash(portraitRef.current);
      } catch (e) {
        fail(e);
      }
    }
    if (a === 'collect' && p.type === 'gold' && heldBack.current) {
      coinBurst(button, 12);
      awardGold('treasure', heldBack.current);
      heldBack.current = 0;
    } else if (heldBack.current) {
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
      setTour(3);
      track('journey_intro_step', { step: 4 });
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
      flash(el?.closest('li') ?? null);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const tourSteps: TourStep[] = [
    { target: () => [boardRef.current?.token() ?? null] },
    { target: () => [boardRef.current?.element() ?? null] },
    { target: () => [boardRef.current?.element() ?? null, listRef.current], wait: true },
    { target: () => [portraitRef.current] },
    { target: () => [trainRef.current] },
  ];

  if (q.isLoading || !s || !mapState) {
    return (
      <div className="mx-auto flex max-w-6xl flex-col gap-4 p-4 sm:p-6" aria-busy="true">
        <h1 className="heading-lg">{t('journey.title')}</h1>
        <div className="h-96 animate-pulse border-2 border-text-primary/20 bg-surface" />
      </div>
    );
  }

  const next = cheapestJump(options);
  const perkRows = (Object.entries(s.perks ?? {}) as Array<[keyof JourneyState['perks'], number]>).filter(([, v]) => v > 0);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-4 sm:p-6" data-testid="journey">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="heading-lg">{t('journey.title')}</h1>
        <div className="flex items-center gap-2 border-2 border-text-primary bg-surface px-3 py-2 font-mono text-lg font-bold" data-journey-gold="" data-testid="journey-gold">
          <span className="jr-coin" aria-hidden="true" />
          <span aria-label={t('journey.gold')}>{s.gold.toLocaleString()}</span>
        </div>
      </header>

      <div className="flex gap-2" role="tablist">
        {(['map', 'armory'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={clsx('pill', tab === id && '!bg-text-primary !text-bg')}
            onClick={() => setParams(id === 'map' ? {} : { tab: id }, { replace: true })}
            data-testid={`journey-tab-${id}`}
          >
            {t(`journey.tab.${id}` as MessageKey)}
          </button>
        ))}
      </div>

      {error && (
        <p className="border-2 border-incorrect bg-incorrect/10 p-2 text-sm text-text-primary" role="alert">
          {error}
        </p>
      )}

      {tab === 'armory' ? (
        <ArmoryPanel state={s} busy={busy} onEquip={onEquip} onUnequip={onUnequip} onUpgrade={onUpgrade} />
      ) : (
        <>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('journey.tab.map')}>
            {s.maps.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={m.id === mapId}
                className={clsx('pill', m.id === mapId && '!bg-text-primary !text-bg')}
                onClick={() => setViewMap(m.id)}
                data-testid={`journey-map-${m.id}`}
              >
                {t('journey.mapTab', { name: JOURNEY_MAP_NAME[m.id], size: mapById(m.id)!.size })}
                {!m.open && <span className="ml-1 opacity-80">· {t('journey.mapTab.preview')}</span>}
              </button>
            ))}
          </div>

          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
            <JourneyBoard
              ref={boardRef}
              map={map}
              at={mapState.at}
              claimed={mapState.claimed}
              options={options}
              equipped={worn}
              hot={hot}
              onHot={setHot}
              onPick={doJump}
              locked={busy || (tour != null && tour < 2)}
              hidePaths={tour === 0}
            />

            <aside className="card flex flex-col gap-3 !p-4">
              <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-3">
                <div ref={portraitRef} className="h-24 w-24 border-2 border-text-primary bg-[#EFE4C8]">
                  <PixelKnight equipped={worn} className="h-full w-full" />
                </div>
                <div className="flex flex-col gap-1 text-xs text-text-primary">
                  <span className="label">{t('journey.perks.title')}</span>
                  {perkRows.length === 0 && s.rentPerDay === 0 ? (
                    <span>{t('journey.perks.none')}</span>
                  ) : (
                    <>
                      {perkRows.map(([k, v]) => (
                        <span key={k}>{perk(k, v)}</span>
                      ))}
                      {s.rentPerDay > 0 && <span>{t('journey.perks.rent', { amount: s.rentPerDay })}</span>}
                    </>
                  )}
                  {s.hammers > 0 && <span>{t('journey.perks.hammers', { count: s.hammers })}</span>}
                </div>
              </div>

              <h2 className="label">{t('journey.next.title')}</h2>
              <ul ref={listRef} className="flex flex-col gap-2" data-testid="journey-jumps">
                {options.map((o) => {
                  const p = o.kind === 'travel' ? (o.sq === map.start ? null : o.square.prize) : o.square.prize;
                  const it = p?.type === 'item' ? itemById(p.id) : null;
                  const r = it ? RARITY_COLOR[it.rarity] : undefined;
                  return (
                    <li
                      key={o.sq}
                      className={clsx('grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-2.5 border-2 border-text-primary bg-white p-2 text-[#1C1612]', hot === o.sq && '!bg-[#FFF6D6]', o.kind === 'travel' && 'opacity-85')}
                      onPointerEnter={() => setHot(o.sq)}
                      onPointerLeave={() => setHot(null)}
                      data-testid={`jump-${o.sq}`}
                      data-kind={o.kind}
                    >
                      <div className="h-11 w-11 border-2 bg-[#FFFDF8] p-1" style={{ borderColor: r ?? '#1C1612' }}>
                        {p ? <PrizeIcon prize={p} className="h-full w-full" /> : <StartFlag className="h-full w-full" />}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold leading-tight">
                          {o.kind === 'travel' ? t('journey.next.travel', { square: o.sq }) : prizeLabel(p, mapId)}
                          {o.kind !== 'travel' && o.square.crown && <span> · {t('journey.next.crown')}</span>}
                        </div>
                        <div className="text-xs leading-snug">
                          {it && (
                            <span className="mr-1 px-1 py-0.5 font-mono text-[10px] font-bold uppercase leading-none text-white" style={{ background: r }}>
                              {t(`rarity.${it.rarity}` as MessageKey)}
                            </span>
                          )}
                          {o.kind === 'travel' ? t('journey.next.travelSub') : prizeSub(p)}
                        </div>
                      </div>
                      {o.kind === 'go' ? (
                        <button type="button" className="btn-primary !h-10 !px-2.5 !text-xs" disabled={busy || (tour != null && tour < 2)} onClick={() => doJump(o)} data-testid={`jump-btn-${o.sq}`}>
                          {o.cost === 0 ? t('journey.btn.free') : t('journey.btn.jump', { cost: o.cost })}
                        </button>
                      ) : o.kind === 'short' ? (
                        <button type="button" className="btn-outline !h-10 !px-2.5 !text-xs" onClick={() => doJump(o)}>
                          {t('journey.btn.short', { count: o.cost - s.gold })}
                        </button>
                      ) : o.kind === 'locked' ? (
                        <button type="button" className="btn-outline !h-10 !px-2.5 !text-xs" onClick={() => doJump(o)} data-testid={`jump-btn-${o.sq}`}>
                          {t('journey.btn.baron')}
                        </button>
                      ) : o.kind === 'closed' ? (
                        <span className="px-1 font-mono text-[11px] uppercase">{t('journey.btn.closed')}</span>
                      ) : (
                        <button type="button" className="btn-ghost !h-10" disabled={busy || tour != null} onClick={() => doJump(o)}>
                          {t('journey.btn.travel')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {!mapState.open && <p className="text-sm text-text-primary">{t('journey.closed', { name: JOURNEY_MAP_NAME[mapId] })}</p>}

              <div className="flex flex-col gap-1.5 border-t-2 border-dashed border-text-primary/30 pt-3">
                <span className="text-sm font-semibold text-text-primary" data-testid="journey-next-jump">
                  {s.firstJump ? t('journey.firstJump') : next && next.kind === 'short' ? t('journey.nextJump', { count: next.cost - s.gold }) : next ? t('journey.nextJumpReady') : null}
                </span>
                <Link ref={trainRef} to="/training" className="btn-primary">
                  {t('journey.train')}
                </Link>
              </div>
            </aside>
          </div>
        </>
      )}

      {reveal && (
        <PrizeReveal
          prize={reveal.prize}
          mapId={reveal.mapId}
          wornInSlot={reveal.prize.type === 'item' ? (worn.find((id) => itemById(id)?.slot === itemById((reveal.prize as { id: string }).id)?.slot) ?? null) : null}
          onAction={onReveal}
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
