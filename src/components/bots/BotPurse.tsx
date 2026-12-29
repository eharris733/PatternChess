import clsx from 'clsx';
import { GOLD_RATES, REPEAT_WINS_PER_DAY } from '../../lib/gold';
import type { RecordedBotGame } from '../../services/db/bots';
import { CoinIcon } from '../icons/CoinIcon';
import { useT } from '../../i18n/useT';

/** What beating a bot pays, before you play: "+100 first win · +10 after" (src/lib/gold.ts). */
export function BotPurse({ className, testId }: { className?: string; testId?: string }) {
  const t = useT();
  return (
    <span
      // Phone cards are narrow: a tighter chip so the line never cuts off.
      className={clsx(
        'inline-flex max-w-full items-center gap-1 border-2 border-gold-dark bg-accent/15 px-1.5 py-1 text-xs font-bold tracking-tight text-text-primary sm:gap-2 sm:px-2.5 sm:py-1.5 sm:text-sm sm:tracking-normal',
        className,
      )}
      data-testid={testId ?? 'bot-purse'}
    >
      <CoinIcon className="h-3.5 w-3.5 shrink-0 sm:h-[18px] sm:w-[18px]" />
      <span className="truncate whitespace-nowrap">
        {t('bots.purse', { first: String(GOLD_RATES.bot_win), after: String(GOLD_RATES.bot_repeat) })}
      </span>
    </span>
  );
}

/** The result screen's line: what this game paid, or that today's paid rematches are used up. */
export function BotGoldPaid({ recorded }: { recorded: RecordedBotGame | null }) {
  const t = useT();
  if (!recorded) return null;
  const gold = recorded.gold ?? 0;
  if (gold <= 0 && recorded.repeatPaid !== false) return null;
  return (
    <div className="flex items-center gap-2 border-2 border-gold-dark bg-accent/15 px-3 py-2 text-sm font-bold text-text-primary" data-testid="bot-gold-paid">
      <CoinIcon className="h-5 w-5 shrink-0" />
      <span className="whitespace-nowrap">
        {gold > 0
          ? t(recorded.firstWin ? 'bots.paid.first' : 'bots.paid.repeat', { count: gold })
          : t('bots.paid.capped', { count: REPEAT_WINS_PER_DAY })}
      </span>
    </div>
  );
}
