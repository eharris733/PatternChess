import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../auth/useAuth';
import { useCompletedToday } from '../../hooks/useTrainingActivity';
import { JOURNEY_KEY } from '../../hooks/useJourney';
import { supabaseService, type JourneyState } from '../../services/supabaseService';
import { detectTimezone, localDate } from '../../services/streakService';
import { ESTATES } from '../../lib/armoryArt';
import { ESTATE_NAME, JOURNEY_MAP_NAME, RENT_HOLD_DAYS, mapById, rentDays } from '../../lib/journey';
import { awardGold } from '../../state/goldStore';
import { track } from '../../lib/analytics';
import { playSound } from '../../lib/sounds';
import { CoinIcon } from '../icons/CoinIcon';
import { PrizeIcon } from './pixels';
import { coinBurst } from './fx';
import { useT } from '../../i18n/useT';

const ESTATE_FRAME = '#7A5A2E';
const BASE_RENT: Record<string, number> = Object.fromEntries(ESTATES.map((e) => [e.id, e.rent]));

/**
 * The Estates view: every estate the knight holds with its rent a day (the
 * cloak perk included), and the rent waiting: days held (up to RENT_HOLD_DAYS)
 * and Collect, which pays only on a day you trained (journey.collectRent; the
 * server re-checks both). Training also collects it on its own.
 */
export function EstatesPanel({ state, onMap }: { state: JourneyState; onMap: () => void }) {
  const t = useT();
  const { profile } = useAuth();
  const qc = useQueryClient();
  const trained = useCompletedToday();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const today = localDate(profile?.timezone ?? detectTimezone());
  const rentPct = state.perks?.rent ?? 0;

  const estates = useMemo(
    () =>
      state.maps.flatMap((m) =>
        m.claimed.flatMap((sq) => {
          const p = mapById(m.id)?.squares[sq]?.prize;
          return p?.type === 'estate' ? [{ key: `${m.id}:${sq}`, mapId: m.id, sq, id: p.id, rent: Math.round((BASE_RENT[p.id] ?? 0) * (1 + rentPct / 100)) }] : [];
        }),
      ),
    [state.maps, rentPct],
  );

  const days = state.rentPerDay > 0 ? rentDays(state.rentThrough, today) : 0;
  const waiting = days * state.rentPerDay;
  const collectedToday = state.rentThrough === today;

  const collect = async () => {
    setBusy(true);
    setNote(null);
    try {
      const gold = await supabaseService.collectRent(today);
      if (gold > 0) {
        coinBurst(btn.current, 12);
        awardGold('rent', gold);
        playSound('coinBig', { step: 0 });
        track('rent_collected', { gold, from: 'estates' });
      } else setNote(t('estates.trainFirst'));
      await qc.invalidateQueries({ queryKey: JOURNEY_KEY });
    } catch {
      setNote(t('journey.error'));
    } finally {
      setBusy(false);
    }
  };

  if (estates.length === 0) {
    return (
      <section className="card flex flex-col items-start gap-3 !p-5" data-testid="estates">
        <h2 className="heading-md">{t('estates.title')}</h2>
        <p className="text-text-primary">{t('estates.none')}</p>
        <button type="button" className="btn-primary" onClick={onMap}>
          {t('estates.toMap')}
        </button>
      </section>
    );
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-6" data-testid="estates">
      <section className="flex min-w-0 flex-col gap-3">
        <h2 className="heading-md">{t('estates.held', { count: estates.length })}</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {estates.map((e) => (
            <li key={e.key} className="flex h-[4.25rem] items-center gap-3 border-2 border-text-primary bg-surface px-3" data-testid={`estate-${e.key}`}>
              <div className="flex h-12 w-12 shrink-0 items-center justify-center border-[3px] bg-white" style={{ borderColor: ESTATE_FRAME }}>
                <PrizeIcon prize={{ type: 'estate', id: e.id }} className="h-9 w-9" />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[15px] font-bold text-text-primary">{ESTATE_NAME[e.id] ?? e.id}</span>
                <span className="truncate font-mono text-xs text-text-primary">
                  {JOURNEY_MAP_NAME[e.mapId]} · {e.sq}
                </span>
              </div>
              <span className="flex shrink-0 items-center gap-1 whitespace-nowrap font-mono text-sm font-bold tabular-nums text-text-primary">
                <CoinIcon className="h-3.5 w-3.5" />
                {t('estates.perDay', { amount: e.rent })}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card flex min-w-0 flex-col gap-3 !p-5" data-testid="estates-rent">
        <h2 className="heading-md">{t('estates.rent')}</h2>
        <Row label={t('estates.rentPerDay')} value={<Gold n={state.rentPerDay} />} />
        <Row label={t('estates.daysHeld')} value={t('estates.daysOf', { n: days, total: RENT_HOLD_DAYS })} testId="estates-days" />
        <Row label={t('estates.waiting')} value={<Gold n={waiting} />} testId="estates-waiting" />
        {rentPct > 0 && <Row label={t('estates.cloak')} value={`+${rentPct}%`} />}
        <div className="border-t-2 border-text-primary" />
        {collectedToday && waiting === 0 ? (
          <span className="font-mono text-sm font-bold uppercase text-text-primary" data-testid="estates-collected">
            {t('estates.collected')}
          </span>
        ) : trained.data ? (
          <button ref={btn} type="button" className="btn-primary" disabled={busy || waiting <= 0} onClick={collect} data-testid="estates-collect">
            {t('estates.collect', { amount: waiting })}
          </button>
        ) : (
          <Link to="/training" className="btn-primary" data-testid="estates-train">
            {t('estates.trainToCollect')}
          </Link>
        )}
        {note && (
          <p className="text-sm text-text-primary" role="status">
            {note}
          </p>
        )}
      </section>
    </div>
  );
}

function Gold({ n }: { n: number }) {
  return (
    <span className="inline-flex items-center gap-1">
      <CoinIcon className="h-3.5 w-3.5" />
      {n.toLocaleString()}
    </span>
  );
}

function Row({ label, value, testId }: { label: string; value: React.ReactNode; testId?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm text-text-primary" data-testid={testId}>
      <span className="truncate whitespace-nowrap">{label}</span>
      <span className="shrink-0 whitespace-nowrap font-mono font-bold tabular-nums">{value}</span>
    </div>
  );
}
