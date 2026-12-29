import { useEffect, useMemo, useState } from 'react';
import { sessionTotals, useGoldStore } from '../../state/goldStore';
import { useCountUp } from '../../hooks/useCountUp';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../auth/useAuth';
import { JOURNEY_KEY } from '../../hooks/useJourney';
import { supabaseService } from '../../services/supabaseService';
import { cheapestJump, jumpOptions, mapById } from '../../lib/journey';
import type { GoldReason } from '../../lib/gold';
import { goldBonusFor } from '../../lib/equipment';
import { openSupporterUnlock } from '../../state/supporterUnlockStore';
import { CoinIcon } from '../icons/CoinIcon';
import { JourneyNudge } from '../journey/JourneyNudge';
import { useT } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';

/** Harder work first, so the tally reads from the biggest payout down. */
const ORDER: GoldReason[] = [
  'rank',
  'bot_win',
  'bot_repeat',
  'endgame_mastery',
  'mastery',
  'course',
  'daily_plan',
  'endgame',
  'redemption',
  'position',
  'opening',
  'practice',
];

/** Reasons whose line counts its payouts ("12 positions"); the rest name the payout. */
const COUNTED: ReadonlySet<GoldReason> = new Set([
  'bot_win',
  'bot_repeat',
  'endgame_mastery',
  'mastery',
  'course',
  'endgame',
  'redemption',
  'position',
  'opening',
  'practice',
]);

const pct = (part: number, base: number) => (base > 0 ? Math.round((100 * part) / base) : 0);

/**
 * The session's gold, line by line (the complete screen, mockup "Session
 * done"): what was earned at base, then what gear, the streak and the combo
 * added (and a Baron's double), then "You earned N". Free players get the
 * strip "Barons earn double: this session pays N" (opens the Baron sheet),
 * and everyone the gold still needed for the next map jump. The numbers are
 * the server's (goldStore.settle) once the drill writes have answered.
 * With nothing earned it falls back to the journey nudge.
 */
