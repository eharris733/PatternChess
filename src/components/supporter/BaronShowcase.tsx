import clsx from 'clsx';
import { useAuth } from '../../auth/useAuth';
import { PixelKnight } from '../journey/pixels';
import { CoinIcon } from '../icons/CoinIcon';
import { useBaronOffers } from '../../hooks/useBaronOffers';
import { useSupporter } from '../../hooks/useSupporter';
import { useTrainingTotals } from '../../hooks/useTrainingTotals';
import { FOUNDER_SEATS } from '../../lib/baronOffers';
import { rankFor, rankId, withRenown } from '../../lib/ranks';
import { useT } from '../../i18n/useT';

/** The Baron-only legendaries (src/lib/equipment.ts, crown squares): what a Baron's knight can wear. */
export const BARON_LOADOUT = ['crown-helm', 'radiant-plate', 'flameblade', 'board-shield', 'flame-cloak', 'radiance', 'ember-banner'];

/** Where the coins sit around the knight, as fractions of the frame: [left, top, size]. */
const COINS: readonly [number, number, number][] = [
  [0.06, 0.1, 0.07],
  [0.82, 0.06, 0.06],
  [0.88, 0.5, 0.07],
  [0.04, 0.62, 0.06],
  [0.7, 0.84, 0.06],
  [0.16, 0.86, 0.05],
];

/**
 * The knight in the gold Baron frame with coins around it: a Baron's knight
 * (`equipped`, the Baron gear by default) on a dark board. Size it with
 * className; the coins scale with it.
 */
export function BaronPortrait({ equipped = BARON_LOADOUT, className, title }: { equipped?: readonly string[]; className?: string; title?: string }) {
  return (
    <div
      className={clsx('relative shrink-0 overflow-hidden border-4 border-gold-dark bg-[#2A1A12] shadow-card', className)}
      data-testid="baron-portrait"
    >
      <PixelKnight equipped={equipped} className="absolute inset-[7%] h-[86%] w-[86%]" title={title} />
      {COINS.map(([x, y, s], i) => (
        <span
          key={i}
          aria-hidden
          className="baron-bob absolute"
          style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${s * 100}%`, height: `${s * 100}%`, animationDelay: `${i * 0.4}s` }}
        >
          <CoinIcon className="h-full w-full" />
        </span>
      ))}
    </div>
  );
}

/** The name a player goes by on leaderboards (publicLabel's order), or "You". */
export function useBaronName(): string {
  const t = useT();
  const { profile } = useAuth();
  return profile?.lichessUsername || profile?.chesscomUsername || profile?.displayName || t('baron.you');
}

/**
 * The player's own gold leaderboard row: name, the coin and "Baron · <rank>"
 * (their knight rank, once known; `rank={false}` leaves it at "Baron").
 */
export function BaronNameRow({ className, rank = true, tag = true }: { className?: string; rank?: boolean | 'wide'; tag?: boolean }) {
  const t = useT();
  const name = useBaronName();
  const totals = useTrainingTotals();
  const held = totals.data ? rankFor(totals.data) : null;
  const rankName = held ? withRenown(t.label('rank', rankId(held.current), held.current.name), held.renown) : null;
  return (
    <div
      className={clsx('flex min-w-0 items-center gap-2 border-2 border-gold-dark bg-gold-light/25 px-3', className)}
      data-testid="baron-showcase-row"
    >
      <span className="truncate font-bold text-text-primary">{name}</span>
      <CoinIcon className="h-4 w-4 shrink-0" title={t('baron.tag')} />
      {tag && (
        <span className="ml-auto shrink-0 whitespace-nowrap font-mono text-xs font-bold uppercase text-gold-dark">
          {t('baron.tag')}
          {rank && rankName && <span className={clsx(rank === 'wide' && 'hidden lg:inline')}> · {rankName}</span>}
        </span>
      )}
    </div>
  );
}

/**
 * The founder offer while seats last, as one strip: the first 100 Barons get
 * a call with a founder and a diagnosis of their games, and how many seats are
 * left (live, `baron.offers`). Hidden once they're gone and for anyone already
 * a Baron. `short` is the phone/sheet wording; `responsive` switches at lg.
 */
export function FounderOffer({ className, variant = 'responsive' }: { className?: string; variant?: 'short' | 'responsive' }) {
  const t = useT();
  const { founderSeatsLeft } = useBaronOffers();
  const { isSupporter } = useSupporter();
  if (founderSeatsLeft <= 0 || isSupporter) return null;
  const left = String(founderSeatsLeft);
  const total = String(FOUNDER_SEATS);
  const wide = variant === 'responsive';
  return (
    <div
      className={clsx('flex h-10 items-center justify-between gap-3 border-2 border-gold-dark bg-surface-3 px-3.5', wide && 'lg:h-11', className)}
      data-testid="founder-offer"
    >
      <span className="min-w-0 truncate text-[13px] font-semibold text-text-primary lg:text-sm">
        {wide && <span className="hidden lg:inline">{t('baron.founder.strip', { count: total })}</span>}
        <span className={clsx(wide && 'lg:hidden')}>{t('baron.founder.stripShort')}</span>
      </span>
      <span className="shrink-0 whitespace-nowrap font-mono text-[13px] font-bold text-text-primary" data-testid="founder-offer-left">
        {wide && <span className="hidden lg:inline">{t('baron.founder.left', { left, total })}</span>}
        <span className={clsx(wide && 'lg:hidden')}>{t('baron.founder.leftShort', { left })}</span>
      </span>
    </div>
  );
}
