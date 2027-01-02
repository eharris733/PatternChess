import { useEffect, useMemo, useState } from 'react';
import { sessionTotals, useGoldStore } from '../../state/goldStore';
import { useCountUp } from '../../hooks/useCountUp';
import { Link } from 'react-router-dom';
import { useJourney } from '../../hooks/useJourney';
import { useTrainingTotals } from '../../hooks/useTrainingTotals';
import { rankFor, rankId } from '../../lib/ranks';
import { cheapestJump, jumpOptions, mapById } from '../../lib/journey';
import type { GoldReason } from '../../lib/gold';
import { openSupporterUnlock } from '../../state/supporterUnlockStore';
import { CoinIcon } from '../icons/CoinIcon';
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
 * It shows even when nothing was earned (walkthrough F3: the ledger stays where
 * you expect it), and it never offers a jump while today's plan is still going
 * (F2): `planDone` adds the journey nudge once the plan is finished.
 */
export function GoldTally({ planDone = false }: { planDone?: boolean }) {
  const t = useT();
  const session = useGoldStore((s) => s.session);
  const baron = useGoldStore((s) => s.baron);
  const mult = useGoldStore((s) => s.mult);
  const totals = useMemo(() => sessionTotals(session), [session]);
  const byReason = new Map(totals.lines.map((l) => [l.reason, l]));
  const baseTotal = totals.lines.reduce((n, l) => n + l.base, 0);
  // The streak's rate (gold.multiplier) names its line; gear differs by kind
  // and the combo by run, so those lines name no rate. The amounts are what was paid.
  const streakPct = mult.streakBonus > 0 ? Math.round(mult.streakBonus * 100) : pct(totals.streak, baseTotal);
  // Achievement gold names what paid it (audit 4.6): "Achievement: Lichess Linked", "Achievements: Lichess Linked and 2 more".
  const namedLine = (reason: GoldReason, names: string[]) =>
    reason === 'achievement' && names.length > 0
      ? names.length === 1
        ? t('gold.tally.achievementOne', { name: names[0] })
        : t('gold.tally.achievementMany', { name: names[0], count: names.length - 1 })
      : t(`gold.reason.${reason}` as MessageKey);
  const rows: Array<{ id: string; label: string; amount: number }> = [
    ...ORDER.flatMap((r) => {
      const l = byReason.get(r);
      if (!l || l.base <= 0) return [];
      const label = COUNTED.has(r) ? t(`gold.tally.line.${r}` as MessageKey, { count: l.count }) : t(`gold.reason.${r}` as MessageKey);
      return [{ id: r, label, amount: l.base }];
    }),
    ...totals.lines
      .filter((l) => !ORDER.includes(l.reason) && l.base > 0)
      .map((l) => ({ id: l.reason, label: namedLine(l.reason, l.names), amount: l.base })),
    ...(totals.gear > 0 ? [{ id: 'gear', label: t('gold.tally.gear'), amount: totals.gear }] : []),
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
  const baronPays = total * 2;

  return (
    <section className="flex flex-col gap-2 border-2 border-text-primary bg-surface p-4 shadow-card" data-testid="gold-tally">
      <span className="heading-md">{t('gold.tally.title')}</span>
      {rows.length === 0 && (
        <p className="text-sm text-text-primary" data-testid="gold-tally-none">
          {t('gold.tally.none')}
        </p>
      )}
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
      {!baron && total > 0 && (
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
      <NextJumpBar planDone={planDone} />
    </section>
  );
}

/**
 * "N gold to your next jump" from the live balance (goldStore.display, so this
 * session's gold counts before the journey cache refetches), "Make your first
 * jump: it's free" before the first one, then how far the knight is along
 * its rank (audit row 3.5).
 */
function NextJumpBar({ planDone }: { planDone: boolean }) {
  const t = useT();
  const { data: s } = useJourney();
  const display = useGoldStore((st) => st.display);
  const totals = useTrainingTotals();
  const rank = totals.data ? rankFor(totals.data) : null;
  const gold = Math.max(display ?? 0, s?.gold ?? 0);
  const next = useMemo(() => {
    if (!s || s.firstJump) return null;
    const m = s.maps.find((x) => x.id === s.currentMap);
    const map = mapById(s.currentMap);
    if (!m || !map) return null;
    return cheapestJump(jumpOptions(map, m, { gold, baron: s.baron, discountPct: s.perks?.jumps ?? 0, firstJump: false }));
  }, [s, gold]);
  const jump =
    s?.firstJump && !planDone ? (
      <span className="text-sm font-semibold text-text-primary" data-testid="gold-tally-first-jump">
        {t('journey.firstJumpAfterPlan')}
      </span>
    ) : s?.firstJump ? (
      <Link to="/journey" className="text-sm font-semibold text-text-primary underline underline-offset-2" data-testid="gold-tally-first-jump">
        {t('journey.firstJump')}
      </Link>
    ) : next && next.cost > 0 ? (
      <div className="flex flex-col gap-1.5" data-testid="gold-tally-next-jump">
        <span className="whitespace-nowrap text-sm font-semibold text-text-primary">
          {gold < next.cost
            ? t('journey.nextJump', { count: next.cost - gold })
            : planDone
              ? t('journey.nextJumpReady')
              : t('journey.nextJumpAfterPlan')}
        </span>
        <Bar frac={gold / next.cost} gold />
      </div>
    ) : null;
  const rankBar =
    rank?.next && rank.positionsToNext > 0 ? (
      <div className="flex flex-col gap-1.5" data-testid="gold-tally-rank">
        <span className="whitespace-nowrap text-sm font-semibold text-text-primary">
          {t('rank.toNext', { count: rank.positionsToNext, name: t.label('rank', rankId(rank.next), rank.next.name) })}
        </span>
        <Bar frac={rank.fraction} />
      </div>
    ) : null;
  if (!jump && !rankBar) return null;
  return (
    <>
      {jump}
      {rankBar}
    </>
  );
}

function Bar({ frac, gold = false }: { frac: number; gold?: boolean }) {
  return (
    <div className="h-3 border-2 border-text-primary bg-surface">
      <div className={gold ? 'h-full bg-gold-dark' : 'h-full bg-text-primary'} style={{ width: `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%` }} />
    </div>
  );
}