export function GoldTally() {
  const t = useT();
  const session = useGoldStore((s) => s.session);
  const baron = useGoldStore((s) => s.baron);
  const mult = useGoldStore((s) => s.mult);
  const totals = useMemo(() => sessionTotals(session), [session]);
  const byReason = new Map(totals.lines.map((l) => [l.reason, l]));
  const baseTotal = totals.lines.reduce((n, l) => n + l.base, 0);
  // Today's rates (gold.multiplier) name the lines; the amounts are what was paid.
  const gearRate = mult.perks ? goldBonusFor('position', mult.perks) : 0;
  const gearPct = gearRate > 0 ? Math.round(gearRate * 100) : pct(totals.gear, baseTotal);
  const streakPct = mult.streakBonus > 0 ? Math.round(mult.streakBonus * 100) : pct(totals.streak, baseTotal);
  const rows: Array<{ id: string; label: string; amount: number }> = [
    ...ORDER.flatMap((r) => {
      const l = byReason.get(r);
      if (!l || l.base <= 0) return [];
      const label = COUNTED.has(r) ? t(`gold.tally.line.${r}` as MessageKey, { count: l.count }) : t(`gold.reason.${r}` as MessageKey);
      return [{ id: r, label, amount: l.base }];
    }),
    ...totals.lines
      .filter((l) => !ORDER.includes(l.reason) && l.base > 0)
      .map((l) => ({ id: l.reason, label: t(`gold.reason.${l.reason}` as MessageKey), amount: l.base })),
    ...(totals.gear > 0 ? [{ id: 'gear', label: t('gold.tally.gear', { pct: gearPct }), amount: totals.gear }] : []),
    ...(totals.streak > 0 ? [{ id: 'streak', label: t('gold.tally.streak', { pct: streakPct }), amount: totals.streak }] : []),
    ...(totals.combo > 0 ? [{ id: 'combo', label: t('gold.tally.combo'), amount: totals.combo }] : []),
    ...(totals.baron > 0 ? [{ id: 'baron', label: t('gold.tally.baronDouble'), amount: totals.baron }] : []),
  ];
  const total = totals.total;
  const [shownLines, setShownLines] = useState(0);
  useEffect(() => {
    if (shownLines >= rows.length) return;
    const id = window.setTimeout(() => setShownLines((n) => n + 1), shownLines === 0 ? 150 : 220);
    return () => window.clearTimeout(id);
  }, [shownLines, rows.length]);
  const rolled = useCountUp(total, shownLines >= rows.length && total > 0, 900);
  if (total <= 0) return <JourneyNudge />;
  const baronPays = total * 2;

  return (
    <section className="flex flex-col gap-2 border-2 border-text-primary bg-surface p-4 shadow-card" data-testid="gold-tally">
      <span className="heading-md">{t('gold.tally.title')}</span>
      <ul className="flex flex-col gap-1.5">
        {rows.map((l, i) => (
          <li
            key={l.id}
            className="flex items-center justify-between gap-3 text-sm text-text-primary transition-all duration-300 motion-reduce:transition-none"
            style={{ opacity: i < shownLines ? 1 : 0, transform: i < shownLines ? 'none' : 'translateY(4px)' }}
            data-testid={`gold-tally-${l.id}`}
          >
            <span className="truncate whitespace-nowrap">{l.label}</span>
            <span className="shrink-0 font-mono font-bold tabular-nums">{l.amount.toLocaleString()}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-3 border-t-2 border-text-primary pt-2">
        <span className="text-base font-bold text-text-primary">{t('gold.tally.earned')}</span>
        <span className="flex items-center gap-1.5">
          <CoinIcon className="h-5 w-5" />
          <span className="font-mono text-xl font-bold tabular-nums text-text-primary" data-testid="gold-tally-total">
            {rolled.toLocaleString()}
          </span>
        </span>
      </div>
      {!baron && (
        <button
          type="button"
          onClick={() => openSupporterUnlock({ item: t('gold.tally.baronItem'), earnHint: t('gold.tally.baronPays', { amount: baronPays.toLocaleString() }) })}
          className="flex h-10 w-full items-center gap-2 border-2 border-gold-dark bg-accent/10 px-3 text-left text-sm font-semibold text-text-primary transition-colors hover:bg-accent/20"
          data-testid="gold-tally-pitch"
        >
          <CoinIcon className="h-4 w-4 shrink-0" />
          {/* The full line from sm up; a phone's narrow card gets the short one. */}
          <span className="hidden truncate whitespace-nowrap sm:inline">{t('gold.tally.baronPays', { amount: baronPays.toLocaleString() })}</span>
          <span className="truncate whitespace-nowrap sm:hidden">{t('gold.tally.baronPaysShort', { amount: baronPays.toLocaleString() })}</span>
        </button>
      )}
      <NextJumpBar />
    </section>
  );
}

/** "N gold to your next jump" and how far the purse is along it (the journey's cheapest open square). */
function NextJumpBar() {
  const t = useT();
  const { user } = useAuth();
  // The journey's cached state, read without useJourney's one-time coin effects.
  const { data: s } = useQuery({
    queryKey: [...JOURNEY_KEY, user?.id],
    queryFn: () => supabaseService.getJourneyState(),
    enabled: !!user,
    staleTime: 30_000,
  });
  const next = useMemo(() => {
    if (!s || s.firstJump) return null;
    const m = s.maps.find((x) => x.id === s.currentMap);
    const map = mapById(s.currentMap);
    if (!m || !map) return null;
    return cheapestJump(jumpOptions(map, m, { gold: s.gold, baron: s.baron, discountPct: s.perks?.jumps ?? 0, firstJump: false }));
  }, [s]);
  if (!s || !next || next.cost <= 0) return null;
  const short = Math.max(0, next.cost - s.gold);
  const frac = Math.max(0, Math.min(1, s.gold / next.cost));
  return (
    <div className="flex flex-col gap-1.5" data-testid="gold-tally-next-jump">
      <span className="whitespace-nowrap text-sm font-semibold text-text-primary">
        {short > 0 ? t('journey.nextJump', { count: short }) : t('journey.nextJumpReady')}
      </span>
      <div className="h-3 border-2 border-text-primary bg-surface">
        <div className="h-full bg-gold-dark" style={{ width: `${Math.round(frac * 100)}%` }} />
      </div>
    </div>
  );
}
