import { useEffect, useState } from 'react';
import { useGoldStore } from '../../state/goldStore';
import { useCountUp } from '../../hooks/useCountUp';
import type { GoldReason } from '../../lib/gold';
import { CoinIcon } from '../icons/CoinIcon';
import { useT } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';

/** Harder work first, so the tally reads from the biggest payout down. */
const ORDER: GoldReason[] = [
  'rank',
  'bot_win',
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

/**
 * The session's gold, line by line (the complete screen): each line slides in
 * after the last, then the total rolls up. Barons see their double; everyone
 * else sees what a Baron would have earned.
 */
export function GoldTally() {
  const t = useT();
  const session = useGoldStore((s) => s.session);
  const baron = useGoldStore((s) => s.baron);
  const lines = ORDER.filter((r) => (session[r] ?? 0) > 0).map((r) => ({ reason: r, amount: session[r] ?? 0 }));
  const total = lines.reduce((n, l) => n + l.amount, 0);
  const [shownLines, setShownLines] = useState(0);
  useEffect(() => {
    if (shownLines >= lines.length) return;
    const id = window.setTimeout(() => setShownLines((n) => n + 1), shownLines === 0 ? 150 : 220);
    return () => window.clearTimeout(id);
  }, [shownLines, lines.length]);
  const rolled = useCountUp(total, shownLines >= lines.length && total > 0, 900);
  if (total <= 0) return null;

  return (
    <section className="flex flex-col gap-1.5 border-2 border-gold-dark bg-accent/10 p-3" data-testid="gold-tally">
      <span className="label flex items-center gap-2">
        <CoinIcon className="h-4 w-4" />
        {t('gold.tally.title')}
      </span>
      <ul className="flex flex-col gap-1">
        {lines.map((l, i) => (
          <li
            key={l.reason}
            className="flex items-baseline justify-between gap-3 text-sm text-text-primary transition-all duration-300"
            style={{ opacity: i < shownLines ? 1 : 0, transform: i < shownLines ? 'none' : 'translateY(4px)' }}
            data-testid={`gold-tally-${l.reason}`}
          >
            <span>{t(`gold.reason.${l.reason}` as MessageKey)}</span>
            <span className="font-mono tabular-nums">+{l.amount.toLocaleString()}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-baseline justify-between gap-3 border-t-2 border-text-primary/20 pt-1.5">
        <span className="text-sm font-semibold text-text-primary">{baron ? t('gold.tally.baron') : t('gold.tally.total')}</span>
        <span className="font-mono text-lg font-semibold tabular-nums text-gold-dark" data-testid="gold-tally-total">
          {rolled.toLocaleString()}
        </span>
      </div>
      {!baron && (
        <p className="text-xs text-text-primary" data-testid="gold-tally-pitch">
          {t('gold.tally.baronPitch', { amount: (total * 2).toLocaleString() })}
        </p>
      )}
    </section>
  );
}
